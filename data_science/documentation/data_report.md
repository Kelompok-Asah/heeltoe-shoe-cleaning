# Ringkasan Kualitas Data, Analisis, dan Validasi — Heeltoe

Dihasilkan oleh notebook dari `heeltoe_AI_dataset_web_aligned.xlsx` (SHA-256 `353d287a824309e498249f886598e9289604b73b316824b6b84c2615b9d5fc40`). Notebook ini tidak melatih model; tidak ada metrik performa model.

## Data quality (data awal)
| pemeriksaan | record_terdampak | status | detail |
|---|---|---|---|
| Missing values / string kosong | 0 | PASS | Tidak ada nilai kosong. |
| Tipe data (teks = string, durasi = integer) | 0 | PASS | Semua sel bertipe sesuai. |
| Format teks (spasi berlebih, tab, baris baru) | 0 | PASS | Tidak ditemukan. |
| Duplicate records (seluruh kolom) | 0 | PASS | Tidak ada baris identik. |
| Duplicate description (persis/case-insensitive) | 0 | PASS | Tidak ada deskripsi kembar persis. |
| Replika template: deskripsi identik + penanda '(kasus #N)' | 84 | WARNING | 84 record bersufiks; semuanya salinan dari 16 kalimat asli (Water Repellent 42, Kids Shoes Clean 42). |
| Near-duplicate antar deskripsi unik (cosine ≥ 0.85) | 0 | PASS | 0 pasangan dari 766 deskripsi unik; nilai kemiripan tertinggi = 0.784. |
| Label ∈ 8 layanan katalog (nama identik) | 0 | PASS | Semua label ada di katalog dan setiap layanan katalog terwakili. |
| Durasi = estimasi_web_hari katalog | 0 | PASS | Seluruh durasi sesuai katalog. |
| Reason eksklusif per layanan | 0 | PASS | Tidak ada reason yang dipakai lintas layanan. |
| Keseimbangan kelas | 150 | WARNING | Imbalance ratio 5.0 : 1 (Reglue 250 vs kelas terkecil 50). |
| Nilai cache formula sheet 'ringkasan' | 29 | WARNING | 29 dari 29 sel formula terbaca kosong oleh library non-Excel; isi formula benar. |

## Perubahan data
| layanan | awal | final | selisih |
|---|---|---|---|
| Fast Clean | 100 | 100 | 0 |
| Deep Clean | 150 | 150 | 0 |
| Premium Treatment | 100 | 100 | 0 |
| Unyellowing | 50 | 50 | 0 |
| Repaint | 100 | 100 | 0 |
| Reglue | 250 | 250 | 0 |
| Water Repellent | 50 | 8 | -42 |
| Kids Shoes Clean | 50 | 8 | -42 |
| Total | 850 | 766 | -84 |

## Validasi semantik (final dataset)
| layanan | Sesuai katalog | Ambigu antar layanan | Di luar cakupan katalog | Indikasi salah label | Tidak terpetakan |
|---|---|---|---|---|---|
| Fast Clean | 100 | 0 | 0 | 0 | 0 |
| Deep Clean | 45 | 5 | 100 | 0 | 0 |
| Premium Treatment | 50 | 0 | 50 | 0 | 0 |
| Unyellowing | 50 | 0 | 0 | 0 | 0 |
| Repaint | 49 | 1 | 50 | 0 | 0 |
| Reglue | 230 | 0 | 20 | 0 | 0 |
| Water Repellent | 8 | 0 | 0 | 0 | 0 |
| Kids Shoes Clean | 6 | 2 | 0 | 0 | 0 |
| Total | 538 | 8 | 220 | 0 | 0 |

Kesepakatan label 5 tetangga terdekat:
| layanan | data_awal (dengan replika) | final (tanpa replika) | baseline_acak |
|---|---|---|---|
| Fast Clean | 0.77 | 0.77 | 0.13 |
| Deep Clean | 0.76 | 0.78 | 0.2 |
| Premium Treatment | 0.96 | 0.96 | 0.13 |
| Unyellowing | 0.9 | 0.9 | 0.07 |
| Repaint | 0.89 | 0.89 | 0.13 |
| Reglue | 0.9 | 0.9 | 0.33 |
| Water Repellent | 1.0 | 0.48 | 0.01 |
| Kids Shoes Clean | 1.0 | 0.15 | 0.01 |

