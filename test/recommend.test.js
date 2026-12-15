'use strict';
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const http = require('node:http');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');

const { cleanText, predictServiceLocally } = require('../src/lib/recommender');

const TOKEN = 'test-recommend-token';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'heeltoe-rec-test-'));
let backend;
let upstream;
let backendBase;
let upstreamBase;
let mockUpstreamMode = 'ok';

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

async function postJson(base, route, body) {
  const response = await fetch(`${base}${route}`, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  return { status: response.status, data: await response.json() };
}

test('cleanText menormalkan teks dan menghapus tag kasus', () => {
  assert.equal(
    cleanText('  Sol Sepatu Mengelupas! (kasus #12)  '),
    'sol sepatu mengelupas'
  );
});

test('predictServiceLocally memprediksi layanan sesuai keluhan domain', () => {
  const cases = [
    ['Sol sepatu bagian depan lepas dan mangap butuh lem ulang', 'Reglue'],
    ['Midsole sepatu karet menguning parah akibat oksidasi', 'Unyellowing'],
    ['Sepatu bahan suede dan kulit asli takut rusak', 'Premium Treatment'],
    ['Sepatu anak sekolah SD kotor butuh dicuci lembut', 'Kids Shoes Clean'],
    ['Warna sepatu pudar dan belang ingin cat ulang', 'Repaint'],
    ['Mau lapisan anti air agar tidak tembus hujan', 'Water Repellent'],
  ];

  for (const [desc, expected] of cases) {
    const res = predictServiceLocally(desc);
    assert.equal(res.recommended_service, expected, `Input: ${desc}`);
    assert.ok(res.confidence > 0 && res.confidence <= 1);
    assert.equal(res.top_recommendations.length, 3);
  }
});

before(async () => {
  upstream = http.createServer((req, res) => {
    let raw = '';
    req.on('data', (chunk) => { raw += chunk; });
    req.on('end', () => {
      if (mockUpstreamMode === 'error') {
        res.writeHead(500, { 'Content-Type': 'application/json' });
        res.end(JSON.stringify({ detail: 'Simulated upstream error' }));
        return;
      }
      assert.equal(req.headers.authorization, `Bearer ${TOKEN}`);
      const body = JSON.parse(raw);
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({
        description: body.description,
        recommended_service: 'Reglue',
        confidence: 0.94,
        top_recommendations: [{ service: 'Reglue', probability: 0.94 }],
        reason: 'Sol terlepas perlu di-reglue dan dipres.',
        source: 'fastapi_ml',
      }));
    });
  });

  const upPort = await listen(upstream);
  upstreamBase = `http://127.0.0.1:${upPort}`;

  const backendPortServer = http.createServer();
  const backendPort = await listen(backendPortServer);
  await close(backendPortServer);
  backendBase = `http://127.0.0.1:${backendPort}`;

  backend = spawn(process.execPath, [
    '--disable-warning=ExperimentalWarning',
    path.resolve(__dirname, '..', 'server.js'),
  ], {
    env: {
      ...process.env,
      GROQ_API_KEY: '', // jangan pernah memanggil Groq sungguhan saat tes
      PORT: String(backendPort),
      HOST: '127.0.0.1',
      DB_PATH: path.join(tmp, 'test.db'),
      SEED_DEMO: '0',
      AI_RECOMMEND_API_URL: `${upstreamBase}/recommend`,
      AI_CHAT_API_TOKEN: TOKEN,
    },
    stdio: ['ignore', 'pipe', 'pipe'],
  });

  await new Promise((resolve, reject) => {
    let out = '';
    const timer = setTimeout(() => reject(new Error(`Server timeout: ${out}`)), 8000);
    backend.stdout.on('data', (d) => {
      out += d.toString();
      if (out.includes('berjalan')) {
        clearTimeout(timer);
        resolve();
      }
    });
    backend.stderr.on('data', (d) => { out += d.toString(); });
  });
});

after(async () => {
  if (backend && !backend.killed) {
    await new Promise((resolve) => {
      backend.once('exit', resolve);
      backend.kill();
    });
  }
  await close(upstream);
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('POST /api/public/recommend memvalidasi input kosong/terlalu pendek', async () => {
  const res = await postJson(backendBase, '/api/public/recommend', { description: 'ab' });
  assert.equal(res.status, 400);
});

test('POST /api/public/recommend memakai FastAPI upstream dan memperkaya dengan data SQLite', async () => {
  mockUpstreamMode = 'ok';
  const res = await postJson(backendBase, '/api/public/recommend', {
    description: 'Sol sepatu lepas dan butuh dilem ulang',
  });
  assert.equal(res.status, 200);
  assert.equal(res.data.recommended_service, 'Reglue');
  assert.equal(res.data.source, 'fastapi_ml');
  assert.equal(res.data.price, 75000);
  assert.equal(res.data.estimated_duration_days, 5);
  assert.ok(res.data.service_id > 0);
});

test('POST /api/public/recommend fallback ke inferensi lokal saat upstream gagal', async () => {
  mockUpstreamMode = 'error';
  const res = await postJson(backendBase, '/api/public/recommend', {
    description: 'Midsole sepatu menguning parah',
  });
  assert.equal(res.status, 200);
  assert.equal(res.data.recommended_service, 'Unyellowing');
  assert.equal(res.data.source, 'local_ml');
  assert.equal(res.data.price, 65000);
  assert.equal(res.data.estimated_duration_days, 4);
});
