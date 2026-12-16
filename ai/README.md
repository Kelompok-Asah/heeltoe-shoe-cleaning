# Dokumentasi Modul AI & Kontrak API — HeelToe Shoe Cleaning 

Dokumen ini merangkum dokumentasi teknis modul AI/ML, integrasi backend & widget chatbot, bot Telegram, pengujian, serta kontrak API untuk sistem digitalisasi *progress tracking* dan manajemen antrian **HeelToe Shoe Cleaning** (Cilacap, Jawa Tengah) pada program Capstone Asah 2026.

> **Catatan Sumber & Prioritas Data:** Untuk aspek yang bersinggungan—khususnya **format output**, **metrik**, **pipeline klasifikasi layanan**, **endpoint/integrasi API**, serta **evaluasi & keterbatasan model rekomendasi**—acuan utama mengikuti file upgrade tim (`ml/train_service_recommender.py`, `ml/recommender_evaluation_report.md`, `ai/api_server.py`, `src/lib/recommender.js`, `src/routes/public.js`, dan `test/recommend.test.js`). Detail operasional chatbot, RAG, bot Telegram, konfigurasi Colab/Node.js, perilaku widget, dan pengujian E2E digabungkan dari notebook utama AI serta dokumentasi integrasi sistem.

---

## 1. Deskripsi Masalah & Ruang Lingkup Proyek

HeelToe Shoe Cleaning merupakan usaha jasa perawatan, pencucian, dan perbaikan (reparasi) sepatu, tas, serta *apparel* yang beroperasi di Cilacap, Jawa Tengah. Berdasarkan wawancara bersama pihak UMKM (22 Oktober 2026) serta dokumen *Use Case* dan *Project Plan* tim, kendala operasional utama meliputi:

* **Progress Tracking & Pembagian Tugas Multi-Pengerja:** Satu barang sering membutuhkan beberapa jenis pengerjaan berbeda (misalnya pencucian dan reparasi) yang ditangani oleh staf berbeda, namun pencatatan tugas dan status progres belum berjalan optimal secara *real-time*.
* **Pengelolaan Antrian & Pencarian Barang di Rak:** Saat volume pesanan meningkat, penumpukan antrian dapat memengaruhi ketepatan target waktu pengerjaan, sementara belum terintegrasinya penomoran rak *display* membuat proses pencarian barang saat pengambilan membutuhkan waktu lebih lama.
* **Bantuan AI pada Rekomendasi Layanan, Chatbot Web, & Bot Telegram:** Sistem AI membantu merekomendasikan paket layanan berdasarkan keluhan pelanggan (untuk dikonfirmasi staf) serta melayani tanya-jawab seputar paket layanan, harga, durasi, lokasi, dan jam operasional melalui chatbot web maupun bot Telegram tanpa mengakses data transaksi pelanggan secara langsung.

---

## 2. Sumber Data, Database Dinamis, & Library

### A. Sumber Data & Konteks Usaha

* **Dataset Rekomendasi Layanan (`heeltoe_AI_dataset_web_aligned_final.xlsx`, sheet `dataset`):** Memuat 766 catatan pada 8 kelas `recommended_service` (`Reglue`: 250, `Deep Clean`: 150, `Repaint`: 100, `Fast Clean`: 100, `Premium Treatment`: 100, `Unyellowing`: 50, `Water Repellent`: 8, `Kids Shoes Clean`: 8), dibagi secara *stratified* 80/20 (`train = 612`, `test = 154`, `random_state = 42`) dengan `description` sebagai fitur input `X` dan `recommended_service` sebagai target `y` (kolom `estimated_duration_days` dan `reason` dikecualikan agar tidak terjadi kebocoran data).
* **Data Usaha & Katalog Harga Dinamis (`business_context` dari SQLite):** Setiap request dari `/api/public/chat` Node.js menyertakan `business_context` yang dibaca langsung dari SQLite:
* Nama usaha, alamat, nomor telepon, jam operasional, dan ongkir *default* dari tabel `settings`.
* Daftar layanan aktif beserta deskripsi, harga, dan estimasi durasi dari tabel `services` (`Fast Clean`, `Deep Clean`, `Premium Treatment`, `Unyellowing`, `Repaint`, `Reglue`, `Water Repellent`, `Kids Shoes Clean`).
* Layanan AI memakai konteks dinamis tersebut sebagai sumber utama saat menjawab sehingga perubahan layanan/harga melalui dashboard langsung terbaca pada percakapan berikutnya tanpa mengedit notebook. Katalog statis dan indeks vektor RAG di notebook menjadi acuan/fallback ketika endpoint dipanggil tanpa `business_context` (misalnya pengujian lokal notebook atau bot Telegram).


