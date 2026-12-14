# HeelToe Shoe Cleaning

Full-stack web application untuk mendukung operasional UMKM **HeelToe Shoe Cleaning**. Repository ini menyatukan pengembangan aplikasi pengelolaan usaha cuci sepatu dengan konsep bisnis UMKM ASAH HeelToe.

> Catatan transisi: aplikasi operasional yang dimigrasikan sebelumnya masih memiliki sejumlah label dan nama database lama `Sepatu Kinclong`. Nama database lokal sengaja dipertahankan agar data yang sudah ada tetap kompatibel. Penyelarasan identitas visual dan konten merek dapat dilakukan bertahap tanpa mengganggu data maupun alur transaksi.

## Fitur aplikasi

- **Website publik:** landing page, profil usaha, informasi layanan, booking jemput, dan formulir kontak dengan navigasi responsif untuk perangkat seluler.
- **Autentikasi dan hak akses:** Admin/Pemilik, Front Office, Back Office, dan Kurir.
- **Kasir dan order:** pelanggan, pembuatan order, pembayaran DP, tunai, kembalian, QRIS, dan nota.
- **Produksi dan QC:** penerimaan order, proses pencucian, pemeriksaan kualitas, dan cuci ulang.
- **Progress tracking dan pembagian tugas:** kode unik per barang beserta label cetak ber-QR, beberapa tugas layanan dalam satu barang yang ditugaskan kepada staf berbeda, status pengerjaan per tugas, antrian berdasarkan target penyelesaian, serta pemeriksaan QC per layanan dengan form catatan.
- **Monitoring operasional:** ringkasan tugas aktif, antrean tanpa penanggung jawab, tugas terlambat dan jatuh tempo, distribusi beban kerja per staf, serta prioritas antrean untuk Admin dan Back Office. Data diperbarui otomatis setiap 15 detik.
- **Inventori LIFO:** barang, batch stok, pembelian, pemakaian bahan otomatis berdasarkan resep/BOM, dan stok opname.
- **Layanan dan resep:** pengelolaan layanan, harga, durasi, bahan, HPP, dan margin.
- **Delivery dan dispatch:** penjadwalan, penugasan kurir, penjemputan, pengantaran, dan COD.
- **Dispute/komplain:** percakapan pelanggan dan staf, tindak lanjut, cuci ulang, refund, atau kompensasi.
- **Laporan usaha:** penjualan, pembayaran, refund, HPP, laba kotor, laporan harian, dan ekspor CSV.
- **Pesan website:** daftar pesan masuk, balasan melalui WhatsApp, dan penandaan pesan selesai.
- **Administrasi:** manajemen pengguna dan pengaturan profil usaha, QRIS, operasional, serta webhook.

## Arsitektur

```text
Browser
  |
  v
React 19 + React Router (Vite build)
  |  frontend/dist
  v
Node.js HTTP server (port 3000)
  |-- Static React files + SPA history fallback
  |-- REST API (/api/*)
  v
SQLite (node:sqlite)
```

- Frontend: React, React Router, Vite, dan CSS.
- Backend: Node.js HTTP server dan API routes tanpa framework server tambahan.
- Database: SQLite melalui modul bawaan `node:sqlite`.
- Frontend production disajikan oleh `server.js` dari `frontend/dist`.
- Folder `public/` root berisi implementasi HTML/CSS/JavaScript lama yang dipertahankan untuk referensi transisi. Folder tersebut tidak dihapus dan bukan lagi entry point frontend production React.

## Integrasi AI Chatbot (Groq)

Widget chat React mengirim pesan ke endpoint Node.js `POST /api/public/chat`. Node.js meneruskan request ke layanan FastAPI dari notebook `ai/02_Heeltoe_automation_chatbot.ipynb`, lalu FastAPI memanggil Groq. Browser tidak menerima Groq API key maupun token penghubung AI.

```text
React ChatWidget
    | POST /api/public/chat (same origin)
    v
Node.js public route
    | POST /chat + Authorization: Bearer <AI_CHAT_API_TOKEN>
    v
FastAPI (Colab + Ngrok atau host Python sendiri)
    | Groq SDK
    v
Groq model API
```

### Menyiapkan layanan AI di Google Colab

