'use strict';
// Local service recommendation inference:
// 1. Uses exported scikit-learn weights (ml/service_recommender_model.json) when present (Node only).
// 2. Otherwise runs the AI team's model (heeltoe_service_classifier.joblib, exported to
//    src/lib/ai/service-model.json by ai/export_service_model.py). It is bundled, so it
//    also works on Cloudflare Workers.
// 3. Falls back to a deterministic domain-scored classifier when the text has no known words.

const fs = require('node:fs');
const path = require('node:path');
const serviceModel = require('./ai/service-model');

// Dihitung saat dibutuhkan, bukan saat modul dimuat: Cloudflare Workers tidak punya __dirname
// maupun file system, sehingga di sana pemanggilan ini gagal dan inferensi memakai fallback.
const modelJsonPath = () => path.resolve(__dirname, '..', '..', 'ml', 'service_recommender_model.json');

let cachedModel = null;
let loadedChecked = false;

function cleanText(text) {
  return String(text || '')
    .toLowerCase()
    .trim()
    .replace(/\(kasus\s*#\d+\)/g, '')
    .replace(/[^a-z0-9\s-]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function loadExportedModel() {
  if (loadedChecked) return cachedModel;
  loadedChecked = true;
  if (typeof __dirname === 'undefined') return cachedModel; // Cloudflare Workers: langsung fallback
  try {
    const file = modelJsonPath();
    if (fs.existsSync(file)) {
      cachedModel = JSON.parse(fs.readFileSync(file, 'utf8'));
    }
  } catch (err) {
    console.warn('Gagal memuat service_recommender_model.json:', err?.message || err);
    cachedModel = null;
  }
  return cachedModel;
}

function l2Normalize(vec) {
  let normSq = 0;
  for (const val of vec.values()) normSq += val * val;
  if (normSq <= 0) return vec;
  const inv = 1 / Math.sqrt(normSq);
  for (const [k, v] of vec.entries()) vec.set(k, v * inv);
  return vec;
}

function vectorizeWordTfidf(text, spec) {
  const tokens = text.split(' ').filter(Boolean);
  const [minN, maxN] = spec.ngram_range || [1, 2];
  const counts = new Map();
  const vocab = spec.vocabulary;

  for (let n = minN; n <= maxN; n++) {
    for (let i = 0; i <= tokens.length - n; i++) {
      const gram = tokens.slice(i, i + n).join(' ');
      const idx = vocab[gram];
      if (idx !== undefined) {
        counts.set(idx, (counts.get(idx) || 0) + 1);
      }
    }
  }

  const vec = new Map();
  for (const [idx, cnt] of counts.entries()) {
    const tf = spec.sublinear_tf ? 1 + Math.log(cnt) : cnt;
    vec.set(idx, tf * spec.idf[idx]);
  }
  return l2Normalize(vec);
}

function vectorizeCharWbTfidf(text, spec) {
  const tokens = text.split(' ').filter(Boolean);
  const [minN, maxN] = spec.ngram_range || [3, 5];
  const counts = new Map();
  const vocab = spec.vocabulary;

  for (const tok of tokens) {
    const padded = ` ${tok} `;
    for (let n = minN; n <= maxN; n++) {
      for (let i = 0; i <= padded.length - n; i++) {
        const gram = padded.slice(i, i + n);
        const idx = vocab[gram];
        if (idx !== undefined) {
          counts.set(idx, (counts.get(idx) || 0) + 1);
        }
      }
    }
  }

  const vec = new Map();
  for (const [idx, cnt] of counts.entries()) {
    const tf = spec.sublinear_tf ? 1 + Math.log(cnt) : cnt;
    vec.set(idx, tf * spec.idf[idx]);
  }
  return l2Normalize(vec);
}

function extractDomainVector(text, domainSpec) {
  const words = text.split(' ').filter(Boolean);
  const wordCount = words.length;
  const charLen = text.length;
  const avgWordLen = wordCount > 0 ? charLen / wordCount : 0;

  const raw = [];
  for (const pattern of Object.values(domainSpec.patterns)) {
    const re = new RegExp(pattern, 'i');
    raw.push(re.test(text) ? 1 : 0);
  }
  raw.push(charLen, wordCount, avgWordLen);

  return raw.map((val, i) => {
    const scale = domainSpec.scale[i] || 1;
    return (val - domainSpec.mean[i]) / scale;
  });
}

function softmax(logits) {
  const maxLogit = Math.max(...logits);
  const exps = logits.map((v) => Math.exp(v - maxLogit));
  const sum = exps.reduce((a, b) => a + b, 0) || 1;
  return exps.map((v) => v / sum);
}

function predictWithExportedModel(cleaned, model) {
  const wordVec = vectorizeWordTfidf(cleaned, model.word_tfidf);
  const charVec = vectorizeCharWbTfidf(cleaned, model.char_tfidf);
  const domVec = extractDomainVector(cleaned, model.domain_features);

  const wordDim = model.word_tfidf.idf.length;
  const charDim = model.char_tfidf.idf.length;

  const logits = model.classes.map((_, cIdx) => {
    const w = model.coef[cIdx];
    let score = model.intercept[cIdx];
    for (const [idx, val] of wordVec.entries()) score += w[idx] * val;
    for (const [idx, val] of charVec.entries()) score += w[wordDim + idx] * val;
    for (let j = 0; j < domVec.length; j++) score += w[wordDim + charDim + j] * domVec[j];
    return score;
  });

  const probs = softmax(logits);
  const ranked = model.classes
    .map((service, i) => ({ service, probability: Number(probs[i].toFixed(4)) }))
    .sort((a, b) => b.probability - a.probability);

  return {
    recommended_service: ranked[0].service,
    confidence: ranked[0].probability,
    top_recommendations: ranked.slice(0, 3),
    source: 'local_exported_ml',
  };
}

const FALLBACK_RULES = [
  { service: 'Reglue', patterns: [/\b(sol|outsole|lepas|mengelupas|lem|reglue|mangap|jebol|copot)\b/gi], weight: 3.2 },
  { service: 'Unyellowing', patterns: [/\b(kuning|menguning|yellow|yellowing|oksidasi)\b/gi], weight: 3.2 },
  { service: 'Repaint', patterns: [/\b(pudar|cat|repaint|luntur|belang|warna\s+hilang)\b/gi], weight: 3.2 },
  { service: 'Water Repellent', patterns: [/\b(anti\s*air|water\s*repellent|hydrophobic|tahan\s*air|hujan|becek|coating)\b/gi], weight: 3.2 },
  { service: 'Kids Shoes Clean', patterns: [/\b(sepatu\s+anak|anak|balita|tk|sd|kids|bocah)\b/gi], weight: 3.0 },
  { service: 'Premium Treatment', patterns: [/\b(suede|nubuck|kulit|leather|beludru|velvet|satin|branded|mahal|sensitif|premium)\b/gi], weight: 2.8 },
  { service: 'Fast Clean', patterns: [/\b(ringan|debu|cepat|kilat|besok|rutin|harian|tipis)\b/gi], weight: 2.2 },
  { service: 'Deep Clean', patterns: [/\b(insole|bau|apek|tali|lumpur|menyeluruh|dalam|jamur|kotor\s+berat|deep)\b/gi], weight: 2.1 },
];

function predictWithFallback(cleaned) {
  const logits = FALLBACK_RULES.map((rule) => {
    let hits = 0;
    for (const re of rule.patterns) {
      const matches = cleaned.match(re);
      if (matches) hits += matches.length;
    }
    const basePrior = rule.service === 'Deep Clean' ? 0.35 : 0.1;
    return basePrior + hits * rule.weight;
  });

  const probs = softmax(logits);
  const ranked = FALLBACK_RULES
    .map((rule, i) => ({ service: rule.service, probability: Number(probs[i].toFixed(4)) }))
    .sort((a, b) => b.probability - a.probability);

  return {
    recommended_service: ranked[0].service,
    confidence: ranked[0].probability,
    top_recommendations: ranked.slice(0, 3),
    source: 'local_fallback',
  };
}

function predictServiceLocally(rawDescription) {
  const cleaned = cleanText(rawDescription);
  const model = loadExportedModel();
  if (model) {
    return predictWithExportedModel(cleaned, model);
  }
  return serviceModel.predictService(cleaned) || predictWithFallback(cleaned);
}

module.exports = {
  cleanText,
  predictServiceLocally,
};
