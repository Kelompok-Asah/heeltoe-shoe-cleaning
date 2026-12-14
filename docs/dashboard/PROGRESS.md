# Progress Implementasi — Dashboard Analitik Bisnis HeelToe

Branch: `feat/analytics-dashboard`

## Status Fase V2 (Mode "Cerita" Ramah Awam)
- [x] **Fase A — Audit & Kamus Istilah:** `docs/dashboard/STORY_DESIGN.md` dibuat, kamus istilah & satuan penuh (`hari`, `pasang`) diterapkan pada UI eksisting.
- [x] **Fase B — Endpoint Story + Tes:** `src/services/analyticsStory.js` (`ANALYTICS_THRESHOLDS`, templat deterministik, pemangkasan ketat peran `frontoffice`), `GET /api/analytics/story` di `src/routes/analytics.js`, `test/analytics-story.test.js` (6 skenario a–g lulus, total 74/74 tes).
- [x] **Fase C — UI Mode "Cerita":** `StoryHeader`, `SummaryLine`, `StatCard`, `StoryChapters`, `StatusBadge`, `ExplainTip` + tombol "Detail lengkap", loading skeleton, keadaan kosong & galat, responsif mobile 390px.
- [x] **Fase D — Pemolesan Bahasa & Uji Keterbacaan:** Seluruh teks mode Cerita diverifikasi bebas jargon (`turnaround`, `heatmap`, `grain`, `hr`, `psg`); `docs/dashboard/UJI_KETERBACAAN.md` dibuat (5 pertanyaan uji untuk 3 responden awam).
- [x] **Fase E — Tes UI & Dokumentasi:** `frontend/e2e/analytics.spec.js` diperbarui untuk mode Cerita & Detail lengkap, `README.md` diperbarui (mode Cerita vs Detail & arti ambang status), `docs/dashboard/PENGUJIAN.md` diperbarui.
- [x] **Fase F — Verifikasi Akhir:** `npm test` (**74/74 lulus**), `npm run build` (**hijau**, chunk `AnalyticsPage` terpisah `41.79 kB`), `npm run lint:frontend` (**0 error**). Screenshot Playwright tertunda karena binary Chromium belum terpasang di mesin lokal (`npx --prefix frontend playwright install chromium`).

## Status Fase V1 (Pondasi & Detail Lengkap)
- [x] **Fase 0 — Persiapan:** Verifikasi struktur repo (`server.js`, `src/db.js` `PRAGMA user_version = 4`, `frontend/src/layouts/DashboardLayout.jsx`, `frontend/src/App.jsx`), buat `docs/dashboard/PROGRESS.md`, dan verifikasi baseline `npm test` + `npm run build`.
- [x] **Fase 1 — Skema + Muat Data Dummy:** `SCHEMA_V5` (`analytics_fact` + indeks) di `src/db.js`, `src/lib/csv.js` (RFC 4180), `scripts/load-analytics-demo.js`, `npm run demo:seed`, `scripts/check-analytics-demo.js` (2.277 order, 3.883 baris, Jan Rp10,73 jt, Nov Rp29,24 jt, tepat waktu Jul 85,49% -> Agu 62,43%, WEB sebelum Juni = 0, rak 25/45).
- [x] **Fase 2 — Lapisan Query & API:** `src/services/analytics.js` (query SQL berparameter, whitelist `grain`/`source`, ETL `rebuildLive`, validasi & upsert CSV), `src/routes/analytics.js` (guard peran di server + pemangkasan `money`/`reviews` untuk `frontoffice`), registrasi di `server.js`, `test/csv.test.js`, `test/analytics.test.js` (semua kasus a–g lulus).
- [x] **Fase 3 — UI Dashboard:** `frontend/src/pages/dashboard/AnalyticsPage.jsx`, `frontend/src/components/analytics/AnalyticsCharts.jsx` (komponen SVG interaktif tanpa dependensi eksternal + tabel aksesibilitas + `aria-label`), `frontend/src/styles/analytics.css`, menu "Analitik bisnis" & rute lazy-loaded `/app/analitik` di `DashboardLayout.jsx` dan `App.jsx`.
- [x] **Fase 4 — Pembaruan Data:** `frontend/src/components/analytics/DataUpdatePanel.jsx`, `frontend/src/utils/csv.js`, tab "Perbarui data" untuk `backoffice`/`admin` (status sumber, unduh template CSV, pratinjau + validasi per 500 baris + daftar galat per baris, impor dengan progress bar, sinkronkan live, dan muat/hapus data demo khusus `admin` lewat `POST /api/analytics/seed-demo` dan `DELETE /api/analytics/source/dummy`).
- [x] **Fase 5 — Pengujian & Dokumentasi:** `frontend/e2e/analytics.spec.js`, update `README.md` (bagian "Dashboard analitik"), dan `docs/dashboard/PENGUJIAN.md`.
- [x] **Fase 6 — Verifikasi Akhir:** `npm test` (68/68 lulus), `npm run build` (hijau, chunk `AnalyticsPage` terpisah), `npm run lint:frontend` (0 error). E2E & screenshot Playwright tertunda karena binary Chromium belum terpasang di mesin lokal (`npx --prefix frontend playwright install chromium`).

## Keputusan Teknis (Fase 0)
- `PRAGMA user_version` saat ini adalah **4** (`SCHEMA_V4`), sehingga migrasi baru akan menjadi `SCHEMA_V5` (`PRAGMA user_version = 5`).
- Data dummy sudah tersedia di `data/analytics_demo.csv` dan `data/analytics_demo_sample.csv` (tidak perlu menulis generator).
- Fitur analitik dikerjakan pada branch terpisah `feat/analytics-dashboard` dari `main`.

## Perintah yang Dijalankan (Fase 0–6)
- `npm run demo:seed`
- `node --disable-warning=ExperimentalWarning scripts/check-analytics-demo.js`
- `npm test` (68/68 lulus)
- `npm run build` (hijau, `AnalyticsPage` terpisah sebagai lazy chunk `29.96 kB`)
- `npm run lint:frontend` (0 error)
- `npm --prefix frontend run test:e2e -- e2e/analytics.spec.js --workers=1` (gagal karena binary Chromium Playwright belum terpasang)

## Catatan Akhir
- Seluruh fitur Fase 0–6 selesai pada branch `feat/analytics-dashboard`.
- Setelah menjalankan `npx --prefix frontend playwright install chromium`, jalankan ulang `npm --prefix frontend run test:e2e -- e2e/analytics.spec.js --workers=1` untuk verifikasi E2E & screenshot.
