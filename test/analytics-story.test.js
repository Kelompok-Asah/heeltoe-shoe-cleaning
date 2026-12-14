'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const http = require('node:http');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');

const { parseCsvObjects } = require('../src/lib/csv');
const {
  ANALYTICS_THRESHOLDS,
  describeChange,
  statusFromHigherBetter,
  statusFromLowerBetter,
} = require('../src/services/analyticsStory');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'heeltoe-story-test-'));
let backend;
let baseUrl;
let foCookie;
let boCookie;
let sampleRows;

function listen(server) {
  return new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      server.removeListener('error', reject);
      resolve(server.address().port);
    });
  });
}

function close(server) {
  return new Promise((resolve) => {
    if (!server || !server.listening) return resolve();
    server.close(() => resolve());
  });
}

async function reqJson(method, route, { cookie, body } = {}) {
  const headers = {};
  if (cookie) headers.Cookie = cookie;
  if (body !== undefined) headers['Content-Type'] = 'application/json';
  const res = await fetch(`${baseUrl}${route}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  return { status: res.status, data: await res.json() };
}

async function loginAs(username, password) {
  const res = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });
  assert.equal(res.status, 200);
  return (res.headers.get('set-cookie') || '').split(';')[0];
}

before(async () => {
  const sampleCsv = fs.readFileSync(path.resolve(__dirname, '..', 'data', 'analytics_demo_sample.csv'), 'utf8');
  sampleRows = parseCsvObjects(sampleCsv).rows;

  const probe = http.createServer();
  const port = await listen(probe);
  await close(probe);
  baseUrl = `http://127.0.0.1:${port}`;

  backend = spawn(process.execPath, [
    '--disable-warning=ExperimentalWarning',
    path.resolve(__dirname, '..', 'server.js'),
  ], {
    env: {
      ...process.env,
      PORT: String(port),
      HOST: '127.0.0.1',
      DB_PATH: path.join(tmp, 'test.db'),
      SEED_DEMO: '0',
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  await new Promise((resolve, reject) => {
    let out = '';
    const timer = setTimeout(() => reject(new Error(`Server timeout: ${out}`)), 10000);
    backend.stdout.on('data', (d) => {
      out += d.toString();
      if (out.includes('berjalan')) {
        clearTimeout(timer);
        resolve();
      }
    });
    backend.stderr.on('data', (d) => { out += d.toString(); });
  });

  foCookie = await loginAs('fo', 'fo123');
  boCookie = await loginAs('bo', 'bo123');

  const up = await reqJson('POST', '/api/analytics/upload', {
    cookie: boCookie,
    body: { mode: 'commit', rows: sampleRows },
  });
  assert.equal(up.status, 200);
});

after(async () => {
  if (backend && !backend.killed) {
    await new Promise((resolve) => {
      backend.once('exit', resolve);
      backend.kill();
    });
  }
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('(c) GET /api/analytics/story tanpa login mengembalikan 401', async () => {
  const res = await reqJson('GET', '/api/analytics/story');
  assert.equal(res.status, 401);
});

test('(a) frontoffice tidak menerima bab uang/rating dan tidak ada teks Rp di respons story', async () => {
  const res = await reqJson('GET', '/api/analytics/story?source=upload&from=2026-01-01&to=2026-12-31', {
    cookie: foCookie,
  });
  assert.equal(res.status, 200);
  assert.equal(res.data.cards.length, 4);
  assert.ok(!res.data.chapters.some((c) => c.id === 'customers_money'));
  assert.ok(!res.data.cards.some((c) => c.id === 'service_value'));

  const serialized = JSON.stringify(res.data);
  assert.ok(!/\bRp\b/i.test(serialized), 'Respons frontoffice tidak boleh mengandung Rp');
  assert.ok(!/rating|ulasan|dispute|pemasukan/i.test(serialized), 'Respons frontoffice tidak boleh menyebut pemasukan/rating/dispute');
});

test('(b) backoffice menerima bab 5 (Pelanggan & pemasukan) dan kartu pemasukan', async () => {
  const res = await reqJson('GET', '/api/analytics/story?source=upload&from=2026-01-01&to=2026-12-31', {
    cookie: boCookie,
  });
  assert.equal(res.status, 200);
  assert.equal(res.data.cards.length, 4);
  assert.ok(res.data.cards.some((c) => c.id === 'service_value'));
  assert.ok(res.data.chapters.some((c) => c.id === 'customers_money'));
});

test('(d) & (f) kalimat naik/turun/hampir sama dan status good/watch/bad sesuai ambang', () => {
  assert.match(describeChange(9.5), /^naik 9,5%/);
  assert.match(describeChange(-12.3), /^turun 12,3%/);
  assert.match(describeChange(1.1), /hampir sama/);

  assert.equal(statusFromHigherBetter(92, ANALYTICS_THRESHOLDS.onTimePct), 'good');
  assert.equal(statusFromHigherBetter(85, ANALYTICS_THRESHOLDS.onTimePct), 'watch');
  assert.equal(statusFromHigherBetter(72, ANALYTICS_THRESHOLDS.onTimePct), 'bad');

  assert.equal(statusFromLowerBetter(0, ANALYTICS_THRESHOLDS.lateNow), 'good');
  assert.equal(statusFromLowerBetter(3, ANALYTICS_THRESHOLDS.lateNow), 'watch');
  assert.equal(statusFromLowerBetter(8, ANALYTICS_THRESHOLDS.lateNow), 'bad');
});

test('(e) periode kosong tidak error dan memberi kalimat Belum ada order', async () => {
  const res = await reqJson('GET', '/api/analytics/story?source=upload&from=2020-01-01&to=2020-01-31', {
    cookie: boCookie,
  });
  assert.equal(res.status, 200);
  assert.match(res.data.summary, /Belum ada order pada periode ini/i);
});

test('(g) filter layanan mengubah isi bab', async () => {
  const allRes = await reqJson('GET', '/api/analytics/story?source=upload&from=2026-01-01&to=2026-12-31', {
    cookie: boCookie,
  });
  const firstSvc = allRes.data.chapters[0].chart.items[0].service_name;
  const filtered = await reqJson(
    'GET',
    `/api/analytics/story?source=upload&from=2026-01-01&to=2026-12-31&service=${encodeURIComponent(firstSvc)}`,
    { cookie: boCookie }
  );
  assert.equal(filtered.status, 200);
  assert.ok(filtered.data.cards[0].value <= allRes.data.cards[0].value);
  assert.equal(filtered.data.chapters[0].chart.items.length, 1);
});
