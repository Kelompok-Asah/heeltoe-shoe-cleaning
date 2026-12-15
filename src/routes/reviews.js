'use strict';

const { all, get, run, tx } = require('../db');
const {
  bad,
  notFound,
  HttpError,
  now,
  normPhone,
  str,
} = require('../lib/util');
const { requireRole } = require('../lib/auth');
const llm = require('../lib/ai/llm');
const { analyzeSentiment } = require('../lib/ai/sentiment');

const BACKOFFICE = requireRole('backoffice');
const reviewHits = new Map();

function limitReview(ctx) {
  const key = String(ctx.ip || 'unknown');
  const current = Date.now();
  const recent = (reviewHits.get(key) || []).filter(
    (timestamp) => current - timestamp < 60 * 60 * 1000
  );

  if (recent.length >= 5) {
    throw new HttpError(429, 'Terlalu banyak ulasan dari koneksi ini. Coba lagi nanti.');
  }

  recent.push(current);
  reviewHits.set(key, recent);
}

function findOwnedOrder(code, phone) {
  const normalizedPhone = normPhone(phone);

  const order = get(
    `SELECT o.id
       FROM orders o
       JOIN customers c ON c.id = o.customer_id
      WHERE o.code = ? COLLATE NOCASE
        AND c.phone = ?`,
    String(code || '').trim(),
    normalizedPhone || '-'
  );

  if (!order) {
    throw notFound('Order tidak ditemukan. Periksa kembali kode order dan nomor HP.');
  }

  return order.id;
}

function getSentimentEndpoint() {
  const explicitUrl = String(process.env.AI_SENTIMENT_API_URL || '').trim();

  if (explicitUrl) return explicitUrl;

  const chatUrl = String(process.env.AI_CHAT_API_URL || '').trim();

  if (!chatUrl) return '';

  const parsed = new URL(chatUrl);
  let pathname = parsed.pathname.replace(/\/+$/, '');

  if (pathname.toLowerCase().endsWith('/chat')) {
    pathname = pathname.slice(0, -5);
  }

  parsed.pathname = pathname + '/sentiment';

  return parsed.toString();
}

/** Minta label sentimen ke server AI terpisah (ai/server atau notebook Colab). */
async function requestRemoteSentiment(endpoint, comment) {
  const url = new URL(endpoint);

  if (!['http:', 'https:'].includes(url.protocol)) {
    throw new Error('Protokol URL layanan AI tidak didukung.');
  }

  const headers = {
    Accept: 'application/json',
    'Content-Type': 'application/json',
    'ngrok-skip-browser-warning': 'true',
  };

  const token = String(process.env.AI_SENTIMENT_API_TOKEN || '').trim();
  if (token) headers.Authorization = `Bearer ${token}`;

  const upstream = await fetch(url, {
    method: 'POST',
    headers,
    body: JSON.stringify({ text: comment }),
    signal: AbortSignal.timeout(20_000),
  });

  if (!upstream.ok) {
    throw new Error(`Layanan AI merespons HTTP ${upstream.status}.`);
  }

  const payload = await upstream.json();

  if (
    !payload ||
    typeof payload.sentiment !== 'string' ||
    !payload.sentiment.trim()
  ) {
    throw new Error('Respons AI tidak memiliki label sentimen.');
  }

  const confidence = payload.confidence == null
    ? null
    : Number(payload.confidence);

  return { sentiment: payload.sentiment.trim().slice(0, 80), confidence };
}

async function analyzeReview(reviewId, comment) {
  try {
    // Server AI terpisah dipakai bila URL-nya diatur; selain itu LLM bawaan backend
    // (src/lib/ai/sentiment.js) — mode yang dipakai di Cloudflare Workers.
    const endpoint = getSentimentEndpoint();
    let result;
    if (endpoint) {
      result = await requestRemoteSentiment(endpoint, comment);
    } else if (llm.isConfigured()) {
      result = await analyzeSentiment(comment);
    } else {
      throw new Error('Layanan sentiment belum dikonfigurasi (GROQ_API_KEY atau AI_SENTIMENT_API_URL).');
    }

    const { sentiment, confidence } = result;

    if (
      confidence !== null &&
      (!Number.isFinite(confidence) || confidence < 0 || confidence > 1)
    ) {
      throw new Error('Nilai confidence dari AI tidak valid.');
    }

    run(
      `UPDATE customer_reviews
          SET sentiment = ?,
              confidence = ?,
              analysis_status = 'COMPLETED',
              analysis_error = NULL,
              analyzed_at = ?
        WHERE id = ?`,
      sentiment,
      confidence,
      now(),
      reviewId
    );
  } catch (error) {
    console.warn(
      'Analisis sentimen ulasan gagal:',
      error?.message || 'unknown error'
    );

    run(
      `UPDATE customer_reviews
          SET analysis_status = 'FAILED',
              analysis_error = ?,
              analyzed_at = ?
        WHERE id = ?`,
      'Analisis sentimen belum berhasil. Periksa konfigurasi dan layanan AI.',
      now(),
      reviewId
    );
  }

  return get(
    `SELECT rating, comment, sentiment, confidence, analysis_status,
            created_at, analyzed_at
       FROM customer_reviews
      WHERE id = ?`,
    reviewId
  );
}

