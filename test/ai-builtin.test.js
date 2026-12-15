'use strict';
// Tes AI bawaan backend (mode Cloudflare): chatbot RAG + sentimen lewat Groq, rekomendasi lewat
// model ML tim AI yang dijalankan di JavaScript. Groq diganti server palsu lokal — tidak ada
// panggilan ke internet dan tidak butuh API key sungguhan.
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const http = require('node:http');
const os = require('node:os');
const path = require('node:path');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'heeltoe-ai-test-'));
process.env.DB_PATH = path.join(tmp, 'test.db');
process.env.GROQ_API_KEY = 'test-only-groq-key';
delete process.env.AI_CHAT_API_URL;
delete process.env.AI_RECOMMEND_API_URL;
delete process.env.AI_SENTIMENT_API_URL;
delete process.env.GROQ_CHAT_MODEL;
delete process.env.GROQ_FALLBACK_MODEL;

const { migrate, db } = require('../src/db');
const { seed } = require('../src/seed');
migrate();
seed({ demoOrders: false });
const { handleFetchRequest } = require('../src/app');
const serviceModel = require('../src/lib/ai/service-model');
const retriever = require('../src/lib/ai/retriever');
const { analyzeSentiment } = require('../src/lib/ai/sentiment');

// ---------------------------------------------------------------------------
// Server Groq palsu (API kompatibel OpenAI)
// ---------------------------------------------------------------------------
let fakeGroq;
let failingModels = new Set();
let requests = [];
let nextChatReply = null;

function fakeAnswer(body) {
  const system = body.messages.find((m) => m.role === 'system')?.content || '';
  const user = body.messages[body.messages.length - 1].content;
  if (system.includes('pengklasifikasi sentimen')) {
    return JSON.stringify(/kecewa|lama|rusak/i.test(user)
      ? { sentiment: 'negatif', confidence: 0.91 }
      : { sentiment: 'Positif', confidence: 0.88 });
  }
  if (system.includes('asisten chatbot resmi')) {
    return JSON.stringify(nextChatReply || {
      intent: 'shoe_recommendation',
      is_out_of_scope: false,
      reply: 'Untuk sol lepas, paket **Reglue** paling sesuai.\nHarga mengikuti katalog.',
      suggested_actions: ['Booking Reglue', ' ', 'Lihat layanan lain', 'Tanya garansi', 'kelebihan'],
    });
  }
  return 'Paket ini cocok untuk keluhan Anda. Simpan sepatu di tempat kering agar awet.';
}

before(async () => {
  fakeGroq = http.createServer(async (req, res) => {
    const chunks = [];
    for await (const chunk of req) chunks.push(chunk);
    const body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    requests.push({ url: req.url, authorization: req.headers.authorization, body });
    if (failingModels.has(body.model)) {
      res.writeHead(503, { 'Content-Type': 'application/json' });
      return res.end(JSON.stringify({ error: { message: 'model sibuk' } }));
    }
    res.writeHead(200, { 'Content-Type': 'application/json' });
    res.end(JSON.stringify({ choices: [{ message: { role: 'assistant', content: fakeAnswer(body) } }] }));
  });
  await new Promise((resolve) => fakeGroq.listen(0, '127.0.0.1', resolve));
  process.env.GROQ_BASE_URL = `http://127.0.0.1:${fakeGroq.address().port}/openai/v1`;
});