## Temuan
| BQ | Topik | Fakta (hasil komputasi) | Interpretasi |
|---|---|---|---|
| BQ1 | Distribusi | Final: 766 record; Reglue 250 (32.6%), Water Repellent dan Kids Shoes Clean masing-masing 8; imbalance 31.25 : 1. | Ketidakseimbangan ditetapkan saat generasi data, bukan pola permintaan. Dua kelas terlalu kecil untuk dipelajari dengan andal. |
| BQ2 | Variasi deskripsi | 84 dari 850 record awal adalah replika; deskripsi unik 766; tidak ada near-duplicate (cosine ≥ 0.85). | Di luar dua kelas kecil, variasi kalimat baik. Skenario 'sol karet menguning' tidak memiliki contoh. |
| BQ3 | Konsistensi deskripsi–label | Indikasi salah label: 0; sesuai katalog: 538; di luar cakupan katalog: 220; ambigu: 8. | Label searah dengan deskripsi. Masalah utamanya adalah cakupan: helm/tas/modifikasi upper tidak tercantum di katalog. |
| BQ4 | Tumpang tindih | Kesepakatan tetangga terendah: Kids Shoes Clean (0.15); pasangan bertukar terbanyak: Deep Clean → Repaint (7 record); 15 dari 18 record Deep Clean yang bertetangga label lain adalah helm/tas. | Batas Kids Shoes Clean vs Deep Clean tidak tegas; deskripsi tas mengelompok berdasarkan barang, bukan kondisi. |
| BQ5 | Informasi pendukung | Durasi 100% sesuai katalog; reason eksklusif per layanan; 100 record dengan reason yang tidak menjelaskan kondisi deskripsi. | Aman untuk model (bukan fitur); berdampak pada kejelasan penjelasan di web. |
| BQ6 | Keterbatasan untuk model | Barang non-sepatu/modifikasi: 220 kecocokan skenario; kata khas beberapa kelas = jenis barang/merek. | Model berisiko belajar 'jenis barang/merek → layanan', dan performanya pada bahasa pelanggan nyata belum diketahui. |

## Validasi akhir
| area | pemeriksaan | status | hasil |
|---|---|---|---|
| Struktur | Sheet sama dengan file awal | PASS | ['dataset', 'ringkasan'] |
| Struktur | Nama & urutan kolom identik | PASS | ['description', 'recommended_service', 'estimated_duration_days', 'reason'] |
| Struktur | Sheet 'ringkasan' tidak berubah | PASS | dibandingkan sel per sel |
| Record | Jumlah record = awal − record dihapus di change log | PASS | 850 − 84 = 766 |
| Kelengkapan | Tidak ada missing value | PASS | 0 |
| Tipe data | Teks = string, durasi = integer | PASS | teks string: True; durasi: int64 |
| Label | Nama 8 layanan identik dengan katalog & data awal | PASS | ['Deep Clean', 'Fast Clean', 'Kids Shoes Clean', 'Premium Treatment', 'Reglue', 'Repaint', 'Unyellowing', 'Water Repellent'] |
| Label | Setiap kelas memiliki ≥ 30 contoh (kecukupan training) | WARNING | kelas terkecil: 8 record |
| Durasi | Durasi = estimasi_web_hari katalog | PASS | 0 pelanggaran |
| Pendukung | Reason eksklusif per layanan | PASS | dicek per reason |
| Pendukung | Reason menjelaskan kondisi deskripsi | WARNING | 100 record tidak konsisten (bagian 8.2) |
| Duplikasi | Tidak ada duplicate record / deskripsi | PASS | baris: 0, deskripsi: 0 |
| Duplikasi | Tidak ada artefak '(kasus #N)' | PASS | 0 record |
| Semantik | Tidak ada indikasi salah label (rule-based) | PASS | 0 record |
| Semantik | Seluruh deskripsi dalam cakupan katalog | WARNING | 220 record di luar cakupan (bagian 8.1) |
| Semantik | Kesepakatan label tetangga > 0.2 | WARNING | 22 record ≤ 0.2 (bagian 8.3) |
| Model | Input `description` & target `recommended_service` tersedia, tanpa kolom tambahan | PASS | 4 kolom; input & target ada |
| Model | Tidak ada kelas baru/hilang dibanding data awal | PASS | 8 kelas |
| Web | Header di baris 1 & data dapat dibaca `pd.read_excel(sheet_name='dataset')` | PASS | header baris 1 sesuai |
| Web | Rentang formula 'ringkasan' mencakup semua baris data | PASS | rentang s.d. baris [851]; data s.d. baris 767 |
| Web | Nilai formula 'ringkasan' tersimpan (untuk pembaca non-Excel) | WARNING | 29 dari 29 tanpa cache |

## Rekomendasi
1. Retraining dengan final dataset: class_weight="balanced", StratifiedKFold (≤ 8 fold), macro-F1 & recall per kelas.
2. Bandingkan model baru vs lama pada data uji bebas replika.
3. Tambah contoh unik tervalidasi untuk Water Repellent dan Kids Shoes Clean (target ≥ 30 per kelas).
4. Putuskan cakupan helm, tas, dan modifikasi upper; sesuaikan katalog atau data.
5. Tetapkan aturan pembeda Kids Shoes Clean vs Deep Clean.
6. Perbarui teks reason Fast Clean (semir/kilap) dan Premium Treatment.
7. Kumpulkan koreksi staf dari aplikasi sebagai data nyata.