1. Buka `ai/02_Heeltoe_automation_chatbot.ipynb` di Google Colab. Notebook `02_Heeltoe_API_Server.ipynb` hanya menyediakan rekomendasi layanan (`/recommend`); gunakan notebook automation chatbot untuk endpoint `/chat`.
2. Jika juga ingin mengaktifkan endpoint rekomendasi `/recommend`, upload `heeltoe_service_classifier.joblib` ke root runtime Colab. File classifier tidak wajib untuk endpoint percakapan `/chat`.
3. Buat tiga Colab Secrets dengan nama `GROQ_API_KEY`, `NGROK_AUTH_TOKEN`, dan `AI_CHAT_API_TOKEN`. Gunakan token penghubung acak yang panjang untuk `AI_CHAT_API_TOKEN`; nilai yang sama harus dipasang pada backend Node.js. Jangan menulis token atau Groq API key ke file kode atau commit Git.
4. Jalankan semua cell dari atas ke bawah. Cell terakhir baru akan menjalankan Uvicorn dan membuka tunnel Ngrok setelah route `/chat` terdaftar. Salin nilai `Chat API URL` yang dicetak, termasuk akhiran `/chat`.

### Menjalankan aplikasi lokal di Windows PowerShell

Di terminal backend, atur URL yang baru diperoleh dari Colab dan masukkan token penghubung yang sama secara tersembunyi:

```powershell
$env:AI_CHAT_API_URL = 'https://URL-NGROK-KAMU.ngrok-free.app/chat'
$secureToken = Read-Host 'Masukkan AI_CHAT_API_TOKEN' -AsSecureString
$env:AI_CHAT_API_TOKEN = [System.Net.NetworkCredential]::new('', $secureToken).Password
npm run dev
```

Di terminal kedua, jalankan frontend Vite seperti biasa:

```powershell
npm run frontend:dev
```

Buka `http://127.0.0.1:5173`. Untuk mode production lokal, jalankan `npm run build`, lalu `npm start` pada terminal yang memiliki kedua environment variable tersebut. URL Ngrok dapat berubah saat runtime Colab dimulai ulang; perbarui `AI_CHAT_API_URL` dan mulai ulang backend Node.js setelah URL berubah.

### Kontrak API dan keamanan

- Request Node.js ke FastAPI berbentuk `{ "message": "...", "history": [{ "role": "user|assistant", "content": "..." }] }`. Maksimal pesan 500 karakter dan enam riwayat terakhir diteruskan.
- FastAPI mengembalikan `status`, `intent`, `is_out_of_scope`, `reply`, dan `suggested_actions`; React menampilkan jawaban dan saran lanjutan dari model.
- Endpoint proxy Node.js membatasi 30 request per IP per 10 menit dan timeout layanan upstream 25 detik.
- `AI_CHAT_API_TOKEN` melindungi endpoint `/chat` dan `/recommend` yang terekspos melalui Ngrok. `GROQ_API_KEY` hanya digunakan oleh FastAPI. Jangan menambahkan kedua token itu ke kode frontend, file yang dilacak Git, atau tangkapan layar.
- Jika notebook Colab berhenti, Ngrok tidak aktif, URL/token salah, atau Groq sedang gagal, UI menampilkan pesan gangguan/fallback, bukan balasan rule-based palsu.

## Dashboard analitik

Aplikasi menyediakan halaman **Analitik bisnis** (`/app/analitik`) yang terintegrasi dalam satu login dan satu server dengan tabel fakta `analytics_fact` (`source`: `live`, `upload`, `dummy`). Halaman ini memiliki dua mode tampilan:

- **Mode Cerita (default):** Dirancang agar pemilik UMKM dan staf kasir memahami kondisi bisnis dalam 5 detik per bagian (ringkasan 1 kalimat + maksimal 4 kartu utama, bab layanan terlaris, hari ramai, ketepatan janji, kartu tindakan hari ini, serta bab pelanggan & pemasukan khusus `backoffice`/`admin`).
- **Mode Detail lengkap:** Menampilkan seluruh grafik rincian (tren, bauran layanan, antrian status, pembagian kerja tim, lama pengerjaan per layanan, dan jam sibuk lengkap) untuk analisis mendalam.

### Arti label status ambang (`ANALYTICS_THRESHOLDS`)
- **Bagus (`✓`):** Selesai sesuai janji ≥ 90%, tidak ada order lewat janji, cuci ulang ≤ 5%, rak terisi < 75%, rating ≥ 4,3.
- **Perlu diperhatikan (`!`):** Selesai sesuai janji 80–89,9%, 1–5 order lewat janji, cuci ulang 5,1–10%, rak terisi 75–89,9%, rating 3,8–4,29.
- **Bermasalah (`✕`):** Selesai sesuai janji < 80%, > 5 order lewat janji, cuci ulang > 10%, rak terisi ≥ 90%, rating < 3,8.

### Memuat data demo

