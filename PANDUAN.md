# Panduan Penggunaan Aplikasi HeelToe Shoe Cleaning

Panduan untuk staf toko. Disusun mengikuti alur kerja harian, dari pelanggan datang sampai sepatu diserahkan kembali.

## Masuk ke aplikasi

Buka alamat aplikasi di browser, lalu masuk dengan akun yang diberikan admin.

| Peran | Yang bisa dikerjakan |
|---|---|
| **Front Office** | Menerima pelanggan, membuat order, menerima pembayaran, mengerjakan tugas, mencatat rak, mencari barang |
| **Back Office** | Mengerjakan tugas, memeriksa QC, mencatat rak, mencari barang, mengelola layanan, stok, dan laporan |
| **Admin / Pemilik** | Semua di atas, ditambah membagi tugas ke staf, mengelola pengguna, dan mengubah pengaturan usaha |
| **Kurir** | Menjemput dan mengantar pesanan |

Bila lupa kata sandi, hubungi admin. Jangan memakai akun milik orang lain — setiap perubahan tercatat atas nama akun yang dipakai.

## 1. Pelanggan datang: membuat order

1. Buka menu **Order baru**.
2. Isi nomor HP pelanggan. Bila pelanggan pernah datang, datanya terisi sendiri.
3. Untuk setiap layanan, isi barisnya:
   - **Layanan** — misalnya Deep Clean atau Reglue
   - **Sepatu** — tulis merek dan warnanya, misalnya `Adidas Samba cokelat`
   - **Jumlah pasang** dan **Kondisi awal** bila ada noda atau kerusakan
4. Satu sepatu yang butuh dua layanan ditulis sebagai **dua baris dengan nama sepatu yang sama persis**. Contoh: baris pertama Deep Clean "Adidas Samba cokelat", baris kedua Reglue "Adidas Samba cokelat". Sistem akan mengenalinya sebagai satu barang dengan dua pekerjaan.
5. Tekan **Simpan order**.

> **Penting:** penulisan nama sepatu harus sama persis antarbaris. "Adidas Samba" dan "adidas samba" dianggap sama, tetapi "Adidas Samba cokelat" dan "Samba cokelat" dianggap dua barang berbeda.

## 2. Menandai sepatu secara fisik

Setiap barang mendapat kode sendiri berformat **BRG-00001**. Kode inilah yang membedakan sepatu milik pelanggan berbeda, meski mereknya sama.

1. Buka detail order, lihat bagian **Barang & tugas pengerjaan**.
2. Tekan **Cetak label** pada barang yang bersangkutan.
3. Tempelkan label pada sepatu, atau pasang sebagai gantungan.

Label memuat kode barang, nama sepatu, nama pelanggan, nomor order, dan QR code. QR dapat dipindai dengan kamera HP biasa untuk langsung membuka data barang tersebut.

Cetak label sebelum sepatu masuk ke area pencucian, supaya tidak tertukar sejak awal.

## 3. Membagi dan mengerjakan tugas

Setiap layanan pada satu barang menjadi **satu tugas tersendiri** yang bisa dikerjakan orang berbeda.

### Admin membagi tugas

Pada detail order, bagian **Barang & tugas pengerjaan**, pilih nama staf pada kolom Penanggung jawab untuk setiap layanan.

### Staf mengambil dan mengerjakan tugas

1. Buka menu **Tugas pengerjaan**.
2. Pada **Antrian kerja**, tekan **Ambil tugas** untuk pekerjaan yang belum ada penanggung jawabnya. Pekerjaan dengan target penyelesaian terdekat berada di urutan atas; yang berlatar kuning jatuh tempo hari ini, yang merah sudah terlewat.
3. Pada **Tugas saya**, tekan **Mulai kerjakan** saat mulai mengerjakan.
4. Setelah selesai, tekan **Selesai, kirim ke QC**.

