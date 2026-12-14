'use strict';
// Router HTTP mini (tanpa Express): pola path dengan :param, middleware berantai, JSON body.
const { HttpError } = require('./util');

const MAX_BODY = 1024 * 1024; // 1 MB

class Router {
  constructor() { this.routes = []; }
  add(method, pattern, handlers) {
    const keys = [];
    const re = new RegExp('^' + pattern.replace(/:(\w+)/g, (_, k) => { keys.push(k); return '([^/]+)'; }) + '/?$');
    this.routes.push({ method, re, keys, handlers });
  }
  get(p, ...h) { this.add('GET', p, h); }
  post(p, ...h) { this.add('POST', p, h); }
  put(p, ...h) { this.add('PUT', p, h); }
  delete(p, ...h) { this.add('DELETE', p, h); }
  match(method, path) {
    let pathMatched = false;
    for (const r of this.routes) {
      const m = r.re.exec(path);
      if (!m) continue;
      pathMatched = true;
      if (r.method !== method) continue;
      const params = {};
      r.keys.forEach((k, i) => { params[k] = decodeURIComponent(m[i + 1]); });
      return { route: r, params };
    }
    return pathMatched ? 'METHOD' : null;
  }
}

// Body request dibaca dalam dua tahap agar bisa dipakai Node.js dan Cloudflare Workers:
// 1) baca teks mentah (berbeda per runtime), 2) parse JSON (sama untuk keduanya).

// Node.js: baca body dari http.IncomingMessage dengan batas MAX_BODY.
function readNodeRequestText(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (c) => {
      size += c.length;
      if (size > MAX_BODY) { reject(new HttpError(413, 'Data terlalu besar')); req.destroy(); return; }
      chunks.push(c);
    });
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

// Fetch API (Cloudflare Workers): baca body dari Request dengan batas MAX_BODY.
async function readFetchRequestText(request) {
  const declared = Number(request.headers.get('content-length') || 0);
  if (declared > MAX_BODY) throw new HttpError(413, 'Data terlalu besar');
  const buf = await request.arrayBuffer();
  if (buf.byteLength > MAX_BODY) throw new HttpError(413, 'Data terlalu besar');
  return new TextDecoder().decode(buf);
}

function parseJsonBody(text, contentType) {
  if (!text) return {};
  if (!String(contentType || '').includes('application/json')) throw new HttpError(415, 'Content-Type harus application/json');
  try { return JSON.parse(text) || {}; }
  catch { throw new HttpError(400, 'JSON tidak valid'); }
}

function parseCookies(header) {
  const out = {};
  String(header || '').split(';').forEach((p) => {
    const i = p.indexOf('=');
    if (i > 0) out[p.slice(0, i).trim()] = decodeURIComponent(p.slice(i + 1).trim());
  });
  return out;
}

function sendJson(res, status, data, headers = {}) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(body),
    ...headers,
  });
  res.end(body);
}

module.exports = {
  Router, MAX_BODY, readNodeRequestText, readFetchRequestText, parseJsonBody, parseCookies, sendJson,
};