after(async () => {
  retriever.setEmbedder(null);
  await new Promise((resolve) => fakeGroq.close(resolve));
  db.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

function reset() {
  failingModels = new Set();
  requests = [];
  nextChatReply = null;
}

const BASE = 'https://heeltoe.example';
const postJson = (route, body) => handleFetchRequest(new Request(BASE + route, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.9' },
  body: JSON.stringify(body),
}));

// ---------------------------------------------------------------------------
// Model rekomendasi (JS) setara scikit-learn
// ---------------------------------------------------------------------------
test('model rekomendasi JS menghasilkan skor yang sama dengan scikit-learn', () => {
  assert.ok(serviceModel.MODEL.parity.length >= 5, 'service-model.json harus berisi sampel paritas');
  for (const sample of serviceModel.MODEL.parity) {
    const scores = serviceModel.decisionFunction(sample.text);
    scores.forEach((score, i) => {
      assert.ok(Math.abs(score - sample.decision[i]) < 1e-4, `${sample.text}: kelas ${i} ${score} ≠ ${sample.decision[i]}`);
    });
  }
});

test('tokenizer meniru token_pattern scikit-learn (minimal 2 karakter)', () => {
  assert.deepEqual(serviceModel.tokenize('Sol-nya a lepas 2x, OK'), ['sol', 'nya', 'lepas', '2x', 'ok']);
});

test('model rekomendasi + aturan domain memilih layanan yang tepat', () => {
  const cases = [
    ['sol sepatu lepas dan butuh dilem ulang', 'Reglue'],
    ['sepatu anak sekolah sd kotor butuh dicuci lembut', 'Kids Shoes Clean'], // model: Deep Clean → aturan anak
    ['sepatu kotor kena lumpur dan bau apek', 'Deep Clean'],
  ];
  for (const [text, expected] of cases) {
    const result = serviceModel.predictService(text);
    assert.equal(result.recommended_service, expected, text);
    assert.equal(result.source, 'local_ml');
  }
  assert.equal(serviceModel.predictService('qqq zzz'), null, 'teks tanpa kata dikenal → null (pakai fallback)');
});

// ---------------------------------------------------------------------------
// Retriever RAG
// ---------------------------------------------------------------------------
const DOCS = [
  'Deep Clean: cuci menyeluruh, harga Rp55.000.',
  'Sol lepas, menganga, atau lem sepatu terbuka: layanan yang sesuai adalah Reglue.',
  'Midsole atau sol menguning: layanan yang sesuai adalah Unyellowing.',
];

test('retriever tanpa embedder memakai pencarian kata kunci', async () => {
  retriever.setEmbedder(null);
  const [top] = await retriever.search('sepatu saya menguning', DOCS, 1);
  assert.equal(top, DOCS[2]);
});

test('retriever dengan embedder memakai cosine similarity dan cache vektor dokumen', async () => {
  const calls = [];
  // Embedder palsu: vektor 3 dimensi dari kata kunci.
  retriever.setEmbedder(async (texts) => {
    calls.push(texts.length);
    return texts.map((t) => [/lem|lepas/i.test(t) ? 1 : 0, /kuning|nguning/i.test(t) ? 1 : 0, /cuci|kotor/i.test(t) ? 1 : 0.01]);
  });
  assert.deepEqual(await retriever.search('sol copot butuh lem', DOCS, 2), [DOCS[1], DOCS[0]]);
  assert.deepEqual(await retriever.search('midsole kuning', DOCS, 1), [DOCS[2]]);
  assert.deepEqual(calls, [3, 1, 1], 'dokumen hanya di-embed sekali, query setiap pencarian');

  retriever.setEmbedder(async () => { throw new Error('Workers AI down'); });
  const [fallbackTop] = await retriever.search('sepatu saya menguning', DOCS, 1);
  assert.equal(fallbackTop, DOCS[2], 'embedder gagal → kembali ke pencarian kata kunci');
  retriever.setEmbedder(null);
});

// ---------------------------------------------------------------------------
// Endpoint chatbot dengan Groq palsu
// ---------------------------------------------------------------------------
test('chatbot bawaan memanggil Groq dengan data usaha dari database dan konteks RAG', async () => {
  reset();
  const res = await postJson('/api/public/chat', {
    message: 'Sol sepatu saya lepas, bisa dilem?',
    history: [{ role: 'user', content: 'halo' }, { role: 'assistant', content: 'Hai! Ada yang bisa dibantu?' }],
  });
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.status, 'ok');
  assert.equal(data.intent, 'shoe_recommendation');
  assert.equal(data.reply, 'Untuk sol lepas, paket Reglue paling sesuai. Harga mengikuti katalog.');
  assert.deepEqual(data.suggested_actions, ['Booking Reglue', 'Lihat layanan lain', 'Tanya garansi']);

  assert.equal(requests.length, 1);
  const { url, authorization, body } = requests[0];
  assert.equal(url, '/openai/v1/chat/completions');
  assert.equal(authorization, 'Bearer test-only-groq-key');
  assert.equal(body.model, 'llama-3.3-70b-versatile');
  assert.deepEqual(body.response_format, { type: 'json_object' });
  const system = body.messages[0].content;
  assert.match(system, /Deep Clean.*Rp55\.000/, 'harga dari database masuk prompt');
  const rag = system.split('(RAG):')[1];
  assert.match(rag, /Reglue/, 'RAG menemukan dokumen Reglue');
  assert.deepEqual(body.messages.slice(1).map((m) => m.role), ['user', 'assistant', 'user']);
});

