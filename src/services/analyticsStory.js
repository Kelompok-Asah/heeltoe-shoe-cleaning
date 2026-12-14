'use strict';
// Layanan narasi analitik ("Cerita"): mengubah metrik operasional/bisnis menjadi kalimat manusia + data minimal grafik.

const { all, get } = require('../db');
const { bad } = require('../lib/util');
const analytics = require('./analytics');

const ANALYTICS_THRESHOLDS = {
  onTimePct: { good: 90, watch: 80 },
  lateNow: { good: 0, watch: 5 },
  reworkPct: { good: 5, watch: 10 },
  rackPct: { watch: 75, bad: 90 },
  rating: { good: 4.3, watch: 3.8 },
  changePct: { good: 2, watch: -5 },
  turnaroundRatio: { good: 1.0, watch: 1.15 },
};

const STATUS_LABELS = {
  good: 'Bagus',
  watch: 'Perlu diperhatikan',
  bad: 'Bermasalah',
};

const DAY_NAMES_FULL = ['Minggu', 'Senin', 'Selasa', 'Rabu', 'Kamis', 'Jumat', 'Sabtu'];
const DAY_ORDER = [1, 2, 3, 4, 5, 6, 0]; // Senin .. Minggu

function statusFromHigherBetter(val, { good, watch }) {
  if (val === null || val === undefined) return 'watch';
  if (val >= good) return 'good';
  if (val >= watch) return 'watch';
  return 'bad';
}

function statusFromLowerBetter(val, { good, watch }) {
  if (val === null || val === undefined) return 'watch';
  if (val <= good) return 'good';
  if (val <= watch) return 'watch';
  return 'bad';
}

function formatIdNumber(n, decimals = 1) {
  return Number(n).toLocaleString('id-ID', {
    minimumFractionDigits: 0,
    maximumFractionDigits: decimals,
  });
}

function formatShortRupiah(value) {
  const num = Number(value) || 0;
  if (num >= 1_000_000) {
    return `Rp ${formatIdNumber(num / 1_000_000, 1)} jt`;
  }
  if (num >= 1_000) {
    return `Rp ${formatIdNumber(Math.round(num / 1_000), 0)} rb`;
  }
  return `Rp ${Math.round(num)}`;
}

function describeChange(pct) {
  if (pct === null || pct === undefined) return null;
  if (Math.abs(pct) < 2) return 'hampir sama dengan periode sebelumnya';
  if (pct > 0) return `naik ${formatIdNumber(pct, 1)}% dari periode sebelumnya`;
  return `turun ${formatIdNumber(Math.abs(pct), 1)}% dari periode sebelumnya`;
}

function buildWhereFilter(query, source, from, to) {
  const clauses = ['source = ?', 'order_date >= ?', 'order_date <= ?'];
  const params = [source, from, to];
  const addIn = (col, raw) => {
    if (!raw) return;
    const list = String(raw).split(',').map((s) => s.trim()).filter(Boolean).slice(0, 30);
    if (!list.length) return;
    clauses.push(`${col} IN (${list.map(() => '?').join(',')})`);
    params.push(...list);
  };
  addIn('service_name', query.service);
  addIn('channel', query.channel);
  addIn('staff_name', query.staff);
  addIn('order_status', query.status);
  return { whereSql: clauses.join(' AND '), params };
}

