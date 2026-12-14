'use strict';
// Inti API HeelToe yang dipakai bersama oleh:
//  - server Node.js (server.js)        → lewat handleApi() dengan input dari node:http
//  - Cloudflare Worker (worker/index.js) → lewat handleFetchRequest() dengan Request/Response (Fetch API)
// File ini tidak bergantung pada node:http: input dan output berupa objek biasa.
const { Router, parseCookies, parseJsonBody, readFetchRequestText } = require('./lib/http');
const { HttpError } = require('./lib/util');
const { userFromToken, COOKIE } = require('./lib/auth');

const SECURITY_HEADERS = {
  'X-Content-Type-Options': 'nosniff',
  'Referrer-Policy': 'strict-origin-when-cross-origin',
  'X-Frame-Options': 'SAMEORIGIN',
};

const router = new Router();
require('./routes/public')(router);
require('./routes/auth')(router);
require('./routes/orders')(router);
require('./routes/tasks')(router);
require('./routes/inventory')(router);
require('./routes/admin')(router);
require('./routes/reviews')(router);
require('./routes/analytics')(router);

function jsonResponse(status, data, headers = {}) {
  return {
    status,
    headers: { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store', ...headers },
    body: JSON.stringify(data),
  };
}

// Meniru sebagian kecil http.ServerResponse untuk route yang menulis respons sendiri
// (unduh template CSV dan error unggahan di routes/analytics.js).
function createResponseShim() {
  const shim = {
    status: 200,
    headers: {},
    body: '',
    headersSent: false,
    writableEnded: false,
    writeHead(status, headers = {}) {
      shim.status = status;
      Object.assign(shim.headers, headers);
      shim.headersSent = true;
      return shim;
    },
    end(chunk) {
      if (chunk != null) shim.body += String(chunk);
      shim.headersSent = true;
      shim.writableEnded = true;
    },
  };
  return shim;
}

async function dispatch({ method, url, headers, readText, ip, secure }) {
  const m = router.match(method, url.pathname);
  if (!m) throw new HttpError(404, 'Endpoint tidak ditemukan');
  if (m === 'METHOD') throw new HttpError(405, 'Metode tidak diizinkan');

  const cookies = parseCookies(headers.cookie);
  const res = createResponseShim();
  const extraHeaders = {};
  const ctx = {
    req: { method, headers },
    res,
    cookies,
    params: m.params,
    query: Object.fromEntries(url.searchParams),
    body: method === 'GET' || method === 'HEAD' ? {} : parseJsonBody(await readText(), headers['content-type']),
    user: userFromToken(cookies[COOKIE]),
    ip,
    secure,
    setHeader: (k, v) => { extraHeaders[k] = v; },
  };

  let result;
  for (const h of m.route.handlers) result = await h(ctx);
  if (res.writableEnded) return { status: res.status, headers: res.headers, body: res.body };
  return jsonResponse(200, result === undefined ? { ok: true } : result, { ...SECURITY_HEADERS, ...extraHeaders });
}

/**
 * Jalankan satu request API tanpa bergantung pada runtime.
 * @param {object} input
 * @param {string} input.method
 * @param {URL} input.url
 * @param {Record<string,string>} input.headers  nama header huruf kecil
 * @param {() => Promise<string>} input.readText  membaca body mentah (dipanggil hanya bila perlu)
 * @param {string} input.ip
 * @param {boolean} input.secure                  cookie diberi atribut Secure
 * @returns {Promise<{status:number, headers:Record<string,string>, body:string}>}
 */
async function handleApi(input) {
  try {
    return await dispatch(input);
  } catch (e) {
    const status = e instanceof HttpError ? e.status : 500;
    if (status === 500) console.error(new Date().toISOString(), input.method, input.url.pathname, e);
    return jsonResponse(
      status,
      { error: status === 500 ? 'Terjadi kesalahan di server' : e.message, ...(e.extra || {}) },
      SECURITY_HEADERS,
    );
  }
}

// Adapter Fetch API: Request → Response. Dipakai Cloudflare Worker / Durable Object.
async function handleFetchRequest(request) {
  const url = new URL(request.url);
  const out = await handleApi({
    method: request.method,
    url,
    headers: Object.fromEntries(request.headers),
    readText: () => readFetchRequestText(request),
    ip: request.headers.get('cf-connecting-ip') || '',
    secure: url.protocol === 'https:',
  });
  return new Response(request.method === 'HEAD' ? null : out.body, { status: out.status, headers: out.headers });
}

module.exports = { handleApi, handleFetchRequest, SECURITY_HEADERS };
