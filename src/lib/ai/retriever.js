'use strict';
// Pencarian dokumen untuk RAG chatbot.
//
// - Bila embedder dipasang (Cloudflare Workers AI, model @cf/baai/bge-small-en-v1.5 — model yang
//   sama dengan FastEmbed di notebook tim AI), dokumen diurutkan berdasarkan cosine similarity,
//   setara FAISS IndexFlatIP atas vektor ternormalisasi.
// - Tanpa embedder (server Node lokal, tes) atau saat embedder gagal, dipakai skor kata kunci
//   sederhana agar chatbot tetap mendapat konteks.

const MAX_CACHE = 2000;
const docCache = new Map(); // teks dokumen → vektor ternormalisasi
let embedder = null;

/**
 * Pasang fungsi embedding: async (texts: string[]) => number[][].
 * Dipanggil oleh worker/index.js dengan binding Workers AI. null = matikan.
 */
function setEmbedder(fn) {
  embedder = typeof fn === 'function' ? fn : null;
  docCache.clear();
}

function hasEmbedder() {
  return embedder !== null;
}

function normalize(vec) {
  let normSq = 0;
  for (const v of vec) normSq += v * v;
  const inv = normSq > 0 ? 1 / Math.sqrt(normSq) : 0;
  return vec.map((v) => v * inv);
}

function dot(a, b) {
  let sum = 0;
  for (let i = 0; i < a.length; i++) sum += a[i] * b[i];
  return sum;
}

async function embed(texts) {
  const vectors = await embedder(texts);
  if (!Array.isArray(vectors) || vectors.length !== texts.length) {
    throw new Error('Embedder mengembalikan jumlah vektor yang tidak sesuai');
  }
  return vectors.map((v) => normalize(Array.from(v)));
}

async function semanticRank(query, docs) {
  const missing = [...new Set(docs.filter((d) => !docCache.has(d)))];
  if (missing.length) {
    const vectors = await embed(missing);
    if (docCache.size + missing.length > MAX_CACHE) docCache.clear();
    missing.forEach((doc, i) => docCache.set(doc, vectors[i]));
  }
  const [queryVec] = await embed([query]);
  return docs.map((doc, index) => ({ index, score: dot(queryVec, docCache.get(doc)) }));
}

const STOPWORDS = new Set(('yang dan di ke dari untuk dengan atau ini itu ada apa saya aku kamu kak min '
  + 'mau ingin bisa tidak gak nggak ya dong sih kah berapa bagaimana gimana kalau kalo jika sudah '
  + 'akan juga pada per hari sepatu').split(' '));

function keywords(text) {
  return (String(text).toLowerCase().match(/[\p{L}\p{N}]{3,}/gu) || []).filter((w) => !STOPWORDS.has(w));
}

function keywordRank(query, docs) {
  const terms = keywords(query);
  return docs.map((doc, index) => {
    const words = keywords(doc);
    let score = 0;
    for (const term of terms) {
      // Cocok penuh bernilai 1, cocok awalan (misal "kuning" ~ "menguning") bernilai 0.5.
      if (words.includes(term)) score += 1;
      else if (words.some((w) => w.includes(term) || term.includes(w))) score += 0.5;
    }
    return { index, score };
  });
}

/** Ambil topK dokumen paling relevan. Urutan asli dipertahankan untuk skor yang sama. */
async function search(query, docs, topK = 4) {
  if (!docs.length) return [];
  let ranked;
  if (embedder) {
    try {
      ranked = await semanticRank(query, docs);
    } catch (error) {
      console.warn('Embedding RAG gagal, memakai pencarian kata kunci:', error?.message || error);
    }
  }
  if (!ranked) ranked = keywordRank(query, docs);
  return ranked
    .sort((a, b) => b.score - a.score || a.index - b.index)
    .slice(0, Math.min(topK, docs.length))
    .map((r) => docs[r.index]);
}

module.exports = { setEmbedder, hasEmbedder, search };
