# Dokumentasi Pengujian — Dashboard Analitik Bisnis

## 1. Pengujian Unit & Integrasi Backend (`npm test`)
| Berkas Uji | Cakupan Kasus Uji | Status |
|---|---|---|
| `test/csv.test.js` | Parsing RFC 4180 (BOM UTF-8, kutip ganda, koma & newline dalam kutip, error kutip tak ditutup) + round-trip `toCsv` | Lulus (3/3) |
| `test/analytics.test.js` | (a) `frontoffice` tanpa `money`/`reviews` & 403 upload/rebuild; (b) `backoffice` menerima semua blok + `template.csv`; (c) tanpa login = 401; (d) baris CSV invalid ditolak dengan nomor baris; (e) upsert idempoten; (f) filter `service` & `channel`; (g) `compare=1` periode sebelumnya; snapshot, rebuild-live, & hapus sumber khusus `admin` | Lulus (8/8) |
| `test/analytics-story.test.js` | (a) `frontoffice` tanpa bab 5 & tanpa teks `Rp`/rating/dispute; (b) `backoffice` menerima bab 5; (c) tanpa login = 401; (d,f) kalimat naik/turun/hampir sama & ambang `good`/`watch`/`bad`; (e) periode kosong aman; (g) filter layanan mengubah isi bab | Lulus (6/6) |
| `test/tasks.test.js` | Migrasi `SCHEMA_V5` menaikkan `PRAGMA user_version = 5` & tabel `analytics_fact` tersedia | Lulus |

## 2. Verifikasi Data Dummy
- `npm run demo:seed` memuat `3.883` baris (`2.277` order) dari `data/analytics_demo.csv` ke `analytics_fact` (`source='dummy'`).
- `node --disable-warning=ExperimentalWarning scripts/check-analytics-demo.js` memverifikasi 2.277 order distinct, pendapatan Jan (~Rp10,73 jt) & Nov (~Rp29,24 jt), penurunan tepat waktu Agustus vs Juli ≥ 12 poin, WEB = 0 sebelum Juni, rating hanya di `line_no=1`, dan okupansi rak 25/45.

## 3. Pengujian Build, Lint & E2E Frontend
- `npm run build`: Memverifikasi `AnalyticsPage` terpisah dalam chunk lazy-loaded sendiri tanpa membesarkan bundle utama.
- `npm run lint:frontend`: `oxlint` lulus dengan 0 error.
- `npm --prefix frontend run test:e2e -- e2e/analytics.spec.js --workers=1`: Spesifikasi E2E sudah dibuat (`frontoffice` tanpa kartu uang/rating, `backoffice` melihat kartu uang & rating + uji filter), namun **belum dapat dieksekusi di mesin ini** karena binary Chromium Playwright belum terunduh (`npx --prefix frontend playwright install chromium`).
