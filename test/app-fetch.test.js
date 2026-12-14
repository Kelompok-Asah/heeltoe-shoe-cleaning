'use strict';
// Tes adapter Fetch API (src/app.js → handleFetchRequest) yang dipakai Cloudflare Worker.
// Dijalankan di Node.js dengan driver node:sqlite dan database sementara.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'heeltoe-fetch-test-'));
process.env.DB_PATH = path.join(tmp, 'test.db');

const { migrate, db } = require('../src/db');
const { seed } = require('../src/seed');
migrate();
seed({ demoOrders: false });
const { handleFetchRequest } = require('../src/app');

after(() => {
  db.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

const BASE = 'https://heeltoe.example';
const call = (route, init = {}) => handleFetchRequest(new Request(BASE + route, init));
const postJson = (route, body, headers = {}) => call(route, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.7', ...headers },
  body: JSON.stringify(body),
});
const cookieFrom = (res) => String(res.headers.get('set-cookie') || '').split(';')[0];

test('GET publik mengembalikan JSON dengan security headers', async () => {
  const res = await call('/api/public/services');
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /application\/json/);
  assert.equal(res.headers.get('x-content-type-options'), 'nosniff');
  assert.equal(res.headers.get('cache-control'), 'no-store');
  assert.ok(Array.isArray(await res.json()));
});

test('endpoint tidak dikenal → 404, metode salah → 405', async () => {
  assert.equal((await call('/api/tidak-ada')).status, 404);
  const res = await call('/api/public/services', { method: 'DELETE' });
  assert.equal(res.status, 405);
  assert.equal((await res.json()).error, 'Metode tidak diizinkan');
});

test('body bukan JSON → 415, JSON rusak → 400, terlalu besar → 413', async () => {
  const notJson = await call('/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'text/plain' }, body: 'x' });
  assert.equal(notJson.status, 415);
  const broken = await call('/api/auth/login', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{' });
  assert.equal(broken.status, 400);
  const big = await call('/api/auth/login', {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ x: 'a'.repeat(1024 * 1024) }),
  });
  assert.equal(big.status, 413);
});

test('login → cookie Secure HttpOnly → /api/auth/me → logout', async () => {
  const login = await postJson('/api/auth/login', { username: 'admin', password: 'admin123' });
  assert.equal(login.status, 200);
  const setCookie = login.headers.get('set-cookie');
  assert.match(setCookie, /HttpOnly/);
  assert.match(setCookie, /Secure/, 'request https harus menghasilkan cookie Secure');
  const cookie = cookieFrom(login);

  const me = await call('/api/auth/me', { headers: { Cookie: cookie } });
  assert.equal(me.status, 200);
  assert.equal((await me.json()).username, 'admin');

  const logout = await postJson('/api/auth/logout', {}, { Cookie: cookie });
  assert.equal(logout.status, 200);
  assert.equal((await call('/api/auth/me', { headers: { Cookie: cookie } })).status, 401);
});

test('login gagal → 401 dengan pesan', async () => {
  const res = await postJson('/api/auth/login', { username: 'admin', password: 'salah' });
  assert.equal(res.status, 401);
  assert.equal((await res.json()).error, 'Username atau password salah');
});

test('route yang menulis respons sendiri (unduh CSV) tetap berfungsi', async () => {
  const login = await postJson('/api/auth/login', { username: 'bo', password: 'bo123' });
  const res = await call('/api/analytics/template.csv', { headers: { Cookie: cookieFrom(login) } });
  assert.equal(res.status, 200);
  assert.match(res.headers.get('content-type'), /text\/csv/);
  assert.match(res.headers.get('content-disposition'), /analytics-template\.csv/);
  assert.ok((await res.text()).length > 0);
});

test('request HEAD tidak mengirim body', async () => {
  const res = await call('/api/public/services', { method: 'HEAD' });
  assert.equal(await res.text(), '');
});