Menekan "Selesai, kirim ke QC" **belum berarti pekerjaan beres** — pekerjaan itu baru masuk antrian pemeriksaan.

Satu staf hanya dapat mengubah tugas miliknya sendiri. Bila tugas sudah dipegang orang lain, tombolnya tidak muncul.

## 4. Pemeriksaan QC

Dilakukan oleh **Back Office atau Admin**, per layanan, bukan per sepatu.

1. Buka menu **Tugas pengerjaan**, lihat bagian **Antrian QC**. Bisa juga dari detail order.
2. Tekan **Periksa QC** pada pekerjaan yang akan diperiksa.
3. Pada form yang muncul, pilih:
   - **Lolos** — pekerjaan diterima. Catatan boleh diisi, boleh tidak.
   - **Harus diulang** — pekerjaan dikembalikan ke pengerjanya. **Catatan wajib diisi**, tulis bagian mana yang harus diperbaiki.
4. Tekan **Simpan hasil QC**.

Pekerjaan yang ditolak kembali berstatus "Sedang dikerjakan" dengan penanggung jawab yang sama, dan catatan Anda muncul di layar staf tersebut. Seluruh riwayat pemeriksaan tersimpan dan dapat dibuka lewat tombol **Riwayat QC**, termasuk pemeriksaan yang gagal.

Hanya pekerjaan yang sudah lolos QC yang dihitung selesai.

## 5. Menyimpan sepatu di rak

Setelah lolos QC, simpan sepatu di rak dan catat nomornya.

- **Dari detail order:** isi kotak **Rak** pada barang tersebut, lalu tekan Enter.
- **Dari menu Cari barang:** cari barangnya, lalu isi kolom Nomor rak pada hasil pencarian.

Pakai penomoran yang konsisten, misalnya `R-02-15` untuk rak 2 baris 15. Panjangnya maksimal 30 karakter.

Nomor rak dicatat **per barang**, bukan per order. Jadi dua sepatu dalam satu order boleh disimpan di rak berbeda. Nomor rak dapat diubah atau dikosongkan sewaktu-waktu, dan setiap perubahan tercatat pada riwayat order atas nama staf yang mengubahnya.

## 6. Pelanggan mengambil sepatu

1. Buka menu **Cari barang**.
2. Masukkan kode yang tertempel pada sepatu, atau pindai QR pada labelnya. Bila labelnya hilang, cari dengan **kode order**, **nama pelanggan**, **nama sepatu**, atau **nomor rak**.
3. Hasil pencarian menampilkan nomor rak, progres pengerjaan, dan penanda **Siap diserahkan** bila semua layanan sudah lolos QC.
4. Ambil sepatu dari rak yang tertera.
5. Pastikan pembayaran lunas, lalu ubah status order menjadi **Sudah diambil** dari halaman detail order.

Bila penanda "Siap diserahkan" belum muncul, berarti masih ada pekerjaan yang belum lolos QC. Periksa detail ordernya sebelum menyerahkan sepatu kepada pelanggan.

## 7. Memantau pekerjaan

| Yang ingin dilihat | Buka menu |
|---|---|
| Pekerjaan saya hari ini | **Tugas pengerjaan** → Tugas saya |
| Pekerjaan yang belum ada penanggung jawabnya | **Tugas pengerjaan** → Antrian kerja |
| Pekerjaan yang menunggu diperiksa | **Tugas pengerjaan** → Antrian QC |
| Progres semua order yang sedang dikerjakan | **Produksi** — kolom Progres tugas |
| Rincian satu order | **Semua order** → pilih ordernya |

Pada halaman Produksi, kolom Progres tugas menunjukkan berapa pekerjaan yang sudah lolos QC dari keseluruhan, misalnya `1/2 lolos QC`.

### Monitoring operasional (Admin dan Back Office)

Admin dan Back Office dapat melihat ringkasan operasional pada bagian **Monitoring operasional** di halaman **Tugas pengerjaan**. Panel ini membantu memantau antrean dan pembagian pekerjaan tanpa harus membuka setiap order satu per satu.

