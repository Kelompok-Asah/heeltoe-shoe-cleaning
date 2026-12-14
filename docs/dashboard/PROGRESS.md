# Progress Implementasi — Dashboard Analitik Bisnis HeelToe

Branch: `feat/analytics-dashboard`

## Status Fase
- [x] **Fase 0 — Persiapan:** Verifikasi struktur repo (`server.js`, `src/db.js` `PRAGMA user_version = 4`, `frontend/src/layouts/DashboardLayout.jsx`, `frontend/src/App.jsx`), buat `docs/dashboard/PROGRESS.md`, dan verifikasi baseline `npm test` + `npm run build`.
- [x] **Fase 1 — Skema + Muat Data Dummy:** `SCHEMA_V5` (`analytics_fact` + indeks) di `src/db.js`, `src/lib/csv.js` (RFC 4180), `scripts/load-analytics-demo.js`, `npm run demo:seed`, `scripts/check-analytics-demo.js` (2.277 order, 3.883 baris, Jan Rp10,73 jt, Nov Rp29,24 jt, tepat waktu Jul 85,49% -> Agu 62,43%, WEB sebelum Juni = 0, rak 25/45).
- [x] **Fase 2 — Lapisan Query & API:** `src/services/analytics.js` (query SQL berparameter, whitelist `grain`/`source`, ETL `rebuildLive`, validasi & upsert CSV), `src/routes/analytics.js` (guard peran di server + pemangkasan `money`/`reviews` untuk `frontoffice`), registrasi di `server.js`, `test/csv.test.js`, `test/analytics.test.js` (semua kasus a–g lulus).
- [x] **Fase 3 — UI Dashboard:** `frontend/src/pages/dashboard/AnalyticsPage.jsx`, `frontend/src/components/analytics/AnalyticsCharts.jsx` (komponen SVG interaktif tanpa dependensi eksternal + tabel aksesibilitas + `aria-label`), `frontend/src/styles/analytics.css`, menu "Analitik bisnis" & rute lazy-loaded `/app/analitik` di `DashboardLayout.jsx` dan `App.jsx`.
- [x] **Fase 4 — Pembaruan Data:** `frontend/src/components/analytics/DataUpdatePanel.jsx`, `frontend/src/utils/csv.js`, tab "Perbarui data" untuk `backoffice`/`admin` (status sumber, unduh template CSV, pratinjau + validasi per 500 baris + daftar galat per baris, impor dengan progress bar, sinkronkan live, dan muat/hapus data demo khusus `admin` lewat `POST /api/analytics/seed-demo` dan `DELETE /api/analytics/source/dummy`).
- [ ] **Fase 5 — Pengujian & Dokumentasi:** E2E Playwright (`frontoffice` vs `backoffice` & filter), update `README.md`, buat `docs/dashboard/PENGUJIAN.md`.
- [ ] **Fase 6 — Verifikasi Akhir:** Jalankan semua tes, build, lint frontend, dan ambil screenshot kedua peran.

## Keputusan Teknis (Fase 0)
- `PRAGMA user_version` saat ini adalah **4** (`SCHEMA_V4`), sehingga migrasi baru akan menjadi `SCHEMA_V5` (`PRAGMA user_version = 5`).
- Data dummy sudah tersedia di `data/analytics_demo.csv` dan `data/analytics_demo_sample.csv` (tidak perlu menulis generator).
- Fitur analitik dikerjakan pada branch terpisah `feat/analytics-dashboard` dari `main`.

## Perintah yang Dijalankan (Fase 0–2)
- `npm run demo:seed`
- `node --disable-warning=ExperimentalWarning scripts/check-analytics-demo.js`
- `npm test` (68/68 lulus)
- `npm run build` (hijau)

## Langkah Berikutnya (Handoff jika dilanjutkan di sesi/akun lain)
- Rencana lengkap & konteks ada di `data_science/documentation/dashboard/PROMPT.md` dan `data_science/documentation/dashboard/DUMMY_DATA_PLAN.md`.
- Lanjutkan ke **Fase 5 — Pengujian E2E Playwright & Dokumentasi** (`frontend/e2e/analytics.spec.js`, update `README.md`, buat `docs/dashboard/PENGUJIAN.md`).