```powershell
npm run demo:seed
node --disable-warning=ExperimentalWarning scripts/check-analytics-demo.js
```

> **Catatan:** Data demo (`source='dummy'`) adalah data asumsi tim (bukan data asli UMKM). Saat sumber `dummy` aktif, dashboard menampilkan banner peringatan *"Data demo — bukan data asli UMKM"*. Indikator nilai layanan pada dashboard adalah indikator operasional (`qty × unit_price` tanpa ongkir/diskon), **bukan** modul akuntansi.

### Unggah CSV & sinkronisasi live

- Pengguna `backoffice` dan `admin` dapat membuka tab **Perbarui data** di `/app/analitik` untuk mengunduh template CSV (`/api/analytics/template.csv`), memvalidasi dan mengimpor CSV (dikirim bertahap maksimal 500 baris per permintaan; batas 3.000 baris per unggahan), atau menekan **Sinkronkan data aplikasi (live)** (`POST /api/analytics/rebuild-live`).
- Impor ulang baris dengan `(order_code, line_no)` yang sama pada sumber `upload` otomatis melakukan upsert tanpa menggandakan data.

### Hak akses analitik

| Fitur / Blok Data | Front Office | Back Office | Admin |
|---|---|---|---|
| KPI operasional, tren jumlah order, bauran layanan, antrian, beban staf, turnaround, heatmap, okupansi rak | Ya | Ya | Ya |
| Nilai layanan (Rp), rata-rata nilai order, repeat %, rating, sentimen, dispute | Tidak | Ya | Ya |
| Ganti sumber data, unggah CSV, sinkronkan data live | Tidak (403) | Ya | Ya |
| Muat / hapus sumber data (`seed-demo`, `DELETE /api/analytics/source/:source`) | Tidak (403) | Tidak (403) | Ya |

## Progress tracking dan pembagian tugas

Unit kerja di toko adalah **barang fisik**, bukan baris nota: satu sepatu dapat membutuhkan cuci dan reparasi yang dikerjakan staf berbeda. Karena itu `order_items` (sumber harga) diturunkan menjadi tabel pelacakan tersendiri.

```text
orders
└── order_items            baris nota: layanan, qty, harga
    ↓ diturunkan otomatis
    order_units            barang fisik (kode BRG-00001, label, nomor rak)
    └── order_tasks        1 barang × 1 layanan = 1 tugas (penanggung jawab + status)
        └── task_reviews   catatan pemeriksaan QC per tugas
```

Baris nota dengan nama barang yang sama digabung menjadi satu unit. Jumlah unit per barang mengikuti qty terbanyak pada satu layanan. Tugas dibentuk ulang setiap kali item order diubah, namun penugasan staf, status pengerjaan, kode barang, dan nomor rak yang sudah ada tetap dipertahankan.

### Kode barang dan label cetak

Sepatu antar pelanggan sering mirip dan mudah tertukar, sehingga tiap barang menerima **kode unik global** berformat `BRG-00001`. Kode dicetak sebagai label untuk ditempel atau digantung pada sepatu, memuat nama usaha, kode, nama barang, nama pelanggan, nomor order, dan QR code. QR tersebut membuka halaman order dengan barang yang bersangkutan disorot, dan dapat dipindai memakai kamera ponsel biasa tanpa alat pemindai khusus.

Kode diisi ulang otomatis setiap aplikasi dijalankan bila ada barang yang kodenya masih kosong.

### Lokasi penyimpanan dan pencarian barang

Setelah lolos QC, sepatu disimpan di rak dan nomornya dicatat per barang — bukan per order, karena satu order bisa menitipkan beberapa sepatu yang disimpan terpisah. Nomor rak dapat diisi dari panel **Barang & tugas pengerjaan** di detail order, maupun langsung dari hasil pencarian.

Halaman **Cari barang** (`/app/barang`) menemukan barang lewat kode barang, kode order, nama pelanggan, nama sepatu, atau nomor rak. Kecocokan kode barang yang persis selalu berada di urutan pertama, sehingga hasil pindai QR label langsung menunjuk barang yang benar meski ada nama sepatu lain yang memuat teks kode tersebut.

Hasil pencarian menampilkan progres pengerjaan dan penanda **Siap diserahkan**, yang hanya muncul bila seluruh layanan pada barang itu sudah lolos QC. Setiap perubahan nomor rak tercatat di riwayat order atas nama staf yang mengubahnya.

### Alur status tugas

```text
Menunggu ──► Sedang dikerjakan ──► Menunggu QC ──► Lolos QC
                     ▲                   │
                     └─── QC minta diulang
```