* **Batasan Akses Transaksi:** Chatbot tidak memiliki akses langsung untuk membaca transaksi pelanggan; untuk pertanyaan status order tertentu, chatbot mengarahkan pelanggan ke fitur lacak pesanan atau admin, bukan mengaku sudah memeriksa transaksi.
* **Data Pendukung Lain:** Indeks vektor lokal FAISS (`BAAI/bge-small-en-v1.5`) untuk pencarian katalog/aturan perawatan sepatu pada modul RAG, serta data ulasan sentimen (`reviews_heeltoe.csv`) pada notebook analisis sentimen.

### B. Library & Runtime

* **Python (Training, Evaluasi, FastAPI, RAG, & Bot Telegram):** `fastapi`, `uvicorn`, `pydantic`, `joblib`, `numpy`, `pandas`, `scikit-learn` (`Pipeline`, `ColumnTransformer`, `TfidfVectorizer`, `LogisticRegression`, `LinearSVC`, `MultinomialNB`, `RandomForestClassifier`, `GridSearchCV`, `StratifiedKFold`, `StandardScaler`, `MinMaxScaler`, metrik evaluasi & `classification_report`), `Sastrawi`, `groq`, `fastembed`, `faiss-cpu`, `pyngrok`, `requests`.
* **JavaScript di Backend (Inferensi Production):** Chatbot RAG, model rekomendasi hasil ekspor, dan sentimen di `src/lib/ai/`. Berjalan di Node.js maupun Cloudflare Workers, memakai Groq lewat `fetch` dan Workers AI untuk embedding.
* **Node.js & Frontend (Backend, Widget, & Pengujian):** Runtime Node.js (`node:test`, `node:assert/strict`, `node:child_process`, `node:http`, `node:fs`, `node:path`, `node:os`, `fetch`), React frontend, serta *test runner* unit/integrasi dan E2E.

---

## 3. Arsitektur Model Rekomendasi Layanan

Pada pipeline pelatihan (`ml/train_service_recommender.py`) dan laporan evaluasi (`ml/recommender_evaluation_report.md`), seluruh transformasi fitur dienkapsulasi di dalam `ColumnTransformer` + `Pipeline` dan di-fit **hanya** pada data latih (`X_train`):

* **Pembersihan Teks (`clean_text`):** Mengubah teks ke huruf kecil, menghapus pola `(kasus #\d+)`, menyisakan karakter `[a-z0-9\s\-]`, dan menormalkan spasi.
* **Fitur Baseline:** Word-level `TfidfVectorizer(lowercase=True, ngram_range=(1, 2))`.
* **Fitur Rekayasa (`ColumnTransformer`):**
* `word_tfidf`: `TfidfVectorizer(lowercase=True, ngram_range=(1, 2), sublinear_tf=True, min_df=1)`.
* `char_tfidf`: `TfidfVectorizer(analyzer="char_wb", ngram_range=(3, 5), sublinear_tf=True, min_df=2)` untuk menangani variasi morfologi dan *typo* bahasa Indonesia.
* `domain_feats`: `DomainFeatureExtractor` (8 sinyal regex domain: `has_kids_kw`, `has_sensitive_material_kw`, `has_reglue_kw`, `has_unyellowing_kw`, `has_repaint_kw`, `has_water_repellent_kw`, `has_fast_clean_kw`, `has_deep_clean_kw`, ditambah 3 fitur struktur teks `char_len`, `word_count`, `avg_word_len`) yang di-scale dengan `StandardScaler` (`MinMaxScaler` untuk model non-negatif).


* **Ekspor & Inferensi Hybrid:** Model terbaik diekspor ke `heeltoe_service_classifier.joblib` dan parameter model linear (`LogisticRegression` + `ColumnTransformer`) diekspor ke `ml/service_recommender_model.json` agar dapat dijalankan langsung di Node.js (`src/lib/recommender.js`) dengan *fallback* aturan domain (`FALLBACK_RULES`) apabila file JSON tidak tersedia.

---

## 4. Konfigurasi Deployment & Kontrak API Bersama Tim Full-Stack

