'use strict';
// API publik (tanpa login): info usaha, daftar layanan, booking jemput, lacak order, bayar QRIS, dispute, kontak.
const { all, get, run, tx, getSetting } = require('../db');
const { bad, notFound, HttpError, now, normPhone, str, oneOf } = require('../lib/util');
const orders = require('../services/orders');
const qr = require('../lib/qr');
const { predictServiceLocally } = require('../lib/recommender');
const llm = require('../lib/ai/llm');
const { runChatbot } = require('../lib/ai/chatbot');
const { recommendationReason } = require('../lib/ai/reason');

const PUBLIC_KEYS = ['business_name', 'tagline', 'about', 'vision', 'mission', 'address', 'phone', 'email', 'open_hours', 'maps_url', 'instagram', 'delivery_fee'];

// Pembatas sederhana per IP untuk endpoint yang menulis data.
const hits = new Map();
function limit(ctx, key, max, windowMs) {
  const k = `${key}:${ctx.ip}`;
  const t = Date.now();
  const arr = (hits.get(k) || []).filter((x) => t - x < windowMs);
  if (arr.length >= max) throw new HttpError(429, 'Terlalu banyak permintaan, coba lagi nanti');
  arr.push(t);
  hits.set(k, arr);
}

/** Cari order berdasarkan kode + nomor HP pelanggan (verifikasi kepemilikan). */
function findOwnedOrder(code, phone) {
  const p = normPhone(phone);
  const o = get(
    `SELECT o.id FROM orders o JOIN customers c ON c.id = o.customer_id
      WHERE o.code = ? COLLATE NOCASE AND c.phone = ?`, String(code || '').trim(), p || '-');
  if (!o) throw notFound('Order tidak ditemukan. Periksa kembali kode order & nomor HP.');
  return o.id;
}

/** Data usaha terkini dari database untuk konteks chatbot (sumber fakta utama). */
function buildBusinessContext() {
  const services = all(
    `SELECT name, description, price, duration_days
       FROM services
      WHERE active = 1
      ORDER BY sort, name`
  ).map((service) => ({
    name: String(service.name || '').slice(0, 120),
    description: String(service.description || '').slice(0, 300),
    price: Math.max(0, Number(service.price) || 0),
    duration_days: Math.max(0, Number(service.duration_days) || 0),
  }));

  const configuredDeliveryFee = Number(getSetting('delivery_fee', 0));
  return {
    business_name: String(getSetting('business_name', 'HeelToe Shoe Cleaning') || '').slice(0, 100),
    address: String(getSetting('address', '') || '').slice(0, 300),
    phone: String(getSetting('phone', '') || '').slice(0, 30),
    open_hours: String(getSetting('open_hours', '') || '').slice(0, 160),
    delivery_fee: Number.isFinite(configuredDeliveryFee) && configuredDeliveryFee >= 0
      ? configuredDeliveryFee
      : null,
    services,
  };
}

/** Teruskan pesan ke server AI terpisah (ai/server atau notebook Colab) memakai token server. */
async function askRemoteChat(aiUrl, aiToken, body) {
  let upstream;
  try {
    upstream = await fetch(aiUrl, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        Authorization: `Bearer ${aiToken}`,
        // Ngrok may otherwise return its browser interstitial page to server-side clients.
        'ngrok-skip-browser-warning': 'true',
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(40_000),
    });
  } catch (error) {
    if (error && (error.name === 'TimeoutError' || error.name === 'AbortError')) {
      throw new HttpError(504, 'Asisten AI membutuhkan waktu terlalu lama untuk menjawab. Silakan coba lagi.');
    }
    console.warn('Chatbot AI tidak dapat dihubungi:', error?.message || 'network error');
    throw new HttpError(503, 'Layanan AI sedang tidak dapat dihubungi. Pastikan server AI aktif.');
  }

  if (!upstream.ok) {
    if (upstream.status === 401 || upstream.status === 403) {
      throw new HttpError(502, 'Autentikasi layanan AI gagal. Periksa AI_CHAT_API_TOKEN pada kedua server.');
    }
    if (upstream.status === 429) {
      throw new HttpError(503, 'Layanan AI sedang mencapai batas permintaan. Silakan coba lagi nanti.');
    }
    console.warn(`Layanan AI merespons HTTP ${upstream.status}`);
    throw new HttpError(502, 'Layanan AI mengembalikan respons yang tidak berhasil.');
  }

  try {
    return await upstream.json();
  } catch {
    throw new HttpError(502, 'Respons layanan AI bukan JSON yang valid.');
  }
}

