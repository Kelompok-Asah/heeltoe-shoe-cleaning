---
title: HeelToe AI API
emoji: 👟
colorFrom: blue
colorTo: green
sdk: docker
app_port: 7860
pinned: false
---

# Server AI HeelToe (permanen)

Server FastAPI untuk **chatbot RAG**, **rekomendasi layanan**, dan **analisis sentimen ulasan**. Ini versi permanen dari notebook [`02_Heeltoe_automation_chatbot_RAG.ipynb`](../02_Heeltoe_automation_chatbot_RAG.ipynb): tidak perlu Google Colab maupun ngrok, dan URL-nya tetap.

> **Production HeelToe tidak memakai server ini.** Di Cloudflare, chatbot, rekomendasi, dan sentimen berjalan langsung di backend ([Mode AI bawaan backend](../../README.md#mode-ai-bawaan-backend)), jadi tidak perlu server atau hosting tambahan. Server ini tetap disimpan sebagai **alternatif dan referensi implementasi Python**:
> - menjalankan model `.joblib` asli dan pipeline FastEmbed + FAISS secara lokal untuk eksperimen tim AI;
> - pindah ke host Python sendiri bila suatu saat dibutuhkan (lihat [Deploy (opsional)](#deploy-opsional)).
>
> Header YAML di bagian paling atas hanya dibaca Hugging Face Spaces dan diabaikan host lain.

```text
Browser ──► Backend HeelToe (Cloudflare Worker / Node.js)
              └─ /api/public/chat, /recommend, /reviews ──► Server AI ini (host Python + Docker)
                                                              ├─ RAG: FastEmbed + FAISS
                                                              ├─ LLM: Groq
                                                              └─ Model scikit-learn (.joblib)
```

## Endpoint

| Endpoint | Token | Request | Response |
|---|---|---|---|
| `GET /` | tidak | – | status server dan konfigurasi (tanpa nilai rahasia) |
| `POST /chat` | ya | `{"message", "history", "business_context"}` | `{"status", "intent", "is_out_of_scope", "reply", "suggested_actions"}` |
| `POST /recommend` | ya | `{"description"}` | `{"recommended_service", "confidence", "top_recommendations", "reason", "source"}` |
| `POST /sentiment` | ya | `{"text"}` | `{"text", "sentiment", "confidence"}` |

Token dikirim sebagai header `Authorization: Bearer <AI_CHAT_API_TOKEN>`. Bila `AI_CHAT_API_TOKEN` belum diatur, semua endpoint `POST` menolak request (503), sehingga server tidak pernah terbuka tanpa token.

**Cara kerja `/chat`:**
1. `business_context` dari database backend (katalog, harga, alamat, jam buka, ongkir) menjadi **sumber fakta utama**. Data statis di `app.py` hanya dipakai bila backend tidak mengirimnya (misalnya saat mencoba lewat `/docs`).
2. RAG mencari 4 potongan paling relevan dari katalog aktif dan aturan perawatan sepatu (FastEmbed `BAAI/bge-small-en-v1.5` + FAISS, cosine similarity).
3. Groq menjawab dalam format JSON. Bila model utama gagal (tidak tersedia, kena limit, atau JSON rusak), server otomatis mencoba model cadangan. Bila keduanya gagal, server membalas `status: "fallback"`.

## Konfigurasi

| Nama | Wajib | Keterangan |
|---|---|---|
| `AI_CHAT_API_TOKEN` | ya | Token acak panjang. Nilainya **harus sama** dengan secret `AI_CHAT_API_TOKEN` di backend. |
| `GROQ_API_KEY` | ya | API key dari [console.groq.com](https://console.groq.com/keys). Tanpa ini `/chat` membalas `fallback`. |
| `GROQ_CHAT_MODEL` | tidak | Default `openai/gpt-oss-120b`. |
| `GROQ_FALLBACK_MODEL` | tidak | Default `openai/gpt-oss-20b`. |
| `EMBEDDING_MODEL` | tidak | Default `BAAI/bge-small-en-v1.5`. |

Membuat token acak (jalankan di terminal):

```powershell
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

## Deploy (opsional)

Tidak diperlukan untuk production HeelToe. Server ini dikemas dengan `Dockerfile`, sehingga bisa di-deploy ke host apa pun yang menerima Docker. Langkah umumnya:

1. Salin kedua model ke folder `ai/server/` (folder ini menjadi *build context* Docker):
   - `heeltoe_service_classifier.joblib` (dari root repo)
   - `ai/heeltoe_sentiment_classifier.joblib`
2. Build dari folder `ai/server/`. Image memakai port `$PORT` bila disediakan host, atau 7860 bila tidak ada.
3. Atur environment/secret `GROQ_API_KEY` dan `AI_CHAT_API_TOKEN` di host.
4. Buka `https://<alamat-server>/`. Server siap bila muncul JSON berisi `"status": "ok"`, `"token_configured": true`, dan `"groq_configured": true`.

Pilihan host per Desember 2026. Cek ulang harganya sebelum memakai, karena bisa berubah.

| Host | Biaya | Catatan |
|---|---|---|
| Google Cloud Run | Gratis dalam kuota, **wajib kartu** untuk akun billing | Bisa build tanpa Docker lokal: `gcloud run deploy --source ai/server`. Atur memori ≥ 1 GiB |
| Render | Ada paket gratis (512 MB) | Tidur setelah 15 menit dan butuh sekitar 1 menit untuk bangun, lebih lama dari timeout chat backend (40 detik) |
| Hugging Face Spaces | **Space Docker butuh akun PRO** | Unggah isi `ai/server/` (termasuk kedua `.joblib`) ke Space dengan SDK Docker; header YAML di atas sudah disiapkan |

Pemakaian server ini membutuhkan sekitar 360 MB RAM setelah semua model dimuat.

## Menghubungkan ke backend

Bila server ini dipakai, backend meneruskan chatbot, rekomendasi, dan sentimen ke server ini, bukan ke Groq langsung. Dari root repo, isi secret berikut (nilai diketik saat diminta):

```powershell
npx wrangler secret put AI_CHAT_API_URL          # https://<alamat-server>/chat
npx wrangler secret put AI_CHAT_API_TOKEN        # token yang sama dengan di server AI
npx wrangler secret put AI_SENTIMENT_API_TOKEN   # token yang sama (untuk analisis sentimen ulasan)
npx wrangler secret put AI_RECOMMEND_API_URL     # opsional: https://<alamat-server>/recommend
```

Secret langsung aktif tanpa deploy ulang. URL sentimen otomatis mengikuti `AI_CHAT_API_URL` (`/chat` diganti `/sentiment`). Untuk server Node.js, isi variabel yang sama di environment server. Untuk kembali ke mode AI bawaan, hapus secret tersebut dengan `npx wrangler secret delete AI_CHAT_API_URL` (dan secret terkait lainnya).

## Menjalankan dan menguji secara lokal

```powershell
pip install -r ai/server/requirements.txt pytest httpx
python -m pytest ai/server -q                     # tes memakai LLM tiruan, tanpa GROQ_API_KEY

$env:AI_CHAT_API_TOKEN = "token-lokal"; $env:GROQ_API_KEY = "<groq-key>"
uvicorn app:app --app-dir ai/server --port 7860   # Swagger: http://127.0.0.1:7860/docs
```

## Catatan dan keterbatasan

- **Host gratis biasanya menidurkan server saat sepi.** Request pertama setelahnya membangunkan server dan bisa butuh lebih dari 40 detik, sehingga chatbot mungkin gagal sekali lalu normal kembali. Masalah ini tidak terjadi pada mode AI bawaan backend.
- **Batas gratis Groq** berlaku per menit dan per hari. Bila model utama tidak tersedia di akun gratis, server otomatis memakai model cadangan. Ganti lewat `GROQ_CHAT_MODEL` bila perlu.
- **Model sentimen** (`heeltoe_sentiment_classifier.joblib`) dilatih dari 20 kalimat, sehingga hasilnya belum dapat diandalkan. Perlu data ulasan yang lebih banyak.
- **Model rekomendasi** memakai `LinearSVC` yang tidak menghasilkan probabilitas. `confidence` adalah skor relatif (softmax dari skor keputusan), bukan probabilitas terkalibrasi.
- Kedua model dilatih dengan scikit-learn 1.6.1 dan diuji berjalan benar dengan versi di `requirements.txt`. Bila model dilatih ulang, simpan dengan versi scikit-learn yang sama dengan `requirements.txt`.
- Bot Telegram di notebook RAG memanggil `/chat` tanpa token, sehingga perlu ditambah header `Authorization` bila diarahkan ke server ini.
