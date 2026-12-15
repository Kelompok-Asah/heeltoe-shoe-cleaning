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

> Header YAML di atas dipakai Hugging Face Spaces. Jangan dihapus.

> **Production HeelToe tidak memakai server ini.** Di Cloudflare, chatbot, rekomendasi, dan sentimen berjalan langsung di backend ([Mode AI bawaan backend](../../README.md#mode-ai-bawaan-backend)), karena Space Docker Hugging Face kini butuh paket PRO. Server ini tetap tersedia sebagai alternatif dan referensi implementasi Python: untuk host Python lain (Render, Google Cloud Run, Hugging Face PRO) atau untuk menjalankan model `.joblib` asli secara lokal.

```text
Browser ──► Backend HeelToe (Cloudflare Worker / Node.js)
              └─ /api/public/chat, /recommend, /reviews ──► Server AI ini (Hugging Face Space)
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
| `GROQ_CHAT_MODEL` | tidak | Default `llama-3.3-70b-versatile`. |
| `GROQ_FALLBACK_MODEL` | tidak | Default `openai/gpt-oss-20b`. |
| `EMBEDDING_MODEL` | tidak | Default `BAAI/bge-small-en-v1.5`. |

Membuat token acak (jalankan di terminal):

```powershell
node -e "console.log(require('crypto').randomBytes(32).toString('hex'))"
```

## Deploy ke Hugging Face Spaces

> Sejak akhir 2026, Space dengan SDK Docker hanya tersedia untuk akun PRO (berbayar). Langkah di bawah berlaku untuk akun PRO. Host lain yang menerima `Dockerfile` bisa memakai langkah serupa.

1. Daftar/login di [huggingface.co](https://huggingface.co), lalu buka **New Space**.
2. Isi **Space name** (misalnya `heeltoe-ai`), pilih **SDK: Docker → Blank**, hardware **CPU basic (free)**, dan visibilitas **Public**.
   Space harus Public agar backend bisa memanggilnya; endpoint tetap terlindungi oleh token.
3. Buka **Settings → Variables and secrets → New secret**, lalu tambahkan `GROQ_API_KEY` dan `AI_CHAT_API_TOKEN`.
4. Buka **Files → Add file → Upload files**, unggah 6 file berikut ke root Space, lalu klik **Commit**:
   - `ai/server/app.py`
   - `ai/server/requirements.txt`
   - `ai/server/Dockerfile`
   - `ai/server/README.md`
   - `heeltoe_service_classifier.joblib` (dari root repo)
   - `ai/heeltoe_sentiment_classifier.joblib`
5. Tunggu build selesai (tab **Logs**, sekitar 3–6 menit) sampai status Space **Running**.
6. Buka `https://<username>-<nama-space>.hf.space/`. Server siap bila muncul JSON berisi `"status": "ok"`, `"token_configured": true`, dan `"groq_configured": true`.

## Menghubungkan ke backend Cloudflare

Dari root repo, isi secret berikut (nilai diketik saat diminta):

```powershell
npx wrangler secret put AI_CHAT_API_URL          # https://<username>-<nama-space>.hf.space/chat
npx wrangler secret put AI_CHAT_API_TOKEN        # token yang sama dengan di Space
npx wrangler secret put AI_SENTIMENT_API_TOKEN   # token yang sama (untuk analisis sentimen ulasan)
npx wrangler secret put AI_RECOMMEND_API_URL     # opsional: https://<username>-<nama-space>.hf.space/recommend
```

Secret langsung aktif tanpa deploy ulang. URL sentimen otomatis mengikuti `AI_CHAT_API_URL` (`/chat` diganti `/sentiment`). Untuk server Node.js, isi variabel yang sama di environment server.

## Menjalankan dan menguji secara lokal

```powershell
pip install -r ai/server/requirements.txt pytest httpx
python -m pytest ai/server -q                     # tes memakai LLM tiruan, tanpa GROQ_API_KEY

$env:AI_CHAT_API_TOKEN = "token-lokal"; $env:GROQ_API_KEY = "<groq-key>"
uvicorn app:app --app-dir ai/server --port 7860   # Swagger: http://127.0.0.1:7860/docs
```

## Catatan dan keterbatasan

- **Space gratis tidur setelah 48 jam tanpa request.** Request pertama setelahnya membangunkan Space (bisa lebih dari 40 detik), sehingga chatbot mungkin gagal sekali lalu normal kembali.
- **Batas gratis Groq** berlaku per menit dan per hari. Bila model utama tidak tersedia di akun gratis, server otomatis memakai model cadangan. Ganti lewat `GROQ_CHAT_MODEL` bila perlu.
- **Model sentimen** (`heeltoe_sentiment_classifier.joblib`) dilatih dari 20 kalimat, sehingga hasilnya belum dapat diandalkan. Perlu data ulasan yang lebih banyak.
- **Model rekomendasi** memakai `LinearSVC` yang tidak menghasilkan probabilitas. `confidence` adalah skor relatif (softmax dari skor keputusan), bukan probabilitas terkalibrasi.
- Kedua model dilatih dengan scikit-learn 1.6.1 dan diuji berjalan benar dengan versi di `requirements.txt`. Bila model dilatih ulang, simpan dengan versi scikit-learn yang sama dengan `requirements.txt`.
- Bot Telegram di notebook RAG memanggil `/chat` tanpa token, sehingga perlu ditambah header `Authorization` bila diarahkan ke server ini.