function publicView(id) {
  const o = orders.orderFull(id);
  const pending = o.payments.find((p) => p.method === 'QRIS' && p.status === 'PENDING');
  return {
    code: o.code,
    status: o.status,
    status_label: o.status_label,
    customer_name: o.customer_name,
    return_method: o.return_method,
    created_at: o.created_at,
    due_date: o.due_date,
    items: o.items.map((i) => ({ service_name: i.service_name, shoe: i.shoe, qty: i.qty, price: i.price })),
    subtotal: o.subtotal, discount: o.discount, delivery_fee: o.delivery_fee,
    total: o.total, paid: o.paid, refunded: o.refunded, outstanding: o.outstanding, payment_status: o.payment_status,
    timeline: o.logs.map((l) => ({ status: l.status, label: orders.STATUS[l.status], note: l.note, at: l.created_at })),
    deliveries: o.deliveries.map((d) => ({ type: d.type, status: d.status, label: orders.DSTATUS[d.status], scheduled_at: d.scheduled_at, courier: d.courier_name ? d.courier_name.replace(/\s*\(.*\)/, '') : null })),
    review: get('SELECT rating, comment, sentiment, confidence, analysis_status, created_at, analyzed_at FROM customer_reviews WHERE order_id = ?', id) || null,
    pending_qris: pending ? paymentView(pending) : null,
    disputes: all('SELECT id, code, category, status, resolution, refund_amount, description, created_at FROM disputes WHERE order_id = ? ORDER BY id DESC', id)
      .map((d) => ({ ...d, messages: all('SELECT author_type, author_name, message, created_at FROM dispute_messages WHERE dispute_id = ? ORDER BY id', d.id) })),
  };
}

function paymentView(p) {
  return {
    ref: p.ref, amount: p.amount, status: p.status, method: p.method,
    expires_at: p.expires_at, qris_payload: p.status === 'PENDING' ? p.qris_payload : null,
    qr_svg: p.status === 'PENDING' && p.qris_payload ? qr.toSvg(p.qris_payload) : null,
    is_demo: /DEMO/.test(getSetting('qris_static') || ''),
  };
}