test('chatbot pindah ke model cadangan saat model utama gagal', async () => {
  reset();
  failingModels = new Set(['llama-3.3-70b-versatile']);
  const data = await (await postJson('/api/public/chat', { message: 'harga deep clean berapa?' })).json();
  assert.equal(data.status, 'ok');
  assert.deepEqual(requests.map((r) => r.body.model), ['llama-3.3-70b-versatile', 'openai/gpt-oss-20b']);
});

test('chatbot membalas status fallback saat semua model gagal', async () => {
  reset();
  failingModels = new Set(['llama-3.3-70b-versatile', 'openai/gpt-oss-20b']);
  const res = await postJson('/api/public/chat', { message: 'harga deep clean berapa?' });
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.status, 'fallback');
  assert.match(data.reply, /sedang sibuk/);
});

test('chatbot menandai pertanyaan di luar topik', async () => {
  reset();
  nextChatReply = { intent: 'service_info_price', is_out_of_scope: true, reply: 'Maaf, saya hanya membantu seputar HeelToe.', suggested_actions: [] };
  const data = await (await postJson('/api/public/chat', { message: 'buatkan kode python' })).json();
  assert.equal(data.status, 'out_of_scope');
  assert.equal(data.is_out_of_scope, true);
  assert.equal(data.intent, null);
  assert.ok(data.suggested_actions.length > 0);
});

test('chatbot menolak input tanpa huruf/angka tanpa memanggil Groq', async () => {
  reset();
  const data = await (await postJson('/api/public/chat', { message: '???' })).json();
  assert.equal(data.status, 'invalid_input');
  assert.equal(requests.length, 0);
});

// ---------------------------------------------------------------------------
// Rekomendasi & sentimen
// ---------------------------------------------------------------------------
test('rekomendasi memakai model ML lokal, harga dari database, dan alasan dari LLM', async () => {
  reset();
  const res = await postJson('/api/public/recommend', { description: 'Sol sepatu lepas dan butuh dilem ulang' });
  assert.equal(res.status, 200);
  const data = await res.json();
  assert.equal(data.recommended_service, 'Reglue');
  assert.equal(data.source, 'local_ml');
  assert.equal(data.price, 75000);
  assert.match(data.reason, /Simpan sepatu di tempat kering/);
  assert.equal(requests.length, 1);
});

test('rekomendasi tetap jalan dengan alasan bawaan saat LLM gagal', async () => {
  reset();
  failingModels = new Set(['llama-3.3-70b-versatile']);
  const data = await (await postJson('/api/public/recommend', { description: 'Midsole sepatu menguning parah' })).json();
  assert.equal(data.recommended_service, 'Unyellowing');
  assert.match(data.reason, /^Paket Unyellowing/);
});

test('sentimen ulasan lewat LLM dinormalisasi ke label Positif/Negatif', async () => {
  reset();
  assert.deepEqual(await analyzeSentiment('Hasilnya bersih banget, mantap!'), { sentiment: 'Positif', confidence: 0.88 });
  assert.deepEqual(await analyzeSentiment('Kecewa, pengerjaan lama sekali'), { sentiment: 'Negatif', confidence: 0.91 });
  assert.equal(requests[0].body.temperature, 0);
  assert.match(requests[0].body.messages[1].content, /Hasilnya bersih banget/);
  await assert.rejects(analyzeSentiment('   '), /kosong/);
});
