'use strict';
// Inferensi model rekomendasi layanan milik tim AI (heeltoe_service_classifier.joblib)
// langsung di JavaScript, sehingga berjalan sama di Node.js maupun Cloudflare Workers.
//
// Model: TfidfVectorizer(word, ngram 1-2, norm l2) + LinearSVC, diekspor ke service-model.json
// oleh ai/export_service_model.py. Skor = coef · tfidf(x) + intercept, persis decision_function
// scikit-learn; skor diubah ke skor relatif 0..1 dengan softmax seperti server Python.

const MODEL = require('./service-model.json');

// Aturan domain dari notebook tim AI (sama dengan ai/server/app.py → apply_domain_rules).
const KIDS_KEYWORDS = ['sepatu anak', 'sepatu sekolah anak', 'sepatu balita', 'sepatu tk', 'sepatu sd', 'kids'];
const PREMIUM_KEYWORDS = ['suede', 'kulit asli', 'leather', 'nubuck', 'beludru', 'velvet', 'satin', 'branded', 'mahal', 'takut rusak', 'bahan sensitif', 'khusus'];
const SPECIAL_SERVICES = new Set(['Reglue', 'Unyellowing', 'Repaint', 'Water Repellent']);

/** Setara token_pattern scikit-learn (?u)\b\w\w+\b: rangkaian huruf/angka/_ minimal 2 karakter. */
function tokenize(text) {
  return String(text || '').toLowerCase().match(/[\p{L}\p{N}_]{2,}/gu) || [];
}

/** Vektor TF-IDF jarang (Map indeks → bobot) yang sudah dinormalisasi L2. */
function vectorize(text, model = MODEL) {
  const tokens = tokenize(text);
  const [minN, maxN] = model.ngram_range;
  const counts = new Map();
  for (let n = minN; n <= maxN; n++) {
    for (let i = 0; i + n <= tokens.length; i++) {
      const idx = model.vocabulary[tokens.slice(i, i + n).join(' ')];
      if (idx !== undefined) counts.set(idx, (counts.get(idx) || 0) + 1);
    }
  }
  const vec = new Map();
  let normSq = 0;
  for (const [idx, count] of counts) {
    const value = (model.sublinear_tf ? 1 + Math.log(count) : count) * model.idf[idx];
    vec.set(idx, value);
    normSq += value * value;
  }
  if (normSq > 0) {
    const inv = 1 / Math.sqrt(normSq);
    for (const [idx, value] of vec) vec.set(idx, value * inv);
  }
  return vec;
}

/** Setara pipeline.decision_function([text])[0]. */
function decisionFunction(text, model = MODEL) {
  const vec = vectorize(text, model);
  return model.classes.map((_, c) => {
    let score = model.intercept[c];
    for (const [idx, value] of vec) score += model.coef[c][idx] * value;
    return score;
  });
}

function softmax(values) {
  const max = Math.max(...values);
  const exps = values.map((v) => Math.exp(v - max));
  const sum = exps.reduce((a, b) => a + b, 0) || 1;
  return exps.map((v) => v / sum);
}

function applyDomainRules(cleaned, predicted) {
  if (SPECIAL_SERVICES.has(predicted)) return predicted;
  let service = predicted;
  if (KIDS_KEYWORDS.some((k) => cleaned.includes(k))) service = 'Kids Shoes Clean';
  if (PREMIUM_KEYWORDS.some((k) => cleaned.includes(k))) service = 'Premium Treatment';
  return service;
}

/**
 * Rekomendasi layanan untuk teks yang sudah dibersihkan (cleanText di recommender.js).
 * Mengembalikan null bila teks tidak mengandung satu pun kata yang dikenal model,
 * agar pemanggil bisa memakai aturan cadangan.
 */
function predictService(cleaned) {
  if (vectorize(cleaned).size === 0) return null;
  const probs = softmax(decisionFunction(cleaned));
  const ranked = MODEL.classes
    .map((service, i) => ({ service, probability: Number(probs[i].toFixed(4)) }))
    .sort((a, b) => b.probability - a.probability);
  const service = applyDomainRules(cleaned, ranked[0].service);
  const chosen = ranked.find((r) => r.service === service);
  return {
    recommended_service: service,
    confidence: chosen ? chosen.probability : null,
    top_recommendations: ranked.slice(0, 3),
    source: 'local_ml',
  };
}

module.exports = { MODEL, tokenize, vectorize, decisionFunction, predictService, applyDomainRules };
