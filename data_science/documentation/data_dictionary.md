# Data Dictionary — heeltoe_AI_dataset_web_aligned_final.xlsx

Dataset sintetis (AI-generated) untuk fitur rekomendasi paket layanan Heeltoe. Bukan data transaksi pelanggan.

## Struktur
| Sheet | Isi |
|---|---|
| `dataset` | 766 record × 4 kolom; header baris 1. |
| `ringkasan` | Katalog 8 layanan (deskripsi, harga, estimasi hari), kolom formula ringkasan, dan 3 catatan. Tidak diubah dari file awal. |

SHA-256: `8764b8b4f0c8e77b5d94a4e1cbfde72afc5e49c5ef12c54a58cc33ff174d5807`

## Kolom `dataset`
| Kolom | Tipe | Peran di model | Definisi | Contoh |
|---|---|---|---|---|
| description | string | **Input (X)** | Deskripsi kondisi/kebutuhan sepatu dari sudut pandang pelanggan | Insole lepek dan bau, tali sepatu kumal, upper penuh noda debu. |
| recommended_service | string, 8 kelas | **Target (y)** | Paket layanan; nama identik dengan katalog web | Fast Clean, Deep Clean, Premium Treatment, Unyellowing, Repaint, Reglue, Water Repellent, Kids Shoes Clean |
| estimated_duration_days | integer (hari) | Bukan fitur | Estimasi durasi; selalu sama dengan `estimasi_web_hari` katalog | 1, 2, 3, 4, 5, 7 |
| reason | string | Bukan fitur | Alasan rekomendasi untuk ditampilkan; eksklusif per layanan | Kotoran menempel menyeluruh hingga ke bagian dalam atau detail barang sehingga perlu dibersihkan tuntas. |

## Kategori
| recommended_service | deskripsi_layanan_web | harga_web_idr | estimasi_web_hari | record_awal | record_final |
|---|---|---|---|---|---|
| Fast Clean | Pembersihan bagian luar (upper & midsole). Cocok untuk perawatan rutin. | 30000 | 1 | 100 | 100 |
| Deep Clean | Cuci menyeluruh: upper, midsole, outsole, bagian dalam, insole & tali. | 55000 | 3 | 150 | 150 |
| Premium Treatment | Untuk bahan sensitif: suede, nubuck, kulit, dan sepatu premium. | 85000 | 4 | 100 | 100 |
| Unyellowing | Menghilangkan warna kuning pada midsole & sol karet. | 65000 | 4 | 50 | 50 |
| Repaint | Pengecatan ulang bagian yang pudar, warna disesuaikan. | 150000 | 7 | 100 | 100 |
| Reglue | Lem ulang sol yang mengelupas, dipres agar kuat. | 75000 | 5 | 250 | 250 |
| Water Repellent | Lapisan anti air & noda (tambahan, setelah dicuci). | 25000 | 1 | 50 | 8 |
| Kids Shoes Clean | Cuci bersih sepatu anak, bahan lembut dan aman. | 25000 | 2 | 50 | 8 |

## Perubahan dari dataset awal
- 84 record replika template "(kasus #N)" dihapus; kalimat aslinya tetap ada. Detail per record: `change_log.csv`.
- Tidak ada perubahan kolom, nama layanan, label, deskripsi, durasi, reason, atau sheet `ringkasan`.

## Cara memakai untuk retraining
```python
import pandas as pd
df = pd.read_excel("heeltoe_AI_dataset_web_aligned_final.xlsx", sheet_name="dataset")
X, y = df["description"], df["recommended_service"]
# StratifiedKFold(n_splits<=8) karena kelas terkecil berisi 8 record; class_weight="balanced";
# laporkan macro-F1 dan recall per kelas. Jangan memakai reason/estimated_duration_days sebagai fitur.
```

## Catatan kompatibilitas
- Model: input/target dan nama kelas tidak berubah; encoder label lama tetap berlaku. Model **perlu dilatih ulang** karena jumlah record berubah.
- Web: nama layanan, durasi, dan sheet `ringkasan` identik. Jika web membaca kolom formula `ringkasan` dengan library non-Excel, nilainya kosong (tidak ada cache); hitung ulang dari sheet `dataset`.
- `record_flags.csv` berisi status validasi semantik per record (rule-based + kemiripan teks) untuk peninjauan; bukan ground truth.
