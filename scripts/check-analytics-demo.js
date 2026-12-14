'use strict';
// Memverifikasi konsistensi data dummy di analytics_fact setelah demo:seed.

const assert = require('node:assert/strict');
const { get, all } = require('../src/db');

const summary = get(`
  SELECT COUNT(*) AS rows,
         COUNT(DISTINCT order_code) AS orders
    FROM analytics_fact
   WHERE source = 'dummy'
`);
assert.equal(summary.orders, 2277, `Order distinct harus 2277, dapat ${summary.orders}`);

const monthly = all(`
  SELECT substr(order_date, 1, 7) AS ym,
         SUM(line_value) AS rev,
         AVG(CASE WHEN on_time IS NOT NULL THEN on_time * 100.0 END) AS on_time_pct
    FROM analytics_fact
   WHERE source = 'dummy'
   GROUP BY ym
   ORDER BY ym
`);
const byMonth = Object.fromEntries(monthly.map((m) => [m.ym, m]));

const janRev = byMonth['2026-01']?.rev || 0;
const novRev = byMonth['2026-11']?.rev || 0;
assert.ok(janRev >= 9_500_000 && janRev <= 11_500_000, `Jan rev harus ~10,3 jt, dapat ${janRev}`);
assert.ok(novRev >= 27_000_000 && novRev <= 30_500_000, `Nov rev harus ~28,7 jt, dapat ${novRev}`);

const julOt = byMonth['2026-07']?.on_time_pct || 0;
const augOt = byMonth['2026-08']?.on_time_pct || 0;
assert.ok(julOt - augOt >= 12, `Ketepatan waktu Agu (${augOt.toFixed(1)}%) harus < Jul (${julOt.toFixed(1)}%) >= 12 poin`);

const webBeforeJune = get(`
  SELECT COUNT(*) AS cnt
    FROM analytics_fact
   WHERE source = 'dummy' AND channel = 'WEB' AND order_date < '2026-06-01'
`).cnt;
assert.equal(webBeforeJune, 0, `WEB sebelum Juni harus 0, dapat ${webBeforeJune}`);

const badRatingLine = get(`
  SELECT COUNT(*) AS cnt
    FROM analytics_fact
   WHERE source = 'dummy' AND rating IS NOT NULL AND line_no <> 1
`).cnt;
assert.equal(badRatingLine, 0, `Rating di luar line_no=1 harus 0, dapat ${badRatingLine}`);

const rackOccupied = get(`
  SELECT COUNT(DISTINCT rack_location) AS cnt
    FROM analytics_fact
   WHERE source = 'dummy' AND rack_location IS NOT NULL AND order_status = 'READY'
`).cnt;
assert.equal(rackOccupied, 25, `Okupansi rak harus 25/45, dapat ${rackOccupied}`);

console.log('✓ Semua pemeriksaan check-analytics-demo lulus:', {
  rows: summary.rows,
  orders: summary.orders,
  janRev,
  novRev,
  julOnTimePct: Number(julOt.toFixed(2)),
  augOnTimePct: Number(augOt.toFixed(2)),
  webBeforeJune,
  badRatingLine,
  rackOccupied: `${rackOccupied}/45`,
});