module.exports = (r) => {
  r.post('/api/public/reviews', async (ctx) => {
    limitReview(ctx);

    const orderId = findOwnedOrder(ctx.body.code, ctx.body.phone);

    const order = get(
      'SELECT status, customer_id FROM orders WHERE id = ?',
      orderId
    );

    if (!['DELIVERED', 'PICKED_UP'].includes(order.status)) {
      throw bad('Ulasan hanya dapat diberikan setelah pesanan selesai diterima.');
    }

    const rating = Number(ctx.body.rating);

    if (!Number.isInteger(rating) || rating < 1 || rating > 5) {
      throw bad('Rating harus berupa angka 1 sampai 5.');
    }

    const comment = str(ctx.body.comment, 'Komentar ulasan', {
      min: 10,
      max: 1000,
    });

    const existing = get(
      'SELECT id FROM customer_reviews WHERE order_id = ?',
      orderId
    );

    if (existing) {
      throw new HttpError(409, 'Ulasan untuk pesanan ini sudah pernah dikirim.');
    }

    let reviewId;

    try {
      reviewId = tx(() => Number(run(
        `INSERT INTO customer_reviews
           (order_id, customer_id, rating, comment, analysis_status, created_at)
         VALUES (?, ?, ?, ?, 'PENDING', ?)`,
        orderId,
        order.customer_id,
        rating,
        comment,
        now()
      ).lastInsertRowid));
    } catch (error) {
      if (String(error?.message || '').includes('UNIQUE constraint failed')) {
        throw new HttpError(409, 'Ulasan untuk pesanan ini sudah pernah dikirim.');
      }
      throw error;
    }

    const review = await analyzeReview(reviewId, comment);

    return {
      message: 'Terima kasih! Ulasan Anda berhasil disimpan.',
      review,
    };
  });

  r.get('/api/reviews/summary', BACKOFFICE, () => {
    const totals = get(
      `SELECT
         COUNT(*) AS total,
         COALESCE(ROUND(AVG(rating), 2), 0) AS average_rating,
         COALESCE(SUM(CASE WHEN analysis_status = 'PENDING' THEN 1 ELSE 0 END), 0) AS pending_analysis,
         COALESCE(SUM(CASE WHEN analysis_status = 'FAILED' THEN 1 ELSE 0 END), 0) AS failed_analysis
       FROM customer_reviews`
    );

    const sentiments = all(
      `SELECT
         COALESCE(sentiment, 'Belum dianalisis') AS sentiment,
         COUNT(*) AS count
       FROM customer_reviews
       GROUP BY sentiment
       ORDER BY count DESC, sentiment`
    );

    const ratings = all(
      `SELECT rating, COUNT(*) AS count
       FROM customer_reviews
       GROUP BY rating
       ORDER BY rating DESC`
    );

    return { ...totals, sentiments, ratings };
  });

  r.get('/api/reviews', BACKOFFICE, (ctx) => {
    const conditions = [];
    const params = [];

    const sentiment = String(ctx.query.sentiment || '').trim();

    if (sentiment && sentiment.toLowerCase() !== 'all') {
      if (sentiment === '__pending__') {
        conditions.push('r.sentiment IS NULL');
      } else {
        conditions.push('LOWER(r.sentiment) = LOWER(?)');
        params.push(sentiment);
      }
    }

    const rating = Number(ctx.query.rating);

    if (
      ctx.query.rating &&
      Number.isInteger(rating) &&
      rating >= 1 &&
      rating <= 5
    ) {
      conditions.push('r.rating = ?');
      params.push(rating);
    }

    const analysisStatus = String(ctx.query.analysis_status || '')
      .trim()
      .toUpperCase();

    if (['PENDING', 'COMPLETED', 'FAILED'].includes(analysisStatus)) {
      conditions.push('r.analysis_status = ?');
      params.push(analysisStatus);
    }

    const where = conditions.length
      ? `WHERE ${conditions.join(' AND ')}`
      : '';

    const pageSize = Math.min(
      100,
      Math.max(1, Number(ctx.query.limit) || 50)
    );

    const reviews = all(
      `SELECT
         r.id,
         r.order_id,
         r.rating,
         r.comment,
         r.sentiment,
         r.confidence,
         r.analysis_status,
         r.created_at,
         r.analyzed_at,
         c.name AS customer_name,
         o.code AS order_code,
         o.status AS order_status
       FROM customer_reviews r
       JOIN customers c ON c.id = r.customer_id
       JOIN orders o ON o.id = r.order_id
       ${where}
       ORDER BY r.created_at DESC, r.id DESC
       LIMIT ?`,
      ...params,
      pageSize
    );

    return { reviews };
  });
};