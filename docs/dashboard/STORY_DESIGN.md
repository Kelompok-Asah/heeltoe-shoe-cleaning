# Desain Ulang Mode "Cerita" — Dashboard Analitik HeelToe

## 1. Tujuan & Masalah yang Diperbaiki
Pemilik UMKM cuci sepatu dan staf front office membutuhkan tampilan yang bisa dipahami dalam **5 detik per bagian**: *apa yang terjadi → kenapa penting → apa yang harus dilakukan*. Tampilan lama tetap dipertahankan di mode **Detail lengkap** agar tidak ada fitur yang hilang.

## 2. Pemetaan Elemen Lama → Mode Baru
| Elemen Lama | Nasib di Mode "Cerita" | Keterangan |
|---|---|---|
| 9 Kartu KPI sekaligus | Diringkas menjadi **1 kalimat ringkasan + maks 4 kartu** (Bab 0) | Sisanya dipindah ke bab relevan atau mode "Detail lengkap" |
| Tren Order & Nilai Layanan | Dipisah: Order masuk (Bab 0) & Pemasukan mingguan (Bab 5, khusus backoffice/admin) | Tidak ada dua sumbu-Y |
| Bauran Layanan (8+ item) | **Bab 1 — Apa yang paling laku?** (5 layanan teratas, layanan teratas disorot) | Sisanya digabung jika >8 |
| Heatmap Hari × Jam | **Dihapus dari mode Cerita** → diganti **Bab 2 — Kapan paling ramai?** (grafik batang 7 hari + badge jam tersibuk) | Heatmap tetap ada di "Detail lengkap" |
| Ketepatan Waktu & Turnaround | **Bab 3 — Apakah kita menepati janji?** (grafik garis ketepatan waktu mingguan + garis target 90% + maks 3 layanan paling sering telat) | Turnaround lengkap tetap di "Detail lengkap" |
| Daftar Rak & QC Gagal & Lewat Janji | **Bab 4 — Yang perlu dikerjakan sekarang** (4 kartu tindakan + tombol "Lihat daftar") | Tindakan konkret, bukan sekadar angka |
| Ulasan, Rating, Dispute & Pemasukan | **Bab 5 — Pelanggan & pemasukan** (khusus backoffice/admin) | Tidak pernah dikirim ke frontoffice |
| Beban Kerja Staf (Pembagian kerja tim) | **Dipindah ke "Detail lengkap"** | Dibingkai sebagai pembagian kerja, bukan peringkat staf |

## 3. Kamus Istilah (Wajib Konsisten di UI)
| Istilah Lama | Istilah Baru (Ramah Awam) |
|---|---|
| Turnaround vs target | Lama pengerjaan (hari) — target vs kenyataan |
| Pasang diproses | Pasang sepatu dikerjakan |
| Tepat waktu % | Selesai sesuai janji (%) |
| Terlambat saat ini | Lewat batas janji |
| Nilai layanan (indikator) | Perkiraan pemasukan dari layanan |
| Rata-rata nilai order | Rata-rata belanja per order |
| Pelanggan berulang % | Pelanggan yang kembali (%) |
| Heatmap hari × jam | Hari & jam paling ramai |
| Okupansi rak | Rak terisi |
| QC gagal / rework | Dicuci ulang karena belum bersih |
| Beban kerja staf | Pembagian kerja tim |
| Channel COUNTER/WEB | Datang langsung / Pesan online |
| `hr` / `psg` | `hari` / `pasang` (tulis lengkap) |

## 4. Ambang Status (`ANALYTICS_THRESHOLDS`)
Didefinisikan terpusat di `src/services/analyticsStory.js`:
- **Selesai sesuai janji (%):** `good` ≥ 90%, `watch` 80–89.9%, `bad` < 80%
- **Lewat batas janji (jumlah order aktif):** `good` = 0, `watch` 1–5, `bad` > 5
- **Lama pengerjaan (rasio aktual / target):** `good` ≤ 1.0, `watch` ≤ 1.15, `bad` > 1.15
- **Dicuci ulang karena belum bersih (%):** `good` ≤ 5%, `watch` ≤ 10%, `bad` > 10%
- **Rak terisi (% dari 45 slot):** `good` < 75%, `watch` 75–89.9%, `bad` ≥ 90%
- **Rating rata-rata:** `good` ≥ 4.3, `watch` 3.8–4.29, `bad` < 3.8
- **Perubahan order / pemasukan (%):** `good` ≥ 2%, `watch` -5% s.d. +1.9%, `bad` < -5%