module.exports = (r) => {
  r.get('/api/public/info', () => {
    const out = {};
    for (const k of PUBLIC_KEYS) out[k] = getSetting(k, '');
    out.mission = (out.mission || '').split('|').filter(Boolean);
    out.delivery_fee = Number(out.delivery_fee || 0);
    out.stats = get(`SELECT (SELECT COUNT(*) FROM orders WHERE status IN ('DELIVERED','PICKED_UP')) AS done,
                            (SELECT COUNT(*) FROM customers) AS customers`);
    return out;
  });

  r.get('/api/public/services', () =>
    all('SELECT id, code, name, description, price, duration_days FROM services WHERE active = 1 ORDER BY sort, name'));

r.post('/api/public/booking', (ctx) => {
    limit(ctx, 'booking', 8, 60 * 60 * 1000);
    const b = ctx.body;
    const name = str(b.name, 'Nama', { max: 80 });
    const phone = str(b.phone, 'Nomor HP', { max: 20 });
    const address = str(b.address, 'Alamat penjemputan', { max: 300 });
    const pairs = Math.min(20, Math.max(1, Number(b.pairs) || 1));
    const svc = b.service_id ? get('SELECT id, name FROM services WHERE id = ? AND active = 1', Number(b.service_id)) : null;
    const schedule = b.schedule ? String(b.schedule).replace('T', ' ').slice(0, 16) : null;
    const returnMethod = b.return_method === 'STORE' ? 'STORE' : 'DELIVERY';

    // Petakan array items dari form booking ke format yang diharapkan orders.createOrder
    const validItems = Array.isArray(b.items)
      ? b.items
          .slice(0, 20)
          .filter((it) => it && Number(it.service_id))
          .map((it) => ({
            service_id: Number(it.service_id),
            shoe: [it.brandType, it.colorMaterial].filter(Boolean).join(' - ').slice(0, 120) || 'Sepatu',
            qty: 1,
            condition_note: it.colorMaterial ? String(it.colorMaterial).slice(0, 300) : null,
          }))
      : [];

    const notes = [
      `${pairs} pasang`,
      svc ? `layanan: ${svc.name}` : null,
      b.notes ? String(b.notes).slice(0, 300) : null,
    ].filter(Boolean).join(' · ');

    const fee = returnMethod === 'DELIVERY' ? Number(getSetting('delivery_fee', 0)) : 0;

    const id = tx(() => {
      const oid = orders.createOrder({
        customer: { name, phone, address },
        items: validItems, // <-- Item sepatu langsung tersimpan ke order_items
        booked: true,
        source: 'WEB',
        returnMethod,
        address: returnMethod === 'DELIVERY' ? address : null,
        deliveryFee: fee,
        notes,
      });
      orders.createDelivery(oid, 'PICKUP', {
        address,
        phone: normPhone(phone),
        scheduledAt: schedule ? schedule + ':00' : null,
        note: 'Booking dari website',
      });
      return oid;
    });

    const o = get('SELECT code FROM orders WHERE id = ?', id);
    return { code: o.code, message: 'Booking diterima! Kurir kami akan menghubungi Anda sebelum menjemput.' };
  });
  // Chatbot publik: browser hanya berbicara ke Node.js; token AI tidak pernah dikirim ke frontend.
  r.post('/api/public/chat', async (ctx) => {
    limit(ctx, 'chat', 30, 10 * 60 * 1000);

    if (typeof ctx.body.message !== 'string') throw bad('Pesan harus berupa teks');
    const message = str(ctx.body.message, 'Pesan', { max: 500 });

    const history = (Array.isArray(ctx.body.history) ? ctx.body.history : [])
      .slice(-6)
      .filter((item) => (
        item &&
        (item.role === 'user' || item.role === 'assistant') &&
        typeof item.content === 'string' &&
        item.content.trim().length > 0 &&
        item.content.length <= 500
      ))
      .map((item) => ({ role: item.role, content: item.content.trim() }));

    // Dua mode:
    // - AI_CHAT_API_URL diisi  → teruskan ke server AI terpisah (ai/server, Colab/ngrok).
    // - selain itu             → chatbot bawaan backend: Groq + RAG (src/lib/ai/chatbot.js),
    //                            mode yang dipakai di Cloudflare Workers.
    const aiUrlValue = String(process.env.AI_CHAT_API_URL || '').trim();
    const aiToken = String(process.env.AI_CHAT_API_TOKEN || '').trim();
    if (aiUrlValue && !aiToken) {
      throw new HttpError(503, 'Asisten AI belum dikonfigurasi. Atur AI_CHAT_API_TOKEN pada backend.');
    }
    if (!aiUrlValue && !llm.isConfigured()) {
      throw new HttpError(503, 'Asisten AI belum dikonfigurasi. Atur GROQ_API_KEY (atau AI_CHAT_API_URL dan AI_CHAT_API_TOKEN) pada backend.');
    }

    let aiUrl = null;
    if (aiUrlValue) {
      try {
        aiUrl = new URL(aiUrlValue);
        if (!['http:', 'https:'].includes(aiUrl.protocol)) throw new Error('Unsupported protocol');
      } catch {
        throw new HttpError(503, 'Konfigurasi URL layanan AI tidak valid.');
      }
    }

    // Katalog dan informasi usaha selalu diambil dari SQLite saat request dibuat.
    // Dengan begitu harga/jam operasional yang diubah admin tidak bergantung pada
    // salinan statis yang mungkin sudah kedaluwarsa di notebook AI.
    const businessContext = buildBusinessContext();

    const payload = aiUrl
      ? await askRemoteChat(aiUrl, aiToken, { message, history, business_context: businessContext })
      : await runChatbot(message, history, businessContext);

    if (!payload || typeof payload.reply !== 'string' || !payload.reply.trim()) {
      throw new HttpError(502, 'Respons layanan AI tidak memiliki jawaban yang valid.');
    }

    const allowedStatuses = new Set(['ok', 'invalid_input', 'out_of_scope', 'fallback']);
    const allowedIntents = new Set([
      'service_info_price',
      'shoe_recommendation',
      'booking_location_hours',
      'order_status_warranty',
    ]);

    return {
      status: allowedStatuses.has(payload.status) ? payload.status : 'ok',
      intent: allowedIntents.has(payload.intent) ? payload.intent : null,
      is_out_of_scope: payload.is_out_of_scope === true,
      reply: payload.reply.trim(),
      suggested_actions: Array.isArray(payload.suggested_actions)
        ? payload.suggested_actions
            .filter((item) => typeof item === 'string' && item.trim())
            .slice(0, 3)
            .map((item) => item.trim().slice(0, 100))
        : [],
    };
  });

  // Rekomendasi paket layanan sepatu (hybrid: FastAPI jika dikonfigurasi, selain itu model ML tim AI
  // yang dijalankan langsung di JavaScript — src/lib/ai/service-model.js).
  r.post('/api/public/recommend', async (ctx) => {
    limit(ctx, 'recommend', 60, 10 * 60 * 1000);
    if (typeof ctx.body.description !== 'string') throw bad('Deskripsi kondisi sepatu harus berupa teks');
    const description = str(ctx.body.description, 'Deskripsi kondisi sepatu', { min: 3, max: 500 });

    let prediction = null;
    const remoteUrlValue = String(process.env.AI_RECOMMEND_API_URL || '').trim();
    if (remoteUrlValue) {
      try {
        const remoteUrl = new URL(remoteUrlValue);
        if (['http:', 'https:'].includes(remoteUrl.protocol)) {
          const headers = {
            Accept: 'application/json',
            'Content-Type': 'application/json',
            'ngrok-skip-browser-warning': 'true',
          };
          const token = String(process.env.AI_CHAT_API_TOKEN || '').trim();
          if (token) headers.Authorization = `Bearer ${token}`;

          const upstream = await fetch(remoteUrl, {
            method: 'POST',
            headers,
            body: JSON.stringify({ description }),
            signal: AbortSignal.timeout(10_000),
          });
          if (upstream.ok) {
            const payload = await upstream.json();
            if (payload && typeof payload.recommended_service === 'string' && payload.recommended_service.trim()) {
              prediction = {
                recommended_service: payload.recommended_service.trim(),
                confidence: typeof payload.confidence === 'number' ? payload.confidence : null,
                top_recommendations: Array.isArray(payload.top_recommendations) ? payload.top_recommendations : [],
                reason: typeof payload.reason === 'string' ? payload.reason.trim() : null,
                source: payload.source || 'fastapi_ml',
              };
            }
          }
        }
      } catch (err) {
        console.warn('Layanan rekomendasi AI tidak dapat dihubungi, memakai fallback lokal:', err?.message || err);
      }
    }

    if (!prediction) {
      prediction = predictServiceLocally(description);
      prediction.reason = await recommendationReason(description, prediction.recommended_service);
    }

    const serviceRow = get(
      `SELECT id, code, name, description, price, duration_days
         FROM services
        WHERE active = 1 AND LOWER(name) = LOWER(?)`,
      prediction.recommended_service
    );

    return {
      description,
      recommended_service: serviceRow ? serviceRow.name : prediction.recommended_service,
      service_id: serviceRow ? serviceRow.id : null,
      service_code: serviceRow ? serviceRow.code : null,
      price: serviceRow ? serviceRow.price : null,
      estimated_duration_days: serviceRow ? serviceRow.duration_days : null,
      confidence: prediction.confidence,
      top_recommendations: prediction.top_recommendations,
      reason: prediction.reason || (serviceRow
        ? `Paket ${serviceRow.name}: ${serviceRow.description} (estimasi ${serviceRow.duration_days} hari).`
        : `Berdasarkan kondisi sepatu Anda, paket ${prediction.recommended_service} paling sesuai.`),
      source: prediction.source,
    };
  });

  r.post('/api/public/track', (ctx) => {
    limit(ctx, 'track', 60, 10 * 60 * 1000);
    return publicView(findOwnedOrder(ctx.body.code, ctx.body.phone));
  });

  r.post('/api/public/pay-qris', (ctx) => {
    limit(ctx, 'payqris', 20, 10 * 60 * 1000);
    const id = findOwnedOrder(ctx.body.code, ctx.body.phone);
    return paymentView(orders.createQris(id));
  });

  r.post('/api/public/payment-status', (ctx) => {
    const id = findOwnedOrder(ctx.body.code, ctx.body.phone);
    orders.expireStale();
    const p = get('SELECT * FROM payments WHERE ref = ? AND order_id = ?', String(ctx.body.ref || ''), id);
    if (!p) throw notFound('Pembayaran tidak ditemukan');
    return { ...paymentView(p), ...orders.money(id) };
  });

  r.post('/api/public/disputes', (ctx) => {
    limit(ctx, 'dispute', 5, 60 * 60 * 1000);
    const id = findOwnedOrder(ctx.body.code, ctx.body.phone);
    const category = oneOf(ctx.body.category, 'Kategori', ['DAMAGE', 'LOST', 'QUALITY', 'LATE', 'PAYMENT', 'OTHER']);
    const description = str(ctx.body.description, 'Deskripsi keluhan', { max: 1500, min: 10 });
    const o = get('SELECT o.status, c.name FROM orders o JOIN customers c ON c.id = o.customer_id WHERE o.id = ?', id);
    if (o.status === 'CANCELLED') throw bad('Order yang dibatalkan tidak bisa diajukan komplain');
    const open = get(`SELECT code FROM disputes WHERE order_id = ? AND status IN ('OPEN','INVESTIGATING')`, id);
    if (open) throw bad(`Masih ada komplain aktif (${open.code}) untuk order ini. Silakan balas di thread tersebut.`);
    return tx(() => {
      const code = orders.nextCode('disputes', 'DSP');
      const t = now();
      const did = Number(run(`INSERT INTO disputes (code, order_id, category, description, status, source, created_at, updated_at)
                              VALUES (?, ?, ?, ?, 'OPEN', 'CUSTOMER', ?, ?)`, code, id, category, description, t, t).lastInsertRowid);
      run(`INSERT INTO dispute_messages (dispute_id, author_type, author_name, message, created_at) VALUES (?, 'CUSTOMER', ?, ?, ?)`, did, o.name, description, t);
      run(`INSERT INTO dispute_messages (dispute_id, author_type, author_name, message, created_at) VALUES (?, 'SYSTEM', 'Sistem', ?, ?)`,
        did, 'Komplain diterima. Tim kami akan merespons maksimal 1×24 jam kerja.', t);
      return { code, message: 'Komplain terkirim. Pantau balasan kami di halaman ini.' };
    });
  });

  r.post('/api/public/disputes/:code/messages', (ctx) => {
    limit(ctx, 'dmsg', 30, 60 * 60 * 1000);
    const id = findOwnedOrder(ctx.body.order_code, ctx.body.phone);
    const d = get('SELECT * FROM disputes WHERE code = ? AND order_id = ?', ctx.params.code, id);
    if (!d) throw notFound('Komplain tidak ditemukan');
    if (!['OPEN', 'INVESTIGATING'].includes(d.status)) throw bad('Komplain sudah ditutup');
    const message = str(ctx.body.message, 'Pesan', { max: 1500 });
    const c = get('SELECT c.name FROM orders o JOIN customers c ON c.id = o.customer_id WHERE o.id = ?', id);
    run(`INSERT INTO dispute_messages (dispute_id, author_type, author_name, message, created_at) VALUES (?, 'CUSTOMER', ?, ?, ?)`, d.id, c.name, message, now());
    run('UPDATE disputes SET updated_at = ? WHERE id = ?', now(), d.id);
    return { ok: true };
  });

  r.post('/api/public/contact', (ctx) => {
    limit(ctx, 'contact', 5, 60 * 60 * 1000);
    run('INSERT INTO contact_messages (name, phone, message, created_at) VALUES (?, ?, ?, ?)',
      str(ctx.body.name, 'Nama', { max: 80 }), str(ctx.body.phone, 'Nomor HP', { required: false, max: 20 }),
      str(ctx.body.message, 'Pesan', { max: 1500 }), now());
    return { message: 'Terima kasih! Pesan Anda sudah kami terima.' };
  });
};

module.exports.paymentView = paymentView;
