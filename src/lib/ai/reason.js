'use strict';
// Kalimat penjelasan rekomendasi layanan, ditulis LLM (sama seperti recommendation_reason di
// ai/server/app.py). Bersifat tambahan: bila gagal/lama, pemanggil memakai alasan dari database.

const llm = require('./llm');

/** @returns {Promise<string|null>} */
async function recommendationReason(description, service) {
  if (!llm.isConfigured()) return null;
  const prompt = 'Kamu adalah asisten layanan pelanggan HeelToe Shoe Cleaning. '
    + `Keluhan pelanggan: "${String(description).replace(/"/g, "'")}". Sistem merekomendasikan paket "${service}". `
    + 'Jelaskan secara ramah dalam 2 kalimat bahasa Indonesia mengapa paket ini cocok dan beri 1 tips singkat agar sepatu awet. '
    + 'Jangan menyebut harga atau durasi. Tulis satu paragraf polos tanpa tanda bintang, bullet, atau baris baru.';
  try {
    // Hanya model utama dengan batas waktu pendek: endpoint rekomendasi harus tetap cepat.
    const text = await llm.complete([{ role: 'user', content: prompt }], {
      temperature: 0.5,
      timeoutMs: 6_000,
      models: [llm.config().chatModel],
    });
    const cleaned = text.replace(/\*/g, '').replace(/\s+/g, ' ').trim();
    return cleaned ? cleaned.slice(0, 600) : null;
  } catch (error) {
    console.warn('Alasan rekomendasi memakai teks bawaan:', error?.message || error);
    return null;
  }
}

module.exports = { recommendationReason };
