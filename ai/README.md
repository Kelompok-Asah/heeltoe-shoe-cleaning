# HeelToe AI Chatbot

## Notebook yang digunakan

Gunakan `02_Heeltoe_automation_chatbot.ipynb` untuk integrasi chatbot web karena notebook ini menyediakan endpoint `POST /chat`. Notebook `02_Heeltoe_API_Server.ipynb` berisi endpoint rekomendasi layanan `POST /recommend`, bukan endpoint percakapan chatbot.

## Secrets Google Colab

Tambahkan tiga nilai pada Colab Secrets (ikon kunci):

- `GROQ_API_KEY`: API key dari Groq.
- `NGROK_AUTH_TOKEN`: token autentikasi Ngrok.
- `AI_CHAT_API_TOKEN`: token acak rahasia yang sama dengan nilai `AI_CHAT_API_TOKEN` di backend Node.js.

Jika ingin memakai endpoint rekomendasi `/recommend`, upload `heeltoe_service_classifier.joblib` ke root runtime Colab. File tersebut tidak wajib untuk chatbot `/chat`. Jalankan notebook dari atas ke bawah. Server dan tunnel baru dijalankan pada cell terakhir supaya endpoint `/chat` sudah terdaftar ketika Uvicorn mulai menerima request.

## Backend Node.js

Set dua environment variable pada proses Node.js:

- `AI_CHAT_API_URL`: URL publik Ngrok lengkap dengan path `/chat`.
- `AI_CHAT_API_TOKEN`: token yang sama dengan secret Colab.

React hanya memanggil `/api/public/chat` pada Node.js. Groq API key dan token penghubung tidak dikirim ke browser.


## Data usaha dan katalog harga dinamis

Setiap request dari `/api/public/chat` Node.js menyertakan `business_context` yang dibaca langsung dari SQLite:

- nama usaha, alamat, nomor telepon, jam operasional, dan ongkir default dari tabel `settings`;
- daftar layanan aktif beserta deskripsi, harga, dan estimasi durasi dari tabel `services`.

Notebook memakai konteks tersebut sebagai sumber utama saat menjawab. Katalog statis di notebook hanya menjadi fallback ketika endpoint dipanggil tanpa `business_context` (misalnya pengujian lokal notebook). Dengan demikian, perubahan layanan/harga melalui dashboard akan ikut terbaca pada percakapan berikutnya tanpa mengedit notebook.

Chatbot tidak memiliki akses langsung untuk membaca transaksi pelanggan. Untuk pertanyaan status order tertentu, chatbot harus mengarahkan pelanggan ke fitur lacak pesanan atau admin, bukan mengaku sudah memeriksa transaksi.

## Perilaku widget

- Riwayat percakapan mengirim maksimal enam pesan sebelumnya; pesan sambutan awal dan pesan fallback tidak dikirim sebagai konteks model.
- Widget menampilkan indikator saat AI sedang memproses.
- Jika layanan AI mengalami gangguan, widget menampilkan pesan yang ramah dan tombol **Coba lagi**.
- Backend memberi batas waktu request 40 detik dan memetakan kegagalan upstream menjadi respons HTTP yang sesuai.

## Pengujian

Dari root repository:

```powershell
npm test
npm run build
npm --prefix frontend run test:e2e -- --workers=1
```

Tes chatbot backend memverifikasi bahwa katalog dan pengaturan dari database diteruskan ke AI. Tes E2E memeriksa konteks multi-turn dan mekanisme retry ketika AI sementara tidak tersedia.
