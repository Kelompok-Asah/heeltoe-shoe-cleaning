'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const http = require('node:http');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');

const { parseCsvObjects } = require('../src/lib/csv');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'heeltoe-analytics-test-'));
let backend;
let baseUrl;
let foCookie;
let boCookie;
let adminCookie;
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
  const text = await res.text();
  let data = null;
  try { data = JSON.parse(text); } catch { data = text; }
  return { status: res.status, data, headers: res.headers };
}

async function loginAs(username, password) {
  const res = await fetch(`${baseUrl}/api/auth/login`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ username, password }),
  });
  assert.equal(res.status, 200, `Login gagal untuk ${username}`);
  const setCookie = res.headers.get('set-cookie') || '';
  return setCookie.split(';')[0];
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
  adminCookie = await loginAs('admin', 'admin123');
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

test('(c) tanpa login mendapat 401 pada endpoint analitik', async () => {
  const res = await reqJson('GET', '/api/analytics/overview');
  assert.equal(res.status, 401);
});

test('(d) unggahan baris tidak valid ditolak beserta nomor baris', async () => {
  const badRows = [
    { ...sampleRows[0], _row: 2, line_value: 999999 }, // mismatch qty*unit_price
    { ...sampleRows[1], _row: 3, channel: 'INVALID_CHANNEL' },
  ];
  const valRes = await reqJson('POST', '/api/analytics/upload', {
    cookie: boCookie,
    body: { mode: 'validate', rows: badRows },
  });
  assert.equal(valRes.status, 200);
  assert.equal(valRes.data.errorCount, 2);
  assert.equal(valRes.data.errors[0].row, 2);
  assert.equal(valRes.data.errors[1].row, 3);

  const commitRes = await reqJson('POST', '/api/analytics/upload', {
    cookie: boCookie,
    body: { mode: 'commit', rows: badRows },
  });
  assert.equal(commitRes.status, 400);
  assert.equal(commitRes.data.errorCount, 2);
});

test('(e) unggahan valid & upsert ulang tidak menggandakan baris', async () => {
  const res1 = await reqJson('POST', '/api/analytics/upload', {
    cookie: boCookie,
    body: { mode: 'commit', rows: sampleRows },
  });
  assert.equal(res1.status, 200);
  assert.equal(res1.data.committed, sampleRows.length);

  // Upsert baris yang sama
  const res2 = await reqJson('POST', '/api/analytics/upload', {
    cookie: boCookie,
    body: { mode: 'commit', rows: sampleRows },
  });
  assert.equal(res2.status, 200);

  const meta = await reqJson('GET', '/api/analytics/meta?source=upload', { cookie: boCookie });
  assert.equal(meta.status, 200);
  const uploadInfo = meta.data.sources.find((s) => s.source === 'upload');
  assert.equal(uploadInfo.rows, sampleRows.length);
});

test('(a) frontoffice tidak menerima money/reviews dan mendapat 403 di upload/rebuild', async () => {
  const ov = await reqJson('GET', '/api/analytics/overview?source=upload&from=2026-01-01&to=2026-12-31', {
    cookie: foCookie,
  });
  assert.equal(ov.status, 200);
  assert.equal(ov.data.money, undefined);
  assert.equal(ov.data.reviews, undefined);
  if (ov.data.trend.length > 0) {
    assert.equal(ov.data.trend[0].value, undefined);
  }
  if (ov.data.service_mix.length > 0) {
    assert.equal(ov.data.service_mix[0].value, undefined);
  }

  const up = await reqJson('POST', '/api/analytics/upload', {
    cookie: foCookie,
    body: { mode: 'validate', rows: sampleRows.slice(0, 1) },
  });
  assert.equal(up.status, 403);

  const reb = await reqJson('POST', '/api/analytics/rebuild-live', { cookie: foCookie });
  assert.equal(reb.status, 403);
});

test('(b) backoffice menerima semua blok termasuk money & reviews dan template.csv', async () => {
  const ov = await reqJson('GET', '/api/analytics/overview?source=upload&from=2026-01-01&to=2026-12-31', {
    cookie: boCookie,
  });
  assert.equal(ov.status, 200);
  assert.ok(ov.data.money && typeof ov.data.money.service_value.value === 'number');
  assert.ok(ov.data.reviews && 'avg_rating' in ov.data.reviews);
  if (ov.data.trend.length > 0) {
    assert.ok(typeof ov.data.trend[0].value === 'number');
  }

  const tpl = await reqJson('GET', '/api/analytics/template.csv', { cookie: boCookie });
  assert.equal(tpl.status, 200);
  assert.ok(String(tpl.data).startsWith('order_code,line_no,order_date'));
});

test('(f) filter layanan dan channel mengubah hasil overview', async () => {
  const allRes = await reqJson('GET', '/api/analytics/overview?source=upload&from=2026-01-01&to=2026-12-31', {
    cookie: boCookie,
  });
  const firstSvc = allRes.data.service_mix[0].service_name;
  const filtered = await reqJson(
    'GET',
    `/api/analytics/overview?source=upload&from=2026-01-01&to=2026-12-31&service=${encodeURIComponent(firstSvc)}&channel=COUNTER`,
    { cookie: boCookie }
  );
  assert.equal(filtered.status, 200);
  assert.ok(filtered.data.kpis.pairs.value <= allRes.data.kpis.pairs.value);
  assert.ok(filtered.data.service_mix.every((s) => s.service_name === firstSvc));
});

test('(g) compare=1 menghitung periode sebelumnya yang tepat', async () => {
  const res = await reqJson(
    'GET',
    '/api/analytics/overview?source=upload&from=2026-06-01&to=2026-06-30&compare=1',
    { cookie: boCookie }
  );
  assert.equal(res.status, 200);
  assert.deepEqual(res.data.range.prev, { from: '2026-05-02', to: '2026-05-31' });
  assert.ok(typeof res.data.kpis.orders.prev === 'number');
});

test('snapshot, rebuild-live, dan hapus sumber (khusus admin)', async () => {
  const snap = await reqJson('GET', '/api/analytics/snapshot?source=upload', { cookie: foCookie });
  assert.equal(snap.status, 200);
  assert.equal(snap.data.rack.capacity, 45);

  const reb = await reqJson('POST', '/api/analytics/rebuild-live', { cookie: boCookie });
  assert.equal(reb.status, 200);

  const delBo = await reqJson('DELETE', '/api/analytics/source/upload', { cookie: boCookie });
  assert.equal(delBo.status, 403);

  const delAdmin = await reqJson('DELETE', '/api/analytics/source/upload', { cookie: adminCookie });
  assert.equal(delAdmin.status, 200);
  assert.equal(delAdmin.data.deleted, sampleRows.length);
});