Panel menampilkan enam ringkasan:

| Ringkasan | Artinya |
|---|---|
| **Tugas aktif** | Jumlah tugas berstatus Menunggu, Sedang dikerjakan, dan Menunggu QC. |
| **Belum bertuan** | Tugas Menunggu atau Sedang dikerjakan yang belum memiliki penanggung jawab. |
| **Sedang dikerjakan** | Tugas yang saat ini berada dalam proses pengerjaan. |
| **Menunggu QC** | Tugas yang sudah dikirim oleh pengerja dan menunggu pemeriksaan. |
| **Terlambat** | Tugas aktif yang tanggal target penyelesaiannya sudah lewat. |
| **Jatuh tempo hari ini** | Tugas aktif dengan target penyelesaian hari ini. |

#### Distribusi beban kerja staf

Bagian **Distribusi beban kerja staf** menampilkan jumlah tugas aktif setiap staf Front Office dan Back Office yang masih aktif. Rincian juga menunjukkan tugas Menunggu, Sedang dikerjakan, Menunggu QC, dan jumlah tugas yang terlambat.

Perhitungan dilakukan berdasarkan **jumlah tugas**, bukan jumlah order atau pasang sepatu. Satu barang yang memiliki dua layanan dapat dihitung sebagai dua tugas.

#### Prioritas antrean kerja

Bagian **Prioritas antrean kerja** menampilkan pekerjaan yang belum memiliki penanggung jawab beserta tanggal target dan tingkat urgensinya.

| Label | Artinya |
|---|---|
| **Terlambat** | Tanggal target sudah lewat. |
| **Jatuh tempo hari ini** | Target penyelesaian adalah hari ini. |
| **Segera jatuh tempo** | Target penyelesaian dalam dua hari ke depan. |
| **Sesuai jadwal** | Target masih lebih dari dua hari ke depan. |
| **Belum ada target** | Tanggal target penyelesaian belum tersedia. |

Bagian ringkasan QC juga menunjukkan jumlah pekerjaan yang masih harus diperiksa.

Data monitoring diperbarui otomatis setiap **15 detik**. Waktu pembaruan terakhir ditampilkan pada panel. Anda tidak perlu memuat ulang halaman secara manual.

**Catatan hak akses:** panel monitoring operasional hanya tersedia untuk Admin dan Back Office. Front Office tetap menggunakan bagian Tugas saya dan Antrian kerja. Pemeriksaan QC hanya dapat dilakukan Admin dan Back Office. Kurir tidak memiliki akses ke monitoring tugas produksi.

## Arti status pekerjaan

| Status | Artinya |
|---|---|
| **Menunggu** | Belum mulai dikerjakan |
| **Sedang dikerjakan** | Staf sedang menangani |
| **Menunggu QC** | Pengerja sudah selesai, menunggu diperiksa |
| **Lolos QC** | Sudah diperiksa dan diterima |
| **Dibatalkan** | Order dibatalkan |

Saat seluruh pekerjaan pada satu order lolos QC, aplikasi menampilkan saran untuk menaikkan status order. Statusnya **tidak berubah sendiri** — staf yang menekan tombolnya.

## Bila ada kendala

- **Tombol tidak muncul** — biasanya karena tugas itu milik staf lain, atau peran Anda tidak berwenang. Minta bantuan admin.
- **Sepatu tidak ditemukan saat dicari** — coba cari dengan nama pelanggan atau kode order. Bila ketemu tetapi nomor raknya kosong, berarti belum sempat dicatat.
- **Dua sepatu tertukar** — cocokkan kode BRG pada label dengan hasil pencarian, bukan mereknya.
- **Asisten AI tidak menjawab** — layanan AI terpisah dari aplikasi utama. Seluruh pekerjaan lain tetap berjalan normal; laporkan ke tim teknis.