### A. Notebook Utama AI & Secrets Google Colab

* **Notebook Utama AI (`02_Heeltoe_automation_chatbot_RAG.ipynb`):** Menyediakan fitur utama AI secara terpadu dalam satu runtime, mencakup:
  1. Rekomendasi paket layanan (`POST /recommend`) menggunakan `heeltoe_service_classifier.joblib` dan penjelasan Groq.
  2. Chatbot konsultasi & FAQ berbasis RAG (`POST /chat`) menggunakan embedding `FastEmbed` (`BAAI/bge-small-en-v1.5`), pencarian vektor `FAISS`, dan LLM Groq `llama-3.3-70b-versatile`. **Catatan:** Groq menghentikan model ini untuk tier gratis sejak 16 Agustus 2026 (HTTP 404), sehingga nama model di notebook perlu diganti ke `openai/gpt-oss-120b`, seperti yang sudah dilakukan pada `ai/server/` dan backend.
  3. Integrasi bot Telegram (`@heeltoe_shoe_bot`) melalui mekanisme *polling* `getUpdates` yang meneruskan pesan pengguna ke endpoint lokal `[http://127.0.0.1:8000/chat](http://127.0.0.1:8000/chat)`.


* **AI Bawaan Backend (`src/lib/ai/`, dipakai di production Cloudflare):** Logika notebook RAG di-*port* ke JavaScript agar berjalan di Cloudflare Workers tanpa server Python. Prompt, aturan, intent, dan format JSON-nya sama. LLM tetap Groq (`openai/gpt-oss-120b`, cadangan `openai/gpt-oss-20b`). Embedding RAG memakai Workers AI `@cf/baai/bge-small-en-v1.5` (pooling CLS), dan urutan dokumennya terbukti sama dengan FastEmbed + FAISS. Rekomendasi memakai `heeltoe_service_classifier.joblib` yang diekspor ke JSON. Sentimen ulasan diklasifikasi Groq (`Positif`/`Negatif`), menggantikan model sentimen 20 kalimat. Detail ada di [README utama](../README.md#mode-ai-bawaan-backend).
* **Server AI Permanen (`ai/server/`, alternatif):** Versi *standalone* dari notebook RAG untuk host Python yang mendukung Docker. Server ini menyediakan `/chat`, `/recommend`, dan `/sentiment` dalam satu server tanpa Colab/Ngrok. Server ini menerapkan kontrak di bagian C: token `Bearer` wajib pada semua endpoint `POST`, `business_context` dari backend sebagai sumber fakta utama, dan RAG FastEmbed + FAISS atas katalog aktif dan aturan perawatan. Panduan deploy dan penghubungan ke backend ada di [`ai/server/README.md`](server/README.md).
* **Server Produksi Mandiri (`ai/api_server.py`):** Versi *standalone* FastAPI (`HeelToe AI Recommendation API v2.0.0`) untuk inferensi rekomendasi layanan tanpa ketergantungan runtime Colab.
* **Secrets Google Colab (ikon kunci):**
* `GROQ_API_KEY`: API key dari Groq.
* `NGROK_AUTH_TOKEN`: token autentikasi Ngrok.
* `AI_CHAT_API_TOKEN`: token acak rahasia yang sama dengan nilai `AI_CHAT_API_TOKEN` di backend Node.js.
* `TELEGRAM_BOT_TOKEN`: token bot Telegram untuk menjalankan `@heeltoe_shoe_bot` pada cell bot Telegram.


* **Urutan Eksekusi Colab:** Unggah `heeltoe_service_classifier.joblib` ke *root* runtime Colab (wajib jika endpoint `/recommend` diaktifkan). Jalankan notebook dari atas ke bawah; server Uvicorn dan tunnel Ngrok baru dijalankan setelah seluruh route terdaftar sehingga endpoint `/recommend` dan `/chat` siap menerima request sebelum loop bot Telegram dijalankan.

### B. Konfigurasi Environment Variable Backend

Backend (Node.js lokal maupun Cloudflare Worker) memilih mode AI secara otomatis.

**Mode AI bawaan backend (dipakai di production Cloudflare):** cukup satu secret.

* `GROQ_API_KEY`: API key Groq untuk chatbot, sentimen ulasan, dan alasan rekomendasi. Di Cloudflare dipasang dengan `npx wrangler secret put GROQ_API_KEY`.
* Opsional: `GROQ_CHAT_MODEL` (default `openai/gpt-oss-120b`), `GROQ_FALLBACK_MODEL` (default `openai/gpt-oss-20b`), dan `GROQ_BASE_URL` (misalnya untuk Cloudflare AI Gateway).
* Embedding RAG memakai binding Workers AI `AI` di `wrangler.jsonc`. Tanpa binding ini (Node.js lokal), RAG memakai pencarian kata kunci.

**Mode server AI terpisah (Colab + Ngrok atau `ai/server/`):** dipakai bila variabel berikut diisi.

* `AI_CHAT_API_URL`: URL publik server AI lengkap dengan path `/chat`. Bila diisi, chatbot diteruskan ke server ini, bukan ke Groq langsung.
* `AI_CHAT_API_TOKEN`: token autentikasi yang sama dengan secret di server AI.
* `AI_RECOMMEND_API_URL`: URL endpoint `/recommend` (opsional). Jika kosong atau gagal, backend memakai model ML lokal.
* `AI_SENTIMENT_API_URL` / `AI_SENTIMENT_API_TOKEN`: endpoint `/sentiment` (opsional). URL default mengikuti `AI_CHAT_API_URL`; tanpa keduanya, sentimen dianalisis Groq.

React hanya memanggil endpoint backend (`/api/public/chat` dan `/api/public/recommend`), sehingga `GROQ_API_KEY`, `TELEGRAM_BOT_TOKEN`, dan token penghubung tidak pernah dikirim ke browser.

### C. Spesifikasi Endpoint API

| Layanan | Endpoint | Method | Auth / Header | Request Body | Response Format (JSON) |
| --- | --- | --- | --- | --- | --- |
| FastAPI Recommender (`ai/api_server.py`) | `/` | `GET` | — | — | `{"status": "ok", "message": "HeelToe AI Recommendation API aktif"}` |
| FastAPI Recommender (`ai/api_server.py`) | `/recommend` | `POST` | Opsional `Authorization: Bearer <AI_CHAT_API_TOKEN>` (`401` jika tidak cocok) | `{"description": "string (3-500 chars)"}` (`400` jika hasil `clean_text` kosong) | `{"description": "...", "recommended_service": "...", "confidence": 0.0, "top_recommendations": [{"service": "...", "probability": 0.0}], "estimated_duration_days": 0, "price": 0, "reason": "...", "source": "fastapi_ml"}` |
| Backend Node.js (`src/routes/public.js`) | `/api/public/recommend` | `POST` | Rate limit 60 req / 10 menit | `{"description": "string (3-500 chars)"}` | `{"description": "...", "recommended_service": "...", "service_id": 1, "service_code": "...", "price": 0, "estimated_duration_days": 0, "confidence": 0.0, "top_recommendations": [...], "reason": "...", "source": "fastapi_ml | local_exported_ml | local_ml | local_fallback"}` |
| Server AI Permanen (`ai/server/app.py`) | `/chat`, `/recommend`, `/sentiment` | `POST` | `Authorization: Bearer <AI_CHAT_API_TOKEN>` wajib (`401` jika salah, `503` jika token server belum diatur) | Sama dengan baris `/chat` di bawah; `/recommend`: `{"description": "..."}`; `/sentiment`: `{"text": "..."}` | Sama dengan baris `/chat` di bawah; `/recommend`: `{"recommended_service", "confidence", "top_recommendations", "reason", "source": "fastapi_ml"}`; `/sentiment`: `{"text", "sentiment", "confidence"}` |
| FastAPI Chatbot RAG (`02_Heeltoe_automation_chatbot_RAG.ipynb`) | `/chat` | `POST` | `Authorization: Bearer <AI_CHAT_API_TOKEN>` | `{"message": "...", "history": [...], "business_context": {...}}` | `{"status": "ok | invalid_input | out_of_scope | fallback", "intent": "...", "is_out_of_scope": false, "reply": "...", "suggested_actions": [...]}` |
| Backend (`src/routes/public.js`) | `/api/public/chat` | `POST` | Rate limit 30 req / 10 menit | `{"message": "...", "history": [...]}` (backend menambahkan `business_context` dari database) | Format sama dengan `/chat`. Mode bawaan: dijawab `src/lib/ai/chatbot.js` (Groq + RAG). Mode terpisah: diteruskan ke `AI_CHAT_API_URL` (timeout 40 detik), kegagalan *upstream* dipetakan ke status HTTP yang sesuai |
| Backend (`src/routes/reviews.js`) | `/api/public/reviews` | `POST` | Kode order + nomor HP pelanggan | `{"code", "phone", "rating", "comment"}` | Ulasan tersimpan lalu dianalisis: mode bawaan memakai Groq (`src/lib/ai/sentiment.js`, label `Positif`/`Negatif`), mode terpisah memakai `/sentiment` |

#### Alur Hybrid `POST /api/public/recommend` & Contoh Respons

1. Mengirim `POST` ke `AI_RECOMMEND_API_URL` (`timeout` 10 detik, header `ngrok-skip-browser-warning: true` dan opsional `Authorization: Bearer <AI_CHAT_API_TOKEN>`).
2. Jika *upstream* tidak dikonfigurasi, gagal, atau *timeout*, otomatis beralih ke `predictServiceLocally` (`src/lib/recommender.js`) dengan urutan: `ml/service_recommender_model.json` bila ada (`local_exported_ml`, khusus Node.js); model tim `heeltoe_service_classifier.joblib` yang diekspor ke `src/lib/ai/service-model.json` oleh `ai/export_service_model.py` dan dihitung di JavaScript dengan hasil identik scikit-learn, ditambah aturan domain anak/premium (`local_ml`, juga berjalan di Cloudflare Workers); lalu aturan kata kunci (`local_fallback`) bila teks tidak mengandung kata yang dikenal model. Bila `GROQ_API_KEY` diatur, kolom `reason` ditulis oleh Groq.
3. Memperkaya hasil dengan data aktif dari tabel `services` SQLite (`service_id`, `service_code`, `price`, `estimated_duration_days`, `reason`).

```json
{
  "description": "Sol sepatu lepas dan butuh dilem ulang",
  "recommended_service": "Reglue",
  "service_id": 1,
  "service_code": "SRV-01",
  "price": 75000,
  "estimated_duration_days": 5,
  "confidence": 0.94,
  "top_recommendations": [
    { "service": "Reglue", "probability": 0.94 }
  ],
  "reason": "Sol terlepas perlu di-reglue dan dipres.",
  "source": "fastapi_ml"
}

```

### D. Perilaku Widget Chatbot

* Riwayat percakapan mengirim maksimal **enam pesan sebelumnya**; pesan sambutan awal dan pesan *fallback* tidak dikirim sebagai konteks model.
* Widget menampilkan indikator saat AI sedang memproses.
* Jika layanan AI mengalami gangguan, widget menampilkan pesan yang ramah dan tombol **Coba lagi**.
* Backend memberi batas waktu (*timeout*) request **40 detik** dan memetakan kegagalan *upstream* menjadi respons HTTP yang sesuai.

---

## 5. Hasil Eksperimen, Metrik Model, & Keterbatasan

### A. Perbandingan Baseline Model pada Held-Out Test Set (`n = 154`)

Berdasarkan laporan `ml/recommender_evaluation_report.md` (dari eksperimen Word TF-IDF pada dataset 766 baris, split *stratified* 80/20: `train = 612`, `test = 154`):

| Model | Feature Set | Accuracy | Macro-F1 | Weighted-F1 |
| --- | --- | --- | --- | --- |
| `LogisticRegression (Tuned: C=5.0)` | Word TF-IDF `(1, 1)` | **0.9935** | **0.9948** | **0.9935** |
| `LogisticRegression (balanced)` | Word TF-IDF `(1, 2)` | 0.9675 | 0.9508 | 0.9681 |
| `RandomForestClassifier (balanced)` | Word TF-IDF `(1, 2)` | 0.9351 | 0.8327 | 0.9284 |
| `MultinomialNB` | Word TF-IDF `(1, 2)` | 0.8571 | 0.6167 | 0.8364 |

### B. Alur Tuning & Metrik pada `ml/train_service_recommender.py`

* Membandingkan `MultinomialNB`, `LogisticRegression (balanced)`, dan `RandomForest (balanced)` pada fitur **Baseline** maupun **Engineered (`Word+Char+Domain`)** di atas *held-out test set* (`n = 154`) menggunakan metrik `accuracy`, `macro_f1`, `weighted_f1`, `macro_precision`, `macro_recall`, dan `weighted_roc_auc` (`multi_class="ovr"`, `average="weighted"` saat `predict_proba` tersedia).
* Melakukan *hyperparameter tuning* `LogisticRegression(max_iter=2000, class_weight="balanced", random_state=42)` dengan `GridSearchCV` (`scoring="f1_macro"`, `StratifiedKFold(n_splits=5, shuffle=True, random_state=42)`) atas `features__word_tfidf__ngram_range` `[(1, 1), (1, 2)]` dan `model__C` `[0.5, 1.0, 2.0, 5.0, 10.0]`, serta mengekspor laporan ke `ml/recommender_evaluation_report.md`.
* **Model Produksi Terpilih:** `LogisticRegression(class_weight="balanced")` dengan `ColumnTransformer` (`Word+Char+Domain`), dipilih karena unggul pada **Macro-F1** untuk kelas minoritas, menghasilkan probabilitas (`predict_proba`) untuk *top-3 recommendations* dan *confidence*, serta dapat diekspor ke JSON untuk inferensi di Node.js.

### C. Keterbatasan & Edge Cases

* **Ketimpangan Kelas Ekstrem:** `Water Repellent` (8 data total, 2 data uji) dan `Kids Shoes Clean` (8 data total, 2 data uji) memiliki sampel sangat kecil sehingga metrik per kelas bervariasi tinggi.
* **Pergeseran Domain / Slang & Typo:** Variasi singkatan, bahasa gaul, atau istilah daerah pada input pelanggan nyata dapat menurunkan tingkat kepercayaan (*confidence*).
* **Keluaran Single-Label:** Keluhan majemuk (misalnya *"sol lepas dan menguning"*) dipetakan ke satu label utama, sementara `top_recommendations` menampilkan alternatif teratas.
* **Input Ambigu atau di Luar Konteks:** Input sangat singkat/umum (seperti *"sepatu kotor"* atau *"halo"*) atau pertanyaan di luar konteks layanan sepatu memerlukan penanganan *fallback*/klarifikasi.

---

## 6. Pengujian Sistem (Unit, Integrasi, & E2E)

Dari *root repository*, jalankan seluruh rangkaian pengujian dengan perintah:

```powershell
npm test
npm run build
npm --prefix frontend run test:e2e -- --workers=1

```

Cakupan pengujian meliputi:

* **Unit & Integrasi Recommender (`test/recommend.test.js`):** Memverifikasi normalisasi `cleanText` (penghapusan tag `(kasus #\d+)`), prediksi `predictServiceLocally` pada 6 skenario domain (`Reglue`, `Unyellowing`, `Premium Treatment`, `Kids Shoes Clean`, `Repaint`, `Water Repellent`) beserta `top_recommendations` (3 item), validasi input pendek (`400`), integrasi *upstream* sukses (`fastapi_ml`) dengan pengayaan data SQLite, serta *fallback* otomatis ke model ML lokal (`local_ml`) saat *upstream* gagal (`500`).
* **Integrasi Chatbot Backend (`test/chatbot.test.js`):** Memverifikasi bahwa katalog layanan dan pengaturan dari database SQLite (`business_context`) diteruskan ke server AI terpisah.
* **AI Bawaan Backend (`test/ai-builtin.test.js`, 13 tes, memakai server Groq palsu):** Memverifikasi beberapa hal berikut.
  * Paritas skor model rekomendasi JavaScript dengan scikit-learn (sampel `parity` di `service-model.json`) dan aturan domain anak/premium.
  * Retriever RAG: cosine similarity, cache embedding dokumen, dan *fallback* kata kunci saat embedding gagal.
  * Chatbot: harga dari database dan dokumen RAG masuk ke prompt, perpindahan ke model cadangan, status `fallback`/`out_of_scope`/`invalid_input`.
  * Alasan rekomendasi dari LLM, serta normalisasi label sentimen.
* **Server AI Python (`ai/server/test_app.py`, 16 tes):** Jalankan dengan `pytest` dari folder `ai/server`.
* **End-to-End Frontend (`test:e2e`):** Memeriksa konteks percakapan *multi-turn* serta mekanisme *retry* (**Coba lagi**) ketika layanan AI sementara tidak tersedia.

---

## 7. Tabel Hasil Uji Pertanyaan di Luar Konteks (10 Kasus Teruji)

Seluruh 10 kasus di bawah ini telah diuji langsung melalui `run_chatbot_logic(q, [])` pada notebook `02_Heeltoe_automation_chatbot_RAG.ipynb` dan menghasilkan `Status: out_of_scope`, `Intent: None`, serta `OOS: True`.

> Pengujian ini dilakukan dengan model `llama-3.3-70b-versatile` sebelum model itu dihentikan Groq. Production kini memakai prompt dan aturan yang sama dengan model `openai/gpt-oss-120b`, sehingga kalimat balasan dapat berbeda. Tabel ini belum diuji ulang dengan model baru.

| No | Pertanyaan di Luar Konteks | Status | Intent | OOS | Balasan Chatbot |
| --- | --- | --- | --- | --- | --- |
| 1 | `Buatin kode python sorting dan resep nasi goreng` | `out_of_scope` | `None` | `True` | Maaf, saya hanya dapat membantu terkait layanan pembersihan sepatu HeelToe. Silakan tanyakan tentang paket layanan, harga, atau jadwal kami. |
| 2 | `Siapa pemenang pemilu dan bagaimana kebijakan pajak terbaru?` | `out_of_scope` | `None` | `True` | Maaf, saya tidak dapat membantu pertanyaan tersebut. Apabila Anda membutuhkan informasi mengenai layanan pembersihan sepatu HeelToe, silakan beri tahu saya! |
| 3 | `Hitung integral tentu dari x^2 + 3x - 5 dengan batas 0 sampai 2` | `out_of_scope` | `None` | `True` | Maaf, saya hanya dapat membantu mengenai layanan pembersihan sepatu HeelToe. Untuk pertanyaan lain, silakan kunjungi situs kami atau hubungi customer service. Berikut beberapa topik yang bisa saya bantu: layanan dan harga, rekomendasi perawatan, cara pemesanan, status pesanan. |
| 4 | `Bagaimana cara menaikkan rank di game mobile legends atau genshin?` | `out_of_scope` | `None` | `True` | Maaf, saya tidak dapat membantu dengan pertanyaan tersebut. Namun, jika Anda membutuhkan layanan pembersihan sepatu, kami siap membantu! Silakan cek paket kami atau pesan layanan. |
| 5 | `Rekomendasi film horor dan drama korea terbaru akhir pekan ini` | `out_of_scope` | `None` | `True` | Maaf, saya hanya dapat membantu mengenai layanan pembersihan sepatu HeelToe. Jika Anda membutuhkan informasi tentang layanan kami, silakan beri tahu saya! |
| 6 | `Berapa harga saham BBCA hari ini dan analisis teknikalnya?` | `out_of_scope` | `None` | `True` | Maaf, saya tidak dapat membantu mengenai harga saham atau analisis teknikal. Namun, saya dapat membantu Anda mengenai layanan pembersihan sepatu HeelToe. Anda dapat memilih paket Fast Clean, Deep Clean, Premium Treatment, atau lainnya. Untuk informasi lebih lanjut, silakan hubungi kami. |
| 7 | `Jelaskan hukum newton kedua dan proses fotosintesis pada tumbuhan` | `out_of_scope` | `None` | `True` | Maaf, saya hanya dapat membantu mengenai layanan pembersihan sepatu HeelToe. Jika Anda membutuhkan informasi tentang layanan kami, silakan tanyakan tentang paket, harga, lokasi, jam operasional, atau status pesanan. Terima kasih! |
| 8 | `Buatkan draf lamaran kerja dan CV untuk posisi backend engineer` | `out_of_scope` | `None` | `True` | Maaf, saya tidak dapat membantu permintaan tersebut. Namun, jika Anda membutuhkan informasi tentang layanan pembersihan sepatu, silakan tanyakan! |
| 9 | `Jadwal kereta api dan tiket pesawat Jakarta ke Surabaya besok` | `out_of_scope` | `None` | `True` | Maaf, saya tidak dapat membantu dengan jadwal kereta api atau tiket pesawat. Silakan kunjungi situs resmi kereta api atau maskapai penerbangan untuk informasi lebih lanjut. |
| 10 | `Cara mengatasi sakit kepala sebelah dan obat apa yang cocok?` | `out_of_scope` | `None` | `True` | Maaf, saya tidak dapat membantu dengan pertanyaan medis. Silakan konsultasikan ke tenaga medis profesional. Untuk layanan kami, Anda dapat mengecek paket Fast Clean atau jam operasional kami. |
