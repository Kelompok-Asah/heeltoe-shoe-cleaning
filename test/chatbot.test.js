'use strict';
// Tes proxy chatbot: Node.js meneruskan request ke layanan AI dan menjaga token tetap di server.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const http = require('node:http');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');

const TOKEN = 'test-only-ai-bridge-token';
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'heeltoe-chat-test-'));
let backend;
let upstream;
let backendBase;
let upstreamBase;
let receivedRequest = null;
let upstreamRequests = 0;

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

before(async () => {
  upstream = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    upstreamRequests += 1;
    receivedRequest = {
      method: req.method,
      url: req.url,
      authorization: req.headers.authorization,
      body: JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'),
    };

    const payload = {
      status: 'ok',
      intent: 'shoe_recommendation',
      is_out_of_scope: false,
      reply: 'Untuk bahan suede, gunakan Premium Treatment agar perawatannya lebih sesuai.',
      suggested_actions: ['Tanya harga Premium Treatment', 'Lihat layanan lain'],
    };
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify(payload));
  });

  const upstreamPort = await listen(upstream);
  upstreamBase = `http://127.0.0.1:${upstreamPort}`;

  const backendPortServer = http.createServer();
  const backendPort = await listen(backendPortServer);
  await close(backendPortServer);
  backendBase = `http://127.0.0.1:${backendPort}`;

  backend = spawn(process.execPath, [
    '--disable-warning=ExperimentalWarning',
    path.join(__dirname, '..', 'server.js'),
  ], {
    env: {
      ...process.env,
      GROQ_API_KEY: '', // jangan pernah memanggil Groq sungguhan saat tes
      PORT: String(backendPort),
      HOST: '127.0.0.1',
      DB_PATH: path.join(tmp, 'test.db'),
      SEED_DEMO: '0',
      AI_CHAT_API_URL: `${upstreamBase}/chat`,
      AI_CHAT_API_TOKEN: TOKEN,
    },
    stdio: ['ignore', 'pipe', 'inherit'],
  });

  await new Promise((resolve, reject) => {
    const timeout = setTimeout(() => reject(new Error('Backend chatbot test tidak siap')), 15000);
    backend.stdout.on('data', (chunk) => {
      if (String(chunk).includes('berjalan')) {
        clearTimeout(timeout);
        resolve();
      }
    });
    backend.once('error', (error) => {
      clearTimeout(timeout);
      reject(error);
    });
    backend.once('exit', (code) => {
      clearTimeout(timeout);
      reject(new Error(`Backend berhenti sebelum siap: ${code}`));
    });
  });
});

after(async () => {
  if (backend && backend.exitCode === null && backend.signalCode === null) {
    const exited = new Promise((resolve) => backend.once('exit', resolve));
    backend.kill();
    await exited;
  }
  await close(upstream);
  await fs.promises.rm(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

test('chatbot meneruskan pesan, enam riwayat terakhir, dan token server ke AI service', async () => {
  const history = Array.from({ length: 8 }, (_, index) => ({
    role: index % 2 === 0 ? 'user' : 'assistant',
    content: `Pesan riwayat ${index + 1}`,
  }));

  const result = await postJson(backendBase, '/api/public/chat', {
    message: 'Sepatu suede kena noda minyak, perawatan apa yang cocok?',
    history,
  });

  assert.equal(result.status, 200, JSON.stringify(result.data));
  assert.equal(result.data.status, 'ok');
  assert.equal(result.data.intent, 'shoe_recommendation');
  assert.match(result.data.reply, /Premium Treatment/);
  assert.deepEqual(result.data.suggested_actions, ['Tanya harga Premium Treatment', 'Lihat layanan lain']);
  assert.equal(receivedRequest.method, 'POST');
  assert.equal(receivedRequest.url, '/chat');
  assert.equal(receivedRequest.authorization, `Bearer ${TOKEN}`);
  assert.equal(receivedRequest.body.message, 'Sepatu suede kena noda minyak, perawatan apa yang cocok?');
  assert.deepEqual(receivedRequest.body.history, history.slice(-6));
  assert.equal(receivedRequest.body.business_context.business_name, 'Sepatu Kinclong');
  assert.equal(receivedRequest.body.business_context.address, 'Jl. Contoh Raya No. 12, Jakarta Selatan');
  assert.equal(receivedRequest.body.business_context.open_hours, 'Senin–Sabtu 09.00–20.00 · Minggu 10.00–17.00');
  assert.equal(receivedRequest.body.business_context.delivery_fee, 10000);
  const premium = receivedRequest.body.business_context.services.find((service) => service.name === 'Premium Treatment');
  assert.deepEqual(
    { price: premium.price, duration_days: premium.duration_days },
    { price: 85000, duration_days: 4 },
  );
});

test('chatbot menolak pesan kosong tanpa memanggil layanan AI', async () => {
  const callsBefore = upstreamRequests;
  const result = await postJson(backendBase, '/api/public/chat', { message: '   ', history: [] });

  assert.equal(result.status, 400);
  assert.match(result.data.error, /Pesan wajib diisi/);
  assert.equal(upstreamRequests, callsBefore);
});

test('chatbot menolak pesan yang melebihi 500 karakter', async () => {
  const callsBefore = upstreamRequests;
  const result = await postJson(backendBase, '/api/public/chat', { message: 'x'.repeat(501), history: [] });

  assert.equal(result.status, 400);
  assert.match(result.data.error, /maksimal 500 karakter/);
  assert.equal(upstreamRequests, callsBefore);
});