Pengerja menandai pekerjaannya selesai (`WAITING_QC`), lalu QC memeriksa **tiap layanan secara terpisah** dan mengisi form catatan. Bila pekerjaan harus diulang, catatan wajib diisi dan tugas kembali ke `IN_PROGRESS` tanpa mengubah penanggung jawabnya. Setiap pemeriksaan tersimpan di `task_reviews` lengkap dengan hasil, catatan, nama pemeriksa, dan waktunya, sehingga riwayat pengulangan tetap terbaca.

### Hubungan dengan status order

Ketika seluruh tugas lolos QC, API mengembalikan `progress.suggested_status` sebagai **saran**; status order tetap dinaikkan oleh staf melalui endpoint status order yang sudah ada. Sebaliknya, saat staf menaikkan status order, tugas yang tertinggal ikut dirapikan: order masuk `QC` membuat pekerjaan yang belum ditandai menjadi `WAITING_QC`, order `READY` menutup sisa pemeriksaan, dan pembatalan order membatalkan tugasnya. Setiap perubahan tersebut dicatat di `order_logs`.

### Endpoint

| Method | Endpoint | Fungsi |
|---|---|---|
| `GET` | `/api/orders/:id/tasks` | Tugas, unit, dan ringkasan progres satu order |
| `GET` | `/api/tasks/queue` | Antrian tugas tanpa penanggung jawab |
| `GET` | `/api/tasks/qc-queue` | Antrian pekerjaan yang menunggu diperiksa |
| `GET` | `/api/tasks/overview` | Ringkasan antrean dan distribusi beban kerja untuk Admin dan Back Office |
| `GET` | `/api/my/tasks` | Tugas milik staf yang sedang login |
| `GET` | `/api/tasks/:id/reviews` | Riwayat pemeriksaan QC satu tugas |
| `POST` | `/api/tasks/:id/assign` | Menugaskan, mengambil, atau melepas tugas |
| `POST` | `/api/tasks/:id/status` | Memperbarui status pengerjaan tugas |
| `POST` | `/api/tasks/:id/review` | Menyimpan hasil QC (`PASS` / `FAIL`) beserta catatan |
| `GET` | `/api/units/search?q=` | Mencari barang via kode barang, kode order, pelanggan, nama sepatu, atau rak |
| `POST` | `/api/units/:id/rack` | Menyimpan atau mengosongkan nomor rak barang |

`GET /api/orders/:id` juga mengembalikan `tasks`, `units` (beserta QR label), dan `progress`.

### Hak akses

Admin selalu diizinkan. Kurir tidak memiliki akses ke tugas produksi dan tidak dapat ditugaskan.

| Tindakan | Admin | Back office | Front office |
|---|---|---|---|
| Menugaskan staf lain | Ya | Tidak | Tidak |
| Mengambil tugas tanpa penanggung jawab | Ya | Ya, untuk dirinya sendiri | Ya, untuk dirinya sendiri |
| Melepas tugas | Ya | Hanya tugas miliknya | Hanya tugas miliknya |
| Mengubah status tugas | Ya | Hanya tugas miliknya | Hanya tugas miliknya |
| Memeriksa QC | Ya | Ya | Tidak |
| Mencatat nomor rak | Ya | Ya | Ya |
| Mencari barang | Ya | Ya | Ya |
| Melihat monitoring operasional | Ya | Ya | Tidak |

Tugas tanpa penanggung jawab otomatis menjadi milik staf yang memulainya, sehingga tidak ada pekerjaan berjalan tanpa penanggung jawab. QC boleh memeriksa pekerjaannya sendiri; pembatasan tersebut dilonggarkan karena jumlah staf toko terbatas.

## Persyaratan

- Node.js **22.13 atau lebih baru** (pengembangan proyek ini diuji dengan Node.js 24).
- npm yang disertakan dengan Node.js.

## Instalasi dan menjalankan production build lokal

Dari root repository:

```powershell
# Instal dependency frontend berdasarkan lock file
npm run frontend:install

# Build React ke frontend/dist
npm run build

# Jalankan backend sekaligus frontend production
npm start
```

Buka `http://localhost:3000`.

`npm start` menyajikan halaman React dan REST API dari origin yang sama. Jalankan `npm run build` lagi setiap kali ada perubahan frontend sebelum menguji production build.

## Mode development

Jalankan backend dan frontend pada dua terminal terpisah.

Terminal 1 â€” root proyek:

```powershell
npm run dev
```

Terminal 2 â€” root proyek:

```powershell
npm run frontend:dev
```

Buka `http://127.0.0.1:5173`. Vite meneruskan request `/api` ke backend di `http://127.0.0.1:3000`.