function getStory(query = {}, { includeMoneyAndReviews = false } = {}) {
  const overview = analytics.getOverview(
    { ...query, compare: '1', grain: 'day' },
    { includeMoneyAndReviews }
  );
  const snapshot = analytics.getSnapshot(overview.source);
  const { from, to, prev } = overview.range;
  const { whereSql, params } = buildWhereFilter(query, overview.source, from, to);

  const ordersCount = overview.kpis.orders.value || 0;
  const onTimePct = overview.kpis.on_time_pct.value;
  const lateNow = snapshot.late_now ?? overview.kpis.late_now.value ?? 0;

  // Bangun ringkasan 1-2 kalimat ramah manusia (tanpa Rp/rating untuk frontoffice)
  let summary = '';
  if (ordersCount === 0) {
    summary = 'Belum ada order pada periode ini.';
  } else {
    const changePhrase = describeChange(overview.kpis.orders.pct_change);
    const part1 = changePhrase
      ? `Periode ini ada ${ordersCount} order masuk, ${changePhrase}.`
      : `Periode ini ada ${ordersCount} order masuk.`;
    const part2 = onTimePct != null ? ` ${formatIdNumber(onTimePct, 1)}% selesai sesuai janji.` : '';
    const part3 =
      lateNow > 0
        ? ` Ada ${lateNow} order lewat batas janji — perlu dicek hari ini.`
        : ' Semua order aktif masih sesuai jadwal.';
    summary = `${part1}${part2}${part3}`;
  }

  // Maksimal 4 kartu utama
  const onTimeStatus = statusFromHigherBetter(onTimePct, ANALYTICS_THRESHOLDS.onTimePct);
  const lateStatus = statusFromLowerBetter(lateNow, ANALYTICS_THRESHOLDS.lateNow);
  const orderChangeStatus = statusFromHigherBetter(
    overview.kpis.orders.pct_change ?? 0,
    ANALYTICS_THRESHOLDS.changePct
  );

  const cards = [
    {
      id: 'orders',
      label: 'Order masuk',
      value: ordersCount,
      display: String(ordersCount),
      prev: overview.kpis.orders.prev,
      pct_change: overview.kpis.orders.pct_change,
      status: ordersCount === 0 ? 'watch' : orderChangeStatus,
      status_label: STATUS_LABELS[ordersCount === 0 ? 'watch' : orderChangeStatus],
      explain: 'Jumlah pesanan pelanggan yang masuk pada periode yang dipilih.',
    },
    {
      id: 'on_time_pct',
      label: 'Selesai sesuai janji',
      value: onTimePct,
      display: onTimePct != null ? `${formatIdNumber(onTimePct, 1)}%` : '-',
      prev: overview.kpis.on_time_pct.prev,
      pct_change: overview.kpis.on_time_pct.pct_change,
      status: onTimeStatus,
      status_label: STATUS_LABELS[onTimeStatus],
      explain: 'Persentase layanan selesai tepat waktu atau lebih cepat dari tanggal janji.',
    },
    {
      id: 'late_now',
      label: 'Lewat batas janji',
      value: lateNow,
      display: `${lateNow} order`,
      prev: null,
      pct_change: null,
      status: lateStatus,
      status_label: STATUS_LABELS[lateStatus],
      explain: 'Order yang masih dikerjakan tetapi sudah melewati tanggal janji selesai.',
    },
  ];

  if (includeMoneyAndReviews && overview.money) {
    const revVal = overview.money.service_value.value || 0;
    const revPct = overview.money.service_value.pct_change;
    const revStatus = ordersCount === 0 ? 'watch' : statusFromHigherBetter(revPct ?? 0, ANALYTICS_THRESHOLDS.changePct);
    cards.push({
      id: 'service_value',
      label: 'Perkiraan pemasukan dari layanan',
      value: revVal,
      display: formatShortRupiah(revVal),
      prev: overview.money.service_value.prev,
      pct_change: revPct,
      status: revStatus,
      status_label: STATUS_LABELS[revStatus],
      explain: 'Perkiraan omzet layanan (jumlah pasang × harga layanan, belum termasuk ongkir/diskon).',
    });
  } else {
    const avgAct = overview.kpis.avg_actual_days.value;
    const avgTgt = overview.kpis.avg_target_days.value;
    const ratio = avgAct != null && avgTgt ? avgAct / avgTgt : null;
    const taStatus = statusFromLowerBetter(ratio, ANALYTICS_THRESHOLDS.turnaroundRatio);
    cards.push({
      id: 'avg_actual_days',
      label: 'Lama pengerjaan (hari)',
      value: avgAct,
      display: avgAct != null ? `${formatIdNumber(avgAct, 1)} hari` : '-',
      prev: overview.kpis.avg_actual_days.prev,
      pct_change: overview.kpis.avg_actual_days.pct_change,
      status: taStatus,
      status_label: STATUS_LABELS[taStatus],
      explain: avgTgt != null ? `Rata-rata waktu pengerjaan dibanding target ${formatIdNumber(avgTgt, 1)} hari.` : 'Rata-rata waktu pengerjaan sepatu dalam satuan hari.',
    });
  }

  // Bab 1 — Apa yang paling laku? (top 5 layanan)
  const totalPairs = overview.kpis.pairs.value || 0;
  const top5Services = overview.service_mix.slice(0, 5).map((s, i) => ({
    service_name: s.service_name,
    pairs: s.pairs,
    orders: s.orders,
    share_pct: totalPairs > 0 ? Number(((s.pairs / totalPairs) * 100).toFixed(1)) : 0,
    is_top: i === 0,
  }));
  const topSvc = top5Services[0];
  const bab1 = {
    id: 'popular_services',
    title: 'Apa yang paling laku?',
    status: ordersCount > 0 ? 'good' : 'watch',
    status_label: STATUS_LABELS[ordersCount > 0 ? 'good' : 'watch'],
    headline: topSvc
      ? `${topSvc.service_name} paling laris: ${topSvc.pairs} pasang (${formatIdNumber(topSvc.share_pct, 0)}% dari semua).`
      : 'Belum ada layanan yang dikerjakan pada periode ini.',
    explain: 'Menampilkan 5 layanan dengan jumlah pasang terbanyak untuk membantu menyiapkan stok bahan.',
    chart: { type: 'bar_horizontal', items: top5Services },
    advice: topSvc
      ? `Pastikan stok bahan untuk ${topSvc.service_name} cukup.`
      : 'Tidak ada yang perlu dilakukan.',
  };

  // Bab 2 — Kapan paling ramai? (batang 7 hari + badge jam tersibuk)
  const dowRows = all(
    `SELECT CAST(strftime('%w', order_date) AS INTEGER) AS dow,
            COUNT(DISTINCT order_code) AS orders
       FROM analytics_fact
      WHERE ${whereSql}
      GROUP BY dow`,
    ...params
  );
  const dowMap = Object.fromEntries(dowRows.map((r) => [r.dow, r.orders]));
  const daysSeries = DAY_ORDER.map((dow) => ({
    dow,
    day: DAY_NAMES_FULL[dow],
    orders: dowMap[dow] || 0,
    is_peak: false,
  }));
  const peakDay = daysSeries.reduce((best, cur) => (cur.orders > best.orders ? cur : best), daysSeries[0]);
  if (peakDay && peakDay.orders > 0) peakDay.is_peak = true;

  const hourRows = all(
    `SELECT order_hour AS hour, COUNT(DISTINCT order_code) AS orders
       FROM analytics_fact
      WHERE ${whereSql} AND order_hour IS NOT NULL
      GROUP BY order_hour
      ORDER BY orders DESC
      LIMIT 1`,
    ...params
  );
  const peakHour = hourRows[0]?.hour;
  const peakHourText =
    peakHour != null
      ? `sekitar jam ${String(peakHour).padStart(2, '0')}.00–${String((peakHour + 2) % 24).padStart(2, '0')}.00`
      : null;

  const bab2 = {
    id: 'busiest_time',
    title: 'Kapan paling ramai?',
    status: ordersCount > 0 ? 'good' : 'watch',
    status_label: STATUS_LABELS[ordersCount > 0 ? 'good' : 'watch'],
    headline:
      peakDay && peakDay.orders > 0
        ? `Paling ramai hari ${peakDay.day}${peakHourText ? `, ${peakHourText}` : ''}.`
        : 'Belum ada pola hari ramai pada periode ini.',
    explain: 'Menghitung total order per hari dalam sepekan agar jadwal piket staf pas dengan jam sibuk.',
    peak_hour_badge: peakHourText ? `Jam paling ramai: ${peakHourText}` : null,
    chart: { type: 'bar_days', items: daysSeries },
    advice:
      peakDay && peakDay.orders > 0
        ? `Siapkan staf yang cukup pada hari ${peakDay.day}${peakHourText ? ` (${peakHourText})` : ''}.`
        : 'Tidak ada yang perlu dilakukan.',
  };

  // Bab 3 — Apakah kita menepati janji? (garis ketepatan waktu mingguan + maks 3 layanan paling mepet/telat)
  const weeklyOnTime = all(
    `SELECT strftime('%Y-W%W', order_date) AS week,
            ROUND(AVG(CASE WHEN on_time IS NOT NULL THEN on_time * 100.0 END), 1) AS on_time_pct,
            COUNT(DISTINCT order_code) AS orders
       FROM analytics_fact
      WHERE ${whereSql}
      GROUP BY week
      ORDER BY week ASC`,
    ...params
  ).filter((w) => w.on_time_pct !== null);

  const lateServices = overview.turnaround
    .filter((t) => t.avg_actual_days != null)
    .sort((a, b) => (a.on_time_pct ?? 100) - (b.on_time_pct ?? 100))
    .slice(0, 3)
    .map((t) => ({
      service_name: t.service_name,
      avg_actual_days: t.avg_actual_days,
      avg_target_days: t.avg_target_days,
      on_time_pct: t.on_time_pct,
      note:
        t.avg_actual_days > t.avg_target_days
          ? `${t.service_name} rata-rata ${formatIdNumber(t.avg_actual_days, 1)} hari, janji ${t.avg_target_days} hari — sering lewat`
          : `${t.service_name} rata-rata ${formatIdNumber(t.avg_actual_days, 1)} hari, janji ${t.avg_target_days} hari — sesuai target`,
    }));

  const worstService = lateServices.find((s) => (s.on_time_pct ?? 100) < ANALYTICS_THRESHOLDS.onTimePct.good);
  const otDelta =
    overview.kpis.on_time_pct.prev != null && onTimePct != null
      ? Number((onTimePct - overview.kpis.on_time_pct.prev).toFixed(1))
      : null;
  const otDeltaPhrase =
    otDelta === null
      ? ''
      : Math.abs(otDelta) < 1
        ? ', hampir sama dengan periode lalu'
        : otDelta > 0
          ? `, naik ${formatIdNumber(otDelta, 1)} poin`
          : `, turun ${formatIdNumber(Math.abs(otDelta), 1)} poin`;

  const bab3 = {
    id: 'on_time_promise',
    title: 'Apakah kita menepati janji?',
    status: onTimeStatus,
    status_label: STATUS_LABELS[onTimeStatus],
    headline:
      onTimePct != null
        ? `${formatIdNumber(onTimePct, 1)}% sepatu selesai sesuai janji${otDeltaPhrase}.`
        : 'Belum ada data ketepatan waktu pada periode ini.',
    explain: 'Membandingkan persentase order selesai tepat waktu setiap minggu terhadap target 90%.',
    chart: { type: 'line_ontime', target_pct: ANALYTICS_THRESHOLDS.onTimePct.good, items: weeklyOnTime },
    tight_services: lateServices,
    advice: worstService
      ? `${worstService.service_name} sering mepet; pertimbangkan menambah janji selesai 1 hari atau tambah tenaga pada layanan ini.`
      : 'Tidak ada yang perlu dilakukan — ketepatan waktu terjaga baik.',
  };

  // Bab 4 — Yang perlu dikerjakan sekarang (4 kartu tindakan)
  const lateOrdersList = all(
    `SELECT DISTINCT order_code,
            order_status,
            due_date,
            service_name,
            COALESCE(staff_name, 'Belum ditugaskan') AS staff_name
       FROM analytics_fact
      WHERE source = ?
        AND order_status NOT IN ('DELIVERED','PICKED_UP','CANCELLED')
        AND due_date < ?
      ORDER BY due_date ASC
      LIMIT 15`,
    overview.source,
    snapshot.ref_date
  );

  const oldRackItems = (snapshot.rack?.oldest_items || []).filter((item) => (item.days_on_rack || 0) >= 7);
  const reworkPct = overview.quality?.rework_pct || 0;
  const reworkStatus = statusFromLowerBetter(reworkPct, ANALYTICS_THRESHOLDS.reworkPct);
  const rackPct = snapshot.rack?.occupancy_pct || 0;
  const rackStatus = rackPct >= ANALYTICS_THRESHOLDS.rackPct.bad
    ? 'bad'
    : rackPct >= ANALYTICS_THRESHOLDS.rackPct.watch
      ? 'watch'
      : 'good';

  const actionCards = [
    {
      id: 'late_orders',
      title: 'Lewat batas janji',
      value: lateNow,
      display: `${lateNow} order`,
      status: lateStatus,
      status_label: STATUS_LABELS[lateStatus],
      meaning: lateNow > 0 ? 'Order ini sudah lewat tanggal janji dan harus diprioritaskan.' : 'Tidak ada order aktif yang terlambat.',
      action_label: lateNow > 0 ? 'Lihat daftar' : 'Aman',
      route: '/app/orders',
      items: lateOrdersList,
    },
    {
      id: 'old_rack',
      title: 'Sepatu lama di rak (> 7 hari)',
      value: oldRackItems.length,
      display: `${oldRackItems.length} pasang`,
      status: oldRackItems.length === 0 ? 'good' : oldRackItems.length <= 3 ? 'watch' : 'bad',
      status_label: STATUS_LABELS[oldRackItems.length === 0 ? 'good' : oldRackItems.length <= 3 ? 'watch' : 'bad'],
      meaning: oldRackItems.length > 0 ? 'Sepatu sudah siap tetapi belum diambil pelanggan — hubungi pemiliknya.' : 'Semua sepatu di rak masih baru selesai.',
      action_label: oldRackItems.length > 0 ? 'Lihat daftar' : 'Aman',
      route: '/app/barang',
      items: oldRackItems,
    },
    {
      id: 'rework_rate',
      title: 'Dicuci ulang karena belum bersih',
      value: reworkPct,
      display: `${formatIdNumber(reworkPct, 1)}%`,
      status: reworkStatus,
      status_label: STATUS_LABELS[reworkStatus],
      meaning:
        reworkStatus === 'good'
          ? 'Tingkat cuci ulang masih rendah dan terkendali.'
          : 'Cukup banyak sepatu perlu cuci ulang — periksa standar kebersihan.',
      action_label: reworkStatus === 'good' ? 'Aman' : 'Periksa produksi',
      route: '/app/produksi',
      items: [],
    },
    {
      id: 'rack_capacity',
      title: 'Rak terisi',
      value: rackPct,
      display: `${snapshot.rack.occupied} / ${snapshot.rack.capacity}`,
      status: rackStatus,
      status_label: STATUS_LABELS[rackStatus],
      meaning:
        rackStatus === 'bad'
          ? 'Rak hampir penuh (≥ 90%) — segera antar atau hubungi pelanggan.'
          : 'Kapasitas rak penyimpanan masih cukup longgar.',
      action_label: rackStatus === 'good' ? 'Aman' : 'Lihat daftar',
      route: '/app/barang',
      items: snapshot.rack?.oldest_items || [],
    },
  ];

  const bab4 = {
    id: 'action_now',
    title: 'Yang perlu dikerjakan sekarang',
    status: lateStatus === 'bad' || rackStatus === 'bad' ? 'bad' : lateStatus === 'watch' || reworkStatus !== 'good' ? 'watch' : 'good',
    status_label: STATUS_LABELS[lateStatus === 'bad' || rackStatus === 'bad' ? 'bad' : lateStatus === 'watch' || reworkStatus !== 'good' ? 'watch' : 'good'],
    headline:
      lateNow > 0 || oldRackItems.length > 0
        ? `Ada ${lateNow} order lewat batas janji dan ${oldRackItems.length} sepatu lama di rak yang perlu ditindaklanjuti.`
        : 'Operasional hari ini aman dan terkendali.',
    explain: 'Daftar hal mendesak yang perlu dicek kasir dan tim cuci hari ini.',
    actions: actionCards,
    advice:
      lateNow > 0
        ? 'Selesaikan dulu order yang lewat batas janji dan kabari pelanggan.'
        : 'Tidak ada yang perlu dilakukan.',
  };

  const chapters = [bab1, bab2, bab3, bab4];

  // Bab 5 — Pelanggan & pemasukan (HANYA untuk backoffice/admin)
  if (includeMoneyAndReviews && overview.money && overview.reviews) {
    const weeklyRevenue = all(
      `SELECT strftime('%Y-W%W', order_date) AS week,
              COALESCE(SUM(line_value), 0) AS value,
              COUNT(DISTINCT order_code) AS orders
         FROM analytics_fact
        WHERE ${whereSql}
        GROUP BY week
        ORDER BY week ASC`,
      ...params
    );

    const revVal = overview.money.service_value.value || 0;
    const revChange = describeChange(overview.money.service_value.pct_change);
    const repeatPct = overview.money.repeat_pct.value || 0;
    const repeatRatioText = `${Math.round(repeatPct / 10)} dari 10 pelanggan kembali lagi`;
    const avgRating = overview.reviews.avg_rating.value;
    const ratingStatus = statusFromHigherBetter(avgRating, ANALYTICS_THRESHOLDS.rating);
    const topDispute = (overview.reviews.disputes || [])[0];

    const revHeadline =
      ordersCount === 0
        ? 'Belum ada pemasukan tercatat pada periode ini.'
        : `Perkiraan pemasukan ${formatShortRupiah(revVal)}${revChange ? ` (${revChange})` : ''}; ${repeatRatioText}.`;

    chapters.push({
      id: 'customers_money',
      title: 'Pelanggan & pemasukan',
      status: ordersCount === 0 ? 'watch' : ratingStatus,
      status_label: STATUS_LABELS[ordersCount === 0 ? 'watch' : ratingStatus],
      headline: revHeadline,
      explain: 'Menunjukkan tren perkiraan pemasukan mingguan, tingkat pelanggan kembali, dan kepuasan pelanggan.',
      chart: { type: 'bar_revenue', items: weeklyRevenue },
      rating_badge:
        avgRating != null
          ? `${formatIdNumber(avgRating, 1)}/5 dari ${overview.reviews.review_count} ulasan`
          : 'Belum ada ulasan',
      top_dispute_text: topDispute
        ? `Keluhan terbanyak: ${topDispute.category} (${topDispute.count} kasus).`
        : 'Tidak ada keluhan tercatat pada periode ini.',
      disclaimer: 'Angka ini perkiraan, bukan laporan keuangan.',
      advice:
        ratingStatus === 'bad' || topDispute
          ? 'Evaluasi keluhan terbanyak dan hubungi pelanggan yang memberi nilai rendah.'
          : 'Tidak ada yang perlu dilakukan — kepuasan pelanggan terjaga.',
    });
  }

  return {
    source: overview.source,
    is_demo: overview.is_demo,
    period: { from, to },
    previous_period: prev,
    summary,
    cards,
    chapters,
  };
}

module.exports = {
  ANALYTICS_THRESHOLDS,
  STATUS_LABELS,
  getStory,
  formatShortRupiah,
  describeChange,
  statusFromHigherBetter,
  statusFromLowerBetter,
};
