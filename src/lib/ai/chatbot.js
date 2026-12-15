'use strict';
// Chatbot RAG HeelToe yang berjalan langsung di backend (Node.js / Cloudflare Workers).
// Porting dari ai/server/app.py (notebook ai/02_Heeltoe_automation_chatbot_RAG.ipynb):
// prompt, aturan, intent, dan format jawaban dibuat sama agar perilakunya tidak berubah.

const llm = require('./llm');
const retriever = require('./retriever');

const ALLOWED_INTENTS = new Set([
  'service_info_price',
  'shoe_recommendation',
  'booking_location_hours',
  'order_status_warranty',
]);

// Pengetahuan perawatan untuk RAG. Sengaja tanpa harga/jam/alamat agar tidak bertentangan
// dengan data dari database.
const CARE_DOCS = [
  'Aturan Bahan Sensitif (Suede, Nubuck, Leather, kulit asli): rekomendasikan layanan utama Premium Treatment (beserta opsional Water Repellent), tanpa menyarankan Deep Clean biasa.',
  'Butuh cepat (dipakai besok / selesai sekitar 1 hari) dan bahan tidak sensitif: prioritaskan layanan dengan estimasi 1 hari seperti Fast Clean.',
  'Midsole atau sol menguning: layanan yang sesuai adalah Unyellowing.',
  'Sol lepas, menganga, atau lem sepatu terbuka: layanan yang sesuai adalah Reglue.',
  'Warna sepatu atau midsole pudar/terkelupas: layanan yang sesuai adalah Repaint.',
  'Sepatu anak, sepatu sekolah anak, atau sepatu balita: layanan yang sesuai adalah Kids Shoes Clean, kecuali butuh perbaikan khusus (Reglue, Unyellowing, Repaint).',
  'Ingin sepatu tahan hujan, anti air, atau anti noda: layanan yang sesuai adalah Water Repellent.',
  'Kotor berat luar dalam, bau, atau tali sepatu ikut kotor: layanan yang sesuai adalah Deep Clean.',
  'Status pesanan: chatbot tidak dapat melihat data pesanan pelanggan. Pelanggan dapat mengecek status di halaman Lacak Pesanan memakai kode order, atau menghubungi admin.',
  'Garansi & komplain: garansi perbaikan berlaku sesuai ketentuan nota/paket layanan; komplain hasil pengerjaan disampaikan ke admin dengan menyertakan kode order.',
];

const FALLBACK = Object.freeze({
  status: 'fallback',
  intent: null,
  is_out_of_scope: false,
  reply: 'Maaf ya, asisten AI HeelToe sedang sibuk atau mengalami gangguan koneksi sementara. '
    + 'Silakan coba kirim ulang beberapa saat lagi atau hubungi admin HeelToe secara langsung.',
  suggested_actions: ['Coba kirim ulang pertanyaan', 'Cek info jam buka & lokasi'],
});

function rupiah(value) {
  // Rp55.000 — dibuat manual agar tidak bergantung pada data locale Intl di runtime.
  return `Rp${String(Math.max(0, Math.round(Number(value) || 0))).replace(/\B(?=(\d{3})+(?!\d))/g, '.')}`;
}

function buildRagDocuments(ctx) {
  const services = ctx.services.map((s) => (
    `${s.name}: ${(s.description || 'perawatan sepatu/barang').trim()}, `
    + `estimasi pengerjaan ${s.duration_days} hari, harga ${rupiah(s.price)}.`
  ));
  return [...services, ...CARE_DOCS];
}

function buildBusinessKnowledge(ctx) {
  const known = (value) => {
    const cleaned = String(value || '').trim();
    return cleaned || 'Belum diatur di aplikasi; jangan menebak.';
  };
  const services = ctx.services.map((s) => {
    const desc = String(s.description || '').trim();
    return `- ${s.name}${desc ? ` — ${desc}` : ''} (harga ${rupiah(s.price)}, estimasi ${s.duration_days} hari)`;
  }).join('\n') || 'Tidak ada layanan aktif di database. Jangan mengarang daftar atau harga layanan.';
  const delivery = ctx.delivery_fee == null ? 'Belum diatur di aplikasi; jangan menebak.' : rupiah(ctx.delivery_fee);

  return `DATA USAHA TERKINI DARI DATABASE APLIKASI (sumber utama):
- Nama usaha: ${known(ctx.business_name)}
- Alamat: ${known(ctx.address)}
- Nomor telepon: ${known(ctx.phone)}
- Jam operasional: ${known(ctx.open_hours)}
- Ongkos kirim default: ${delivery}
- Katalog layanan aktif:
${services}
Jangan mengganti angka, nama layanan, atau detail di atas dengan pengetahuan umum maupun data lain.`;
}