## Pengujian dan pemeriksaan kualitas

Dari root repository:

```powershell
# Backend/API tests
npm test

# Seluruh Playwright end-to-end tests frontend
npm run test:e2e

# Production build React
npm run build

# Lint frontend
npm run lint:frontend
```

Jalankan kembali seluruh tes setelah setiap perubahan. Jumlah tes dapat bertambah seiring penambahan skenario; gunakan hasil pengujian lokal dan CI terbaru sebagai acuan validasi.

Tes end-to-end memerlukan browser Chromium Playwright. Sekali pasang per mesin:

```powershell
npx --prefix frontend playwright install chromium
```

Port `3000` dan `5173` harus bebas sebelum menjalankan `npm run test:e2e`, karena Playwright menjalankan backend dan Vite sendiri.

Playwright E2E memerlukan unduhan browser terlebih dahulu:

```powershell
npx --prefix frontend playwright install
```

## Database dan data lokal

Database default tetap menggunakan `data/sepatu-kinclong.db` agar instalasi/data lama tidak terputus. Folder `data/` dan file database SQLite dikecualikan dari Git.

- Jangan mengunggah database operasional atau backup database ke repository.
- Lakukan backup database secara terpisah dan simpan di lokasi aman.
- `npm run reset-db` adalah operasi destruktif yang menghapus dan membuat ulang database. **Jangan jalankan pada database operasional.**
- Untuk pengujian, test suite menggunakan database sementara.

## Konfigurasi lingkungan

Server mendukung variabel lingkungan berikut:

| Variabel | Fungsi |
|---|---|
| `PORT` | Port server (default `3000`) |
| `HOST` | Host bind server (default `0.0.0.0`) |
| `DB_PATH` | Lokasi database SQLite; default `data/sepatu-kinclong.db` |
| `APP_TZ` | Zona waktu aplikasi (default mengikuti konfigurasi backend) |
| `COOKIE_SECURE` | Gunakan cookie secure pada deployment HTTPS (`1`) |
| `TRUST_PROXY` | Percayai forwarded IP dari reverse proxy tepercaya (`1`) |
| `SEED_DEMO` | Isi order demo saat database baru dibuat; gunakan `0` untuk menonaktifkan order demo |

Jangan commit file `.env`, token, password, QRIS produksi, webhook secret, private key, atau kredensial lain. Masukkan nilai environment melalui konfigurasi lokal/hosting yang aman.

## Deployment

Untuk production, build frontend terlebih dahulu lalu jalankan server Node.js di belakang reverse proxy HTTPS (misalnya Nginx atau Caddy). Atur `COOKIE_SECURE=1` dan `TRUST_PROXY=1` hanya bila server benar-benar berjalan di belakang proxy tepercaya yang mengatur header forwarding dengan benar. Pastikan database persisten dan memiliki backup berkala.

QRIS statis dan webhook harus dikonfigurasi menggunakan kredensial merchant yang sah. Jangan memakai QRIS demo untuk menerima pembayaran sungguhan.

## Struktur repository

```text
heeltoe-shoe-cleaning/
â”œâ”€â”€ frontend/               # React application, Vite config, E2E tests
â”‚   â”œâ”€â”€ public/             # Frontend static assets (favicon, icons)
â”‚   â”œâ”€â”€ src/                # React pages, layouts, components, styles
â”‚   â””â”€â”€ e2e/                # Playwright end-to-end tests
â”œâ”€â”€ src/                    # Backend database, services, routes, libraries
â”œâ”€â”€ public/                 # Legacy frontend files retained for reference
â”œâ”€â”€ scripts/                # Operational and development scripts
â”œâ”€â”€ test/                   # Backend/API tests
â”œâ”€â”€ data/                   # Local SQLite data (ignored by Git)
â”œâ”€â”€ server.js               # Node.js HTTP server, API, React static hosting
â”œâ”€â”€ package.json            # Root scripts
â”œâ”€â”€ README.md
â””â”€â”€ .gitignore
```

### Catatan integrasi AI Chatbot

Chatbot website menggunakan React → endpoint proxy Node.js `/api/public/chat` → FastAPI di Google Colab/Ngrok → Groq. API key Groq dan token penghubung hanya berada pada server, tidak dikirim ke browser. Node.js menyertakan katalog layanan aktif serta pengaturan usaha dari SQLite pada setiap request agar jawaban harga, durasi, alamat, jam operasional, dan ongkir mengikuti data aplikasi. Lihat [`ai/README.md`](ai/README.md) untuk konfigurasi dan pengujian.