function buildSystemPrompt(knowledge, ragContext) {
  return `Kamu adalah asisten chatbot resmi untuk usaha HeelToe Shoe Cleaning.
Tugasmu:
1. Klasifikasikan pesan pengguna ke salah satu intent:
   - "service_info_price": jenis layanan, harga, paket, atau estimasi durasi.
   - "shoe_recommendation": cara merawat/membersihkan kondisi atau bahan sepatu tertentu, atau saran paket yang cocok.
   - "booking_location_hours": cara order, antar-jemput, alamat/lokasi, atau jam operasional.
   - "order_status_warranty": status cucian/pesanan, garansi, atau komplain.
2. Jika pertanyaan sepenuhnya di luar konteks perawatan sepatu/tas/apparel dan operasional HeelToe (misalnya coding, politik, resep masakan, matematika, game, kesehatan, keuangan): set "is_out_of_scope": true dan "intent": null, tolak dengan sopan dan singkat, lalu arahkan kembali ke layanan HeelToe.
3. Jika hanya sapaan ringan ("halo", "hai", "makasih"): jawab ramah, tawarkan 4 topik bantuan HeelToe, pilih intent terdekat, dan "is_out_of_scope": false.
4. Gunakan bahasa Indonesia yang sopan, ramah, jelas, dan ringkas. Jawab HANYA berdasarkan data usaha dan hasil pencarian katalog di bawah. DILARANG mengarang nama paket, harga, durasi, alamat, nomor telepon, ongkir, jam operasional, garansi, atau kebijakan.
5. Untuk bahan sensitif (suede, nubuck, leather), rekomendasikan "Premium Treatment" bila ada di katalog (opsional "Water Repellent"), tanpa menyarankan "Deep Clean" biasa.
6. Jika pengguna butuh sepatu selesai cepat (sekitar 1 hari) dan bahannya tidak sensitif, prioritaskan layanan berestimasi 1 hari dari katalog.
7. Chatbot tidak dapat melihat data pesanan. Untuk status pesanan tertentu, arahkan ke halaman Lacak Pesanan (dengan kode order) atau admin. Jangan mengaku sudah memeriksa pesanan.
8. Jika suatu informasi belum tersedia di data, katakan belum tersedia dan sarankan konfirmasi ke admin.
9. Tulis "reply" dalam 1 paragraf ringkas tanpa baris baru, bullet, atau tanda bintang.

${knowledge}

HASIL PENCARIAN KATALOG & ATURAN PERAWATAN (RAG):
${ragContext}

Balas HANYA dalam JSON valid dengan struktur persis:
{"intent": "service_info_price | shoe_recommendation | booking_location_hours | order_status_warranty | null", "is_out_of_scope": true atau false, "reply": "jawaban chatbot", "suggested_actions": ["saran lanjutan 1", "saran lanjutan 2"]}`;
}

function validateUserInput(text) {
  const cleaned = String(text || '').trim();
  if (!cleaned) return 'Pesan masih kosong nih. Silakan ketik pertanyaan seputar layanan HeelToe Shoe Cleaning ya.';
  if (cleaned.length > 500) return 'Pertanyaannya terlalu panjang (maksimal 500 karakter). Coba ringkas pertanyaannya ya.';
  if (!/[\p{L}\p{N}]/u.test(cleaned)) {
    return 'Input kurang jelas. Coba tanyakan soal harga cuci sepatu, rekomendasi perawatan, lokasi/jam buka, atau status pesanan.';
  }
  return null;
}

async function retrieveContext(query, ctx) {
  try {
    const matched = await retriever.search(query, buildRagDocuments(ctx), 4);
    return matched.map((doc) => `- ${doc}`).join('\n');
  } catch (error) {
    console.warn('Pencarian RAG gagal, lanjut tanpa konteks RAG:', error?.message || error);
    return '- (pencarian katalog tidak tersedia saat ini)';
  }
}

const plain = (value) => String(value || '').replace(/\*/g, '').replace(/\s+/g, ' ').trim();

/**
 * Jawab pesan pelanggan. Bentuk hasil sama dengan endpoint /chat server AI Python:
 * { status, intent, is_out_of_scope, reply, suggested_actions }.
 * @param {string} message
 * @param {{role:'user'|'assistant', content:string}[]} history  maksimal 6 terakhir
 * @param {object} ctx  business_context dari database (lihat src/routes/public.js)
 */
async function runChatbot(message, history, ctx) {
  const invalid = validateUserInput(message);
  if (invalid) {
    return {
      status: 'invalid_input',
      intent: null,
      is_out_of_scope: false,
      reply: invalid,
      suggested_actions: ['Cek paket & harga cuci sepatu', 'Tanya jam buka & lokasi'],
    };
  }

  const cleaned = message.trim();
  const systemPrompt = buildSystemPrompt(buildBusinessKnowledge(ctx), await retrieveContext(cleaned, ctx));
  const messages = [
    { role: 'system', content: systemPrompt },
    ...history.slice(-6).map((m) => ({ role: m.role, content: m.content })),
    { role: 'user', content: cleaned },
  ];

  let parsed;
  try {
    parsed = await llm.complete(messages, { json: true, temperature: 0.3 });
  } catch (error) {
    console.warn('Chatbot memakai balasan fallback:', error?.message || error);
    return { ...FALLBACK };
  }

  const reply = plain(parsed.reply);
  if (!reply) return { ...FALLBACK };

  const actions = (Array.isArray(parsed.suggested_actions) ? parsed.suggested_actions : [])
    .map((a) => plain(a).slice(0, 100))
    .filter(Boolean)
    .slice(0, 3);

  if (parsed.is_out_of_scope === true) {
    return {
      status: 'out_of_scope',
      intent: null,
      is_out_of_scope: true,
      reply,
      suggested_actions: actions.length ? actions : ['Lihat layanan & harga', 'Konsultasi kondisi sepatu'],
    };
  }

  return {
    status: 'ok',
    intent: ALLOWED_INTENTS.has(parsed.intent) ? parsed.intent : null,
    is_out_of_scope: false,
    reply,
    suggested_actions: actions,
  };
}

module.exports = {
  CARE_DOCS,
  buildRagDocuments,
  buildBusinessKnowledge,
  buildSystemPrompt,
  validateUserInput,
  runChatbot,
};
