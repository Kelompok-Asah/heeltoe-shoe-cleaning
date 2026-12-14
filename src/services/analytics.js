'use strict';
// Layanan analitik bisnis: query berparameter atas analytics_fact, ETL live, validasi & impor CSV.

const { all, get, run, tx, getSetting, setSetting } = require('../db');
const { bad } = require('../lib/util');
const { toCsv } = require('../lib/csv');

const VALID_SOURCES = new Set(['live', 'upload', 'dummy']);
const VALID_GRAINS = {
  day: 'order_date',
  week: "strftime('%Y-W%W', order_date)",
  month: 'substr(order_date, 1, 7)',
};

const KNOWN_SERVICES = new Set([
  'Fast Clean', 'Deep Clean', 'Premium Treatment', 'Unyellowing',
  'Repaint', 'Reglue', 'Water Repellent', 'Kids Shoes Clean',
]);

const ORDER_STATUSES = new Set([
  'BOOKED', 'RECEIVED', 'WASHING', 'QC', 'READY', 'DELIVERING', 'DELIVERED', 'PICKED_UP', 'CANCELLED',
]);
const FINAL_STATUSES = new Set(['DELIVERED', 'PICKED_UP', 'CANCELLED']);
const CHANNELS = new Set(['COUNTER', 'WEB']);
const RETURN_METHODS = new Set(['STORE', 'DELIVERY']);
const PAYMENT_METHODS = new Set(['CASH', 'QRIS']);
const QC_RESULTS = new Set(['PASS', 'FAIL']);
const DISPUTE_CATS = new Set(['DAMAGE', 'LOST', 'QUALITY', 'LATE', 'PAYMENT', 'OTHER']);
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const FACT_COLUMNS = [
  'order_code', 'line_no', 'order_date', 'order_hour', 'due_date', 'done_date', 'pickup_date',
  'order_status', 'channel', 'return_method', 'payment_method', 'customer_code', 'is_repeat',
  'service_name', 'qty', 'unit_price', 'line_value', 'target_days', 'actual_days', 'on_time',
  'staff_name', 'task_status', 'qc_result', 'rework', 'rack_location',
  'rating', 'sentiment', 'dispute_category',
];

const LIVE_TTL_MS = 5 * 60 * 1000;
const RACK_CAPACITY = 45;

function shiftIsoDate(isoDate, deltaDays) {
  const [y, m, d] = isoDate.split('-').map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays));
  return dt.toISOString().slice(0, 10);
}

function diffDaysInclusive(fromDate, toDate) {
  const a = Date.parse(`${fromDate}T00:00:00Z`);
  const b = Date.parse(`${toDate}T00:00:00Z`);
  return Math.max(1, Math.round((b - a) / 86400000) + 1);
}

function parseListFilter(raw) {
  if (!raw) return [];
  return String(raw)
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 30);
}

function resolveSource(requested) {
  if (requested) {
    const s = String(requested).trim().toLowerCase();
    if (!VALID_SOURCES.has(s)) throw bad('Sumber data tidak valid (pilih live, upload, atau dummy)');
    return s;
  }
  const counts = all('SELECT source, COUNT(*) AS cnt FROM analytics_fact GROUP BY source');
  const map = Object.fromEntries(counts.map((c) => [c.source, c.cnt]));
  if (map.live > 0) return 'live';
  if (map.dummy > 0) return 'dummy';
  if (map.upload > 0) return 'upload';
  return 'dummy';
}

function ensureFreshLiveIfNeeded(source) {
  if (source !== 'live') return;
  const last = Number(getSetting('analytics.live_rebuilt_at', '0') || 0);
  if (!last || Date.now() - last > LIVE_TTL_MS) {
    rebuildLive();
  }
}

function rebuildLive() {
  const count = tx(() => {
    run("DELETE FROM analytics_fact WHERE source = 'live'");

    // Ambil seluruh item order dari tabel operasional nyata.
    const rows = all(`
      SELECT
        o.id AS order_id,
        o.code AS order_code,
        o.customer_id,
        c.created_at AS customer_created_at,
        o.status AS order_status,
        o.source AS channel,
        o.return_method,
        o.due_date,
        o.created_at,
        o.updated_at,
        oi.id AS item_id,
        oi.service_name,
        oi.qty,
        oi.price AS unit_price,
        COALESCE(s.duration_days, 3) AS target_days,
        (SELECT p.method FROM payments p
          WHERE p.order_id = o.id AND p.status = 'PAID' AND p.method IN ('CASH','QRIS')
          ORDER BY p.id ASC LIMIT 1) AS payment_method,
        (SELECT COUNT(*) FROM orders o2
          WHERE o2.customer_id = o.customer_id
            AND (o2.created_at < o.created_at OR (o2.created_at = o.created_at AND o2.id < o.id))
            AND o2.status <> 'CANCELLED') AS prev_orders,
        (SELECT u.name FROM order_tasks ot
          JOIN users u ON u.id = ot.assigned_to
          WHERE ot.order_id = o.id AND ot.service_id = oi.service_id
          ORDER BY ot.id ASC LIMIT 1) AS staff_name,
        (SELECT ot.status FROM order_tasks ot
          WHERE ot.order_id = o.id AND ot.service_id = oi.service_id
          ORDER BY ot.id ASC LIMIT 1) AS task_status,
        (SELECT tr.result FROM order_tasks ot
          JOIN task_reviews tr ON tr.task_id = ot.id
          WHERE ot.order_id = o.id AND ot.service_id = oi.service_id
          ORDER BY tr.id DESC LIMIT 1) AS qc_result,
        (SELECT COUNT(*) FROM order_tasks ot
          JOIN task_reviews tr ON tr.task_id = ot.id
          WHERE ot.order_id = o.id AND ot.service_id = oi.service_id AND tr.result = 'FAIL') AS fail_count,
        (SELECT ou.rack_location FROM order_units ou
          WHERE ou.order_id = o.id AND ou.rack_location IS NOT NULL AND ou.rack_location <> ''
          ORDER BY ou.id ASC LIMIT 1) AS rack_location,
        (SELECT cr.rating FROM customer_reviews cr WHERE cr.order_id = o.id LIMIT 1) AS rating,
        (SELECT cr.sentiment FROM customer_reviews cr WHERE cr.order_id = o.id LIMIT 1) AS sentiment,
        (SELECT d.category FROM disputes d WHERE d.order_id = o.id ORDER BY d.id DESC LIMIT 1) AS dispute_category
      FROM orders o
      JOIN customers c ON c.id = o.customer_id
      JOIN order_items oi ON oi.order_id = o.id
      LEFT JOIN services s ON s.id = oi.service_id
      ORDER BY o.id ASC, oi.id ASC
    `);

    const lineCounter = new Map();
    const insertSql = `
      INSERT INTO analytics_fact (
        source, order_code, line_no, order_date, order_hour, due_date, done_date, pickup_date,
        order_status, channel, return_method, payment_method, customer_code, is_repeat,
        service_name, qty, unit_price, line_value, target_days, actual_days, on_time,
        staff_name, task_status, qc_result, rework, rack_location,
        rating, sentiment, dispute_category
      ) VALUES (
        'live', ?, ?, ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?,
        ?, ?, ?
      )
    `;

    for (const r of rows) {
      const lineNo = (lineCounter.get(r.order_code) || 0) + 1;
      lineCounter.set(r.order_code, lineNo);

      const createdStr = String(r.created_at || '');
      const orderDate = createdStr.slice(0, 10) || new Date().toISOString().slice(0, 10);
      const hourPart = Number(createdStr.slice(11, 13));
      const orderHour = Number.isInteger(hourPart) && hourPart >= 0 && hourPart <= 23 ? hourPart : null;
      const dueDate = r.due_date ? String(r.due_date).slice(0, 10) : null;

      const isFinal = FINAL_STATUSES.has(r.order_status);
      const isCancelled = r.order_status === 'CANCELLED';
      const doneDate = isFinal && !isCancelled && r.updated_at ? String(r.updated_at).slice(0, 10) : null;
      const pickupDate = r.order_status === 'PICKED_UP' && r.updated_at ? String(r.updated_at).slice(0, 10) : null;

      let actualDays = null;
      let onTime = null;
      if (doneDate && orderDate) {
        actualDays = Math.max(1, diffDaysInclusive(orderDate, doneDate) - 1 || 1);
        onTime = actualDays <= Number(r.target_days || 3) ? 1 : 0;
      }

      const customerCode = `C${String(r.customer_id).padStart(4, '0')}`;
      const qty = Math.max(1, Number(r.qty) || 1);
      const unitPrice = Math.max(0, Number(r.unit_price) || 0);
      const lineValue = qty * unitPrice;

      run(
        insertSql,
        r.order_code,
        lineNo,
        orderDate,
        orderHour,
        dueDate,
        doneDate,
        pickupDate,
        r.order_status,
        CHANNELS.has(r.channel) ? r.channel : 'COUNTER',
        RETURN_METHODS.has(r.return_method) ? r.return_method : 'STORE',
        PAYMENT_METHODS.has(r.payment_method) ? r.payment_method : null,
        customerCode,
        r.prev_orders > 0 ? 1 : 0,
        r.service_name,
        qty,
        unitPrice,
        lineValue,
        Number(r.target_days || 3),
        actualDays,
        onTime,
        r.staff_name || null,
        r.task_status || null,
        QC_RESULTS.has(r.qc_result) ? r.qc_result : null,
        r.fail_count > 0 ? 1 : 0,
        r.rack_location || null,
        lineNo === 1 && r.rating ? Number(r.rating) : null,
        lineNo === 1 && r.sentiment ? String(r.sentiment) : null,
        lineNo === 1 && DISPUTE_CATS.has(r.dispute_category) ? r.dispute_category : null
      );
    }

    setSetting('analytics.live_rebuilt_at', String(Date.now()));
    return rows.length;
  });

  return { rows: count, rebuilt_at: new Date().toISOString() };
}

function getMeta(requestedSource) {
  const sourceStats = all(`
    SELECT source,
           COUNT(*) AS rows,
           COUNT(DISTINCT order_code) AS orders,
           MIN(order_date) AS min_date,
           MAX(order_date) AS max_date
      FROM analytics_fact
     GROUP BY source
  `);

  const liveRebuiltAt = getSetting('analytics.live_rebuilt_at', null);
  const uploadUpdatedAt = getSetting('analytics.upload_updated_at', null);
  const dummyUpdatedAt = getSetting('analytics.dummy_updated_at', null);

  const bySource = Object.fromEntries(sourceStats.map((s) => [s.source, s]));
  const sources = ['live', 'upload', 'dummy'].map((name) => {
    const s = bySource[name];
    let lastUpdated = null;
    if (name === 'live' && liveRebuiltAt) lastUpdated = new Date(Number(liveRebuiltAt)).toISOString();
    if (name === 'upload') lastUpdated = uploadUpdatedAt;
    if (name === 'dummy') lastUpdated = dummyUpdatedAt;
    return {
      source: name,
      rows: s ? s.rows : 0,
      orders: s ? s.orders : 0,
      min_date: s ? s.min_date : null,
      max_date: s ? s.max_date : null,
      last_updated: lastUpdated,
    };
  });

  const activeSource = resolveSource(requestedSource);
  const services = all(
    'SELECT DISTINCT service_name FROM analytics_fact WHERE source = ? ORDER BY service_name',
    activeSource
  ).map((r) => r.service_name);
  const staffs = all(
    "SELECT DISTINCT staff_name FROM analytics_fact WHERE source = ? AND staff_name IS NOT NULL AND staff_name <> '' ORDER BY staff_name",
    activeSource
  ).map((r) => r.staff_name);

  return {
    active_source: activeSource,
    sources,
    filters: {
      services,
      staffs,
      channels: ['COUNTER', 'WEB'],
      statuses: Array.from(ORDER_STATUSES),
    },
  };
}

function buildWhereClause({ source, from, to, service, channel, staff, status }) {
  const clauses = ['source = ?'];
  const params = [source];

  if (from) {
    clauses.push('order_date >= ?');
    params.push(from);
  }
  if (to) {
    clauses.push('order_date <= ?');
    params.push(to);
  }

  const addIn = (col, list) => {
    if (!list.length) return;
    clauses.push(`${col} IN (${list.map(() => '?').join(',')})`);
    params.push(...list);
  };

  addIn('service_name', parseListFilter(service));
  addIn('channel', parseListFilter(channel));
  addIn('staff_name', parseListFilter(staff));
  addIn('order_status', parseListFilter(status));

  return { whereSql: clauses.join(' AND '), params };
}

function queryKpis(whereSql, params, refDate) {
  const row = get(
    `SELECT
       COUNT(DISTINCT order_code) AS orders,
       COALESCE(SUM(qty), 0) AS pairs,
       AVG(CASE WHEN on_time IS NOT NULL THEN on_time * 100.0 END) AS on_time_pct,
       AVG(CASE WHEN actual_days IS NOT NULL THEN actual_days * 1.0 END) AS avg_actual_days,
       AVG(target_days * 1.0) AS avg_target_days,
       COUNT(DISTINCT CASE WHEN order_status NOT IN ('DELIVERED','PICKED_UP','CANCELLED') AND due_date < ? THEN order_code END) AS late_now,
       COALESCE(SUM(line_value), 0) AS service_value,
       COUNT(DISTINCT CASE WHEN is_repeat = 1 THEN order_code END) AS repeat_orders,
       AVG(CASE WHEN line_no = 1 AND rating IS NOT NULL THEN rating * 1.0 END) AS avg_rating,
       COUNT(CASE WHEN line_no = 1 AND rating IS NOT NULL THEN 1 END) AS review_count,
       COUNT(CASE WHEN line_no = 1 AND dispute_category IS NOT NULL THEN 1 END) AS dispute_count
     FROM analytics_fact
     WHERE ${whereSql}`,
    refDate,
    ...params
  );

  const orders = row?.orders || 0;
  const serviceValue = row?.service_value || 0;
  return {
    orders,
    pairs: row?.pairs || 0,
    on_time_pct: row?.on_time_pct != null ? Number(row.on_time_pct.toFixed(1)) : null,
    avg_actual_days: row?.avg_actual_days != null ? Number(row.avg_actual_days.toFixed(2)) : null,
    avg_target_days: row?.avg_target_days != null ? Number(row.avg_target_days.toFixed(2)) : null,
    late_now: row?.late_now || 0,
    service_value: serviceValue,
    avg_order_value: orders > 0 ? Math.round(serviceValue / orders) : 0,
    repeat_pct: orders > 0 ? Number((((row?.repeat_orders || 0) / orders) * 100).toFixed(1)) : 0,
    avg_rating: row?.avg_rating != null ? Number(row.avg_rating.toFixed(2)) : null,
    review_count: row?.review_count || 0,
    dispute_count: row?.dispute_count || 0,
  };
}

function pctChange(curr, prev) {
  if (curr === null || prev === null || prev === undefined) return null;
  if (prev === 0) return curr === 0 ? 0 : null;
  return Number((((curr - prev) / prev) * 100).toFixed(1));
}

function getOverview(query = {}, { includeMoneyAndReviews = false } = {}) {
  const source = resolveSource(query.source);
  ensureFreshLiveIfNeeded(source);

  const bounds = get(
    'SELECT MIN(order_date) AS min_date, MAX(order_date) AS max_date FROM analytics_fact WHERE source = ?',
    source
  );
  const maxDate = bounds?.max_date || new Date().toISOString().slice(0, 10);

  const to = query.to && DATE_RE.test(query.to) ? query.to : maxDate;
  const from = query.from && DATE_RE.test(query.from) ? query.from : shiftIsoDate(to, -29);
  if (from > to) throw bad('Tanggal awal tidak boleh lebih besar dari tanggal akhir');

  const grainKey = VALID_GRAINS[query.grain] ? query.grain : 'day';
  const grainExpr = VALID_GRAINS[grainKey];

  const baseFilter = {
    source,
    from,
    to,
    service: query.service,
    channel: query.channel,
    staff: query.staff,
    status: query.status,
  };
  const { whereSql, params } = buildWhereClause(baseFilter);
  const currKpis = queryKpis(whereSql, params, maxDate);

  let prevKpis = null;
  let prevRange = null;
  if (String(query.compare) === '1') {
    const len = diffDaysInclusive(from, to);
    const prevTo = shiftIsoDate(from, -1);
    const prevFrom = shiftIsoDate(prevTo, -(len - 1));
    prevRange = { from: prevFrom, to: prevTo };
    const prevBuilt = buildWhereClause({ ...baseFilter, from: prevFrom, to: prevTo });
    prevKpis = queryKpis(prevBuilt.whereSql, prevBuilt.params, maxDate);
  }

  const trendRows = all(
    `SELECT ${grainExpr} AS period,
            COUNT(DISTINCT order_code) AS orders,
            COALESCE(SUM(qty), 0) AS pairs,
            COALESCE(SUM(line_value), 0) AS value
       FROM analytics_fact
      WHERE ${whereSql}
      GROUP BY period
      ORDER BY period ASC`,
    ...params
  );

  const mixRows = all(
    `SELECT service_name,
            COUNT(DISTINCT order_code) AS orders,
            COALESCE(SUM(qty), 0) AS pairs,
            COALESCE(SUM(line_value), 0) AS value
       FROM analytics_fact
      WHERE ${whereSql}
      GROUP BY service_name
      ORDER BY pairs DESC, service_name ASC`,
    ...params
  );

  const workload = all(
    `SELECT COALESCE(staff_name, 'Belum ditugaskan') AS staff_name,
            SUM(CASE WHEN task_status = 'PENDING' THEN 1 ELSE 0 END) AS pending,
            SUM(CASE WHEN task_status = 'IN_PROGRESS' THEN 1 ELSE 0 END) AS in_progress,
            SUM(CASE WHEN task_status = 'WAITING_QC' THEN 1 ELSE 0 END) AS waiting_qc,
            SUM(CASE WHEN task_status = 'COMPLETED' THEN 1 ELSE 0 END) AS completed,
            COUNT(*) AS total,
            ROUND(AVG(CASE WHEN on_time IS NOT NULL THEN on_time * 100.0 END), 1) AS on_time_pct
       FROM analytics_fact
      WHERE ${whereSql}
      GROUP BY COALESCE(staff_name, 'Belum ditugaskan')
      ORDER BY total DESC`,
    ...params
  );

  const turnaround = all(
    `SELECT service_name,
            ROUND(AVG(CASE WHEN actual_days IS NOT NULL THEN actual_days * 1.0 END), 2) AS avg_actual_days,
            ROUND(AVG(target_days * 1.0), 2) AS avg_target_days,
            ROUND(AVG(CASE WHEN on_time IS NOT NULL THEN on_time * 100.0 END), 1) AS on_time_pct,
            COUNT(*) AS total_lines
       FROM analytics_fact
      WHERE ${whereSql}
      GROUP BY service_name
      ORDER BY total_lines DESC`,
    ...params
  );

  const heatmap = all(
    `SELECT CAST(strftime('%w', order_date) AS INTEGER) AS dow,
            order_hour AS hour,
            COUNT(DISTINCT order_code) AS orders
       FROM analytics_fact
      WHERE ${whereSql} AND order_hour IS NOT NULL
      GROUP BY dow, hour
      ORDER BY dow ASC, hour ASC`,
    ...params
  );

  const qcRow = get(
    `SELECT COUNT(CASE WHEN qc_result IS NOT NULL THEN 1 END) AS total_qc,
            COUNT(CASE WHEN qc_result = 'FAIL' THEN 1 END) AS qc_fail,
            SUM(rework) AS rework_count,
            COUNT(*) AS total_lines
       FROM analytics_fact
      WHERE ${whereSql}`,
    ...params
  );

  const quality = {
    total_qc: qcRow?.total_qc || 0,
    qc_fail: qcRow?.qc_fail || 0,
    qc_fail_pct: qcRow?.total_qc ? Number(((qcRow.qc_fail / qcRow.total_qc) * 100).toFixed(1)) : 0,
    rework_count: qcRow?.rework_count || 0,
    rework_pct: qcRow?.total_lines ? Number(((qcRow.rework_count / qcRow.total_lines) * 100).toFixed(1)) : 0,
  };

  // Bangun respons KPI operasional (selalu tersedia untuk frontoffice & backoffice).
  const kpis = {
    orders: {
      value: currKpis.orders,
      prev: prevKpis ? prevKpis.orders : null,
      pct_change: prevKpis ? pctChange(currKpis.orders, prevKpis.orders) : null,
    },
    pairs: {
      value: currKpis.pairs,
      prev: prevKpis ? prevKpis.pairs : null,
      pct_change: prevKpis ? pctChange(currKpis.pairs, prevKpis.pairs) : null,
    },
    on_time_pct: {
      value: currKpis.on_time_pct,
      prev: prevKpis ? prevKpis.on_time_pct : null,
      pct_change: prevKpis ? pctChange(currKpis.on_time_pct, prevKpis.on_time_pct) : null,
    },
    avg_actual_days: {
      value: currKpis.avg_actual_days,
      prev: prevKpis ? prevKpis.avg_actual_days : null,
      pct_change: prevKpis ? pctChange(currKpis.avg_actual_days, prevKpis.avg_actual_days) : null,
    },
    avg_target_days: {
      value: currKpis.avg_target_days,
      prev: prevKpis ? prevKpis.avg_target_days : null,
      pct_change: prevKpis ? pctChange(currKpis.avg_target_days, prevKpis.avg_target_days) : null,
    },
    late_now: {
      value: currKpis.late_now,
      prev: prevKpis ? prevKpis.late_now : null,
      pct_change: prevKpis ? pctChange(currKpis.late_now, prevKpis.late_now) : null,
    },
  };

  const result = {
    source,
    is_demo: source === 'dummy',
    range: { from, to, grain: grainKey, prev: prevRange },
    kpis,
    trend: trendRows.map((t) => (includeMoneyAndReviews ? t : { period: t.period, orders: t.orders, pairs: t.pairs })),
    service_mix: mixRows.map((m) => (includeMoneyAndReviews ? m : { service_name: m.service_name, orders: m.orders, pairs: m.pairs })),
    workload,
    turnaround,
    heatmap,
    quality,
  };

  // Blok uang, repeat, rating, sentimen, dan dispute HANYA untuk backoffice/admin.
  if (includeMoneyAndReviews) {
    const sentiments = all(
      `SELECT COALESCE(sentiment, 'Belum dianalisis') AS sentiment,
              COUNT(*) AS count
         FROM analytics_fact
        WHERE ${whereSql} AND line_no = 1 AND rating IS NOT NULL
        GROUP BY sentiment
        ORDER BY count DESC`,
      ...params
    );

    const disputes = all(
      `SELECT dispute_category AS category,
              COUNT(*) AS count
         FROM analytics_fact
        WHERE ${whereSql} AND line_no = 1 AND dispute_category IS NOT NULL
        GROUP BY dispute_category
        ORDER BY count DESC`,
      ...params
    );

    result.money = {
      service_value: {
        value: currKpis.service_value,
        prev: prevKpis ? prevKpis.service_value : null,
        pct_change: prevKpis ? pctChange(currKpis.service_value, prevKpis.service_value) : null,
      },
      avg_order_value: {
        value: currKpis.avg_order_value,
        prev: prevKpis ? prevKpis.avg_order_value : null,
        pct_change: prevKpis ? pctChange(currKpis.avg_order_value, prevKpis.avg_order_value) : null,
      },
      repeat_pct: {
        value: currKpis.repeat_pct,
        prev: prevKpis ? prevKpis.repeat_pct : null,
        pct_change: prevKpis ? pctChange(currKpis.repeat_pct, prevKpis.repeat_pct) : null,
      },
    };

    result.reviews = {
      avg_rating: {
        value: currKpis.avg_rating,
        prev: prevKpis ? prevKpis.avg_rating : null,
        pct_change: prevKpis ? pctChange(currKpis.avg_rating, prevKpis.avg_rating) : null,
      },
      review_count: currKpis.review_count,
      dispute_count: currKpis.dispute_count,
      sentiments,
      disputes,
    };
  }

  return result;
}

function getSnapshot(requestedSource) {
  const source = resolveSource(requestedSource);
  ensureFreshLiveIfNeeded(source);

  const refRow = get('SELECT MAX(order_date) AS ref_date FROM analytics_fact WHERE source = ?', source);
  const refDate = refRow?.ref_date || new Date().toISOString().slice(0, 10);

  const byStatus = all(
    `SELECT order_status AS status,
            COUNT(DISTINCT order_code) AS orders,
            COALESCE(SUM(qty), 0) AS pairs
       FROM analytics_fact
      WHERE source = ? AND order_status NOT IN ('DELIVERED','PICKED_UP','CANCELLED')
      GROUP BY order_status
      ORDER BY orders DESC`,
    source
  );

  const dueRow = get(
    `SELECT COUNT(DISTINCT CASE WHEN due_date = ? THEN order_code END) AS due_today,
            COUNT(DISTINCT CASE WHEN due_date < ? THEN order_code END) AS late_now
       FROM analytics_fact
      WHERE source = ? AND order_status NOT IN ('DELIVERED','PICKED_UP','CANCELLED')`,
    refDate,
    refDate,
    source
  );

  const occupied = get(
    `SELECT COUNT(DISTINCT rack_location) AS cnt
       FROM analytics_fact
      WHERE source = ? AND order_status = 'READY' AND rack_location IS NOT NULL AND rack_location <> ''`,
    source
  )?.cnt || 0;

  const oldestRackItems = all(
    `SELECT order_code,
            line_no,
            service_name,
            rack_location,
            order_date,
            done_date,
            CAST(julianday(?) - julianday(COALESCE(done_date, order_date)) AS INTEGER) AS days_on_rack
       FROM analytics_fact
      WHERE source = ? AND order_status = 'READY' AND rack_location IS NOT NULL AND rack_location <> ''
      ORDER BY COALESCE(done_date, order_date) ASC, order_code ASC
      LIMIT 10`,
    refDate,
    source
  );

  return {
    source,
    ref_date: refDate,
    by_status: byStatus,
    due_today: dueRow?.due_today || 0,
    late_now: dueRow?.late_now || 0,
    rack: {
      occupied,
      capacity: RACK_CAPACITY,
      occupancy_pct: Number(((occupied / RACK_CAPACITY) * 100).toFixed(1)),
      oldest_items: oldestRackItems,
    },
  };
}

function getKnownServiceSet() {
  const dbNames = all('SELECT name FROM services').map((r) => r.name);
  return new Set([...KNOWN_SERVICES, ...dbNames]);
}

function parseUploadRow(raw, rowNum, knownServices) {
  if (!raw || typeof raw !== 'object') {
    return { error: `Baris ${rowNum}: format baris tidak valid` };
  }
  const order_code = String(raw.order_code ?? '').trim();
  if (!order_code) return { error: `Baris ${rowNum}: order_code wajib diisi` };

  const line_no = Number(raw.line_no);
  if (!Number.isInteger(line_no) || line_no < 1) {
    return { error: `Baris ${rowNum}: line_no harus bilangan bulat >= 1` };
  }

  const order_date = String(raw.order_date ?? '').trim();
  if (!DATE_RE.test(order_date)) {
    return { error: `Baris ${rowNum}: order_date harus berformat YYYY-MM-DD` };
  }

  const optDate = (val, label) => {
    const s = String(val ?? '').trim();
    if (!s) return null;
    if (!DATE_RE.test(s)) throw new Error(`${label} harus berformat YYYY-MM-DD`);
    return s;
  };
  const optInt = (val, label) => {
    const s = String(val ?? '').trim();
    if (!s) return null;
    const n = Number(s);
    if (!Number.isInteger(n)) throw new Error(`${label} harus bilangan bulat`);
    return n;
  };

  try {
    const order_hour = optInt(raw.order_hour, 'order_hour');
    if (order_hour !== null && (order_hour < 0 || order_hour > 23)) {
      return { error: `Baris ${rowNum}: order_hour harus 0-23` };
    }
    const due_date = optDate(raw.due_date, 'due_date');
    const done_date = optDate(raw.done_date, 'done_date');
    const pickup_date = optDate(raw.pickup_date, 'pickup_date');

    const order_status = String(raw.order_status ?? '').trim();
    if (!ORDER_STATUSES.has(order_status)) {
      return { error: `Baris ${rowNum}: order_status tidak valid (${order_status})` };
    }

    const channel = String(raw.channel ?? '').trim();
    if (!CHANNELS.has(channel)) {
      return { error: `Baris ${rowNum}: channel harus COUNTER atau WEB` };
    }

    const return_method = String(raw.return_method ?? '').trim();
    if (!RETURN_METHODS.has(return_method)) {
      return { error: `Baris ${rowNum}: return_method harus STORE atau DELIVERY` };
    }

    const payment_method = String(raw.payment_method ?? '').trim() || null;
    if (payment_method && !PAYMENT_METHODS.has(payment_method)) {
      return { error: `Baris ${rowNum}: payment_method harus CASH atau QRIS` };
    }

    const customer_code = String(raw.customer_code ?? '').trim();
    if (!customer_code) return { error: `Baris ${rowNum}: customer_code wajib diisi` };

    const is_repeat = Number(String(raw.is_repeat ?? '').trim() === '' ? 0 : raw.is_repeat);
    if (is_repeat !== 0 && is_repeat !== 1) {
      return { error: `Baris ${rowNum}: is_repeat harus 0 atau 1` };
    }

    const service_name = String(raw.service_name ?? '').trim();
    if (!knownServices.has(service_name)) {
      return { error: `Baris ${rowNum}: service_name tidak dikenal (${service_name})` };
    }

    const qty = Number(raw.qty);
    const unit_price = Number(raw.unit_price);
    const line_value = Number(raw.line_value);
    if (!Number.isInteger(qty) || qty <= 0) return { error: `Baris ${rowNum}: qty harus > 0` };
    if (!Number.isInteger(unit_price) || unit_price < 0) return { error: `Baris ${rowNum}: unit_price tidak valid` };
    if (!Number.isInteger(line_value) || line_value !== qty * unit_price) {
      return { error: `Baris ${rowNum}: line_value (${raw.line_value}) tidak sama dengan qty * unit_price (${qty * unit_price})` };
    }

    const target_days = Number(raw.target_days);
    if (!Number.isInteger(target_days) || target_days < 0) {
      return { error: `Baris ${rowNum}: target_days tidak valid` };
    }

    const actual_days = optInt(raw.actual_days, 'actual_days');
    const on_time = optInt(raw.on_time, 'on_time');
    if (on_time !== null && on_time !== 0 && on_time !== 1) {
      return { error: `Baris ${rowNum}: on_time harus 0, 1, atau kosong` };
    }

    const staff_name = String(raw.staff_name ?? '').trim() || null;
    const task_status = String(raw.task_status ?? '').trim() || null;
    const qc_result = String(raw.qc_result ?? '').trim() || null;
    if (qc_result && !QC_RESULTS.has(qc_result)) {
      return { error: `Baris ${rowNum}: qc_result harus PASS atau FAIL` };
    }

    const rework = optInt(raw.rework, 'rework') ?? 0;
    const rack_location = String(raw.rack_location ?? '').trim() || null;
    const rating = optInt(raw.rating, 'rating');
    if (rating !== null && (rating < 1 || rating > 5)) {
      return { error: `Baris ${rowNum}: rating harus 1-5` };
    }

    const sentiment = String(raw.sentiment ?? '').trim() || null;
    const dispute_category = String(raw.dispute_category ?? '').trim() || null;
    if (dispute_category && !DISPUTE_CATS.has(dispute_category)) {
      return { error: `Baris ${rowNum}: dispute_category tidak valid (${dispute_category})` };
    }

    return {
      row: {
        order_code, line_no, order_date, order_hour, due_date, done_date, pickup_date,
        order_status, channel, return_method, payment_method, customer_code, is_repeat,
        service_name, qty, unit_price, line_value, target_days, actual_days, on_time,
        staff_name, task_status, qc_result, rework, rack_location,
        rating, sentiment, dispute_category,
      },
    };
  } catch (err) {
    return { error: `Baris ${rowNum}: ${err.message}` };
  }
}

function validateUploadRows(rows) {
  if (!Array.isArray(rows)) throw bad('rows harus berupa array');
  if (rows.length === 0) throw bad('Tidak ada baris untuk diproses');
  if (rows.length > 500) throw bad('Maksimal 500 baris per permintaan unggahan');

  const knownServices = getKnownServiceSet();
  const validRows = [];
  const errors = [];

  rows.forEach((raw, i) => {
    const rowNum = Number.isInteger(raw?._row) ? raw._row : i + 1;
    const res = parseUploadRow(raw, rowNum, knownServices);
    if (res.error) errors.push({ row: rowNum, message: res.error });
    else validRows.push(res.row);
  });

  return {
    validCount: validRows.length,
    errorCount: errors.length,
    errors,
    validRows,
  };
}

function commitUploadRows(rows) {
  const checked = validateUploadRows(rows);
  if (checked.errorCount > 0) {
    return {
      committed: 0,
      validCount: checked.validCount,
      errorCount: checked.errorCount,
      errors: checked.errors,
    };
  }

  const sql = `
    INSERT INTO analytics_fact (
      source, order_code, line_no, order_date, order_hour, due_date, done_date, pickup_date,
      order_status, channel, return_method, payment_method, customer_code, is_repeat,
      service_name, qty, unit_price, line_value, target_days, actual_days, on_time,
      staff_name, task_status, qc_result, rework, rack_location,
      rating, sentiment, dispute_category
    ) VALUES (
      'upload', ?, ?, ?, ?, ?, ?, ?,
      ?, ?, ?, ?, ?, ?,
      ?, ?, ?, ?, ?, ?, ?,
      ?, ?, ?, ?, ?,
      ?, ?, ?
    )
    ON CONFLICT(source, order_code, line_no) DO UPDATE SET
      order_date = excluded.order_date,
      order_hour = excluded.order_hour,
      due_date = excluded.due_date,
      done_date = excluded.done_date,
      pickup_date = excluded.pickup_date,
      order_status = excluded.order_status,
      channel = excluded.channel,
      return_method = excluded.return_method,
      payment_method = excluded.payment_method,
      customer_code = excluded.customer_code,
      is_repeat = excluded.is_repeat,
      service_name = excluded.service_name,
      qty = excluded.qty,
      unit_price = excluded.unit_price,
      line_value = excluded.line_value,
      target_days = excluded.target_days,
      actual_days = excluded.actual_days,
      on_time = excluded.on_time,
      staff_name = excluded.staff_name,
      task_status = excluded.task_status,
      qc_result = excluded.qc_result,
      rework = excluded.rework,
      rack_location = excluded.rack_location,
      rating = excluded.rating,
      sentiment = excluded.sentiment,
      dispute_category = excluded.dispute_category
  `;

  tx(() => {
    for (const r of checked.validRows) {
      run(
        sql,
        r.order_code, r.line_no, r.order_date, r.order_hour, r.due_date, r.done_date, r.pickup_date,
        r.order_status, r.channel, r.return_method, r.payment_method, r.customer_code, r.is_repeat,
        r.service_name, r.qty, r.unit_price, r.line_value, r.target_days, r.actual_days, r.on_time,
        r.staff_name, r.task_status, r.qc_result, r.rework, r.rack_location,
        r.rating, r.sentiment, r.dispute_category
      );
    }
    setSetting('analytics.upload_updated_at', new Date().toISOString());
  });

  return {
    committed: checked.validRows.length,
    validCount: checked.validCount,
    errorCount: 0,
    errors: [],
  };
}

function deleteSource(source) {
  const s = String(source || '').trim().toLowerCase();
  if (!VALID_SOURCES.has(s)) throw bad('Sumber data tidak valid');
  const info = run('DELETE FROM analytics_fact WHERE source = ?', s);
  if (s === 'live') setSetting('analytics.live_rebuilt_at', '0');
  if (s === 'upload') setSetting('analytics.upload_updated_at', '');
  return { deleted: info.changes, source: s };
}

function buildTemplateCsv() {
  const sampleRows = [
    {
      order_code: 'HT-261201-0001',
      line_no: 1,
      order_date: '2026-12-01',
      order_hour: 11,
      due_date: '2026-12-04',
      done_date: '2026-12-03',
      pickup_date: '2026-12-04',
      order_status: 'PICKED_UP',
      channel: 'COUNTER',
      return_method: 'STORE',
      payment_method: 'QRIS',
      customer_code: 'C0001',
      is_repeat: 0,
      service_name: 'Deep Clean',
      qty: 1,
      unit_price: 55000,
      line_value: 55000,
      target_days: 3,
      actual_days: 2,
      on_time: 1,
      staff_name: 'Dimas',
      task_status: 'COMPLETED',
      qc_result: 'PASS',
      rework: 0,
      rack_location: '',
      rating: 5,
      sentiment: 'Positif',
      dispute_category: '',
    },
    {
      order_code: 'HT-261201-0001',
      line_no: 2,
      order_date: '2026-12-01',
      order_hour: 11,
      due_date: '2026-12-02',
      done_date: '2026-12-02',
      pickup_date: '2026-12-04',
      order_status: 'PICKED_UP',
      channel: 'COUNTER',
      return_method: 'STORE',
      payment_method: 'QRIS',
      customer_code: 'C0001',
      is_repeat: 0,
      service_name: 'Water Repellent',
      qty: 1,
      unit_price: 25000,
      line_value: 25000,
      target_days: 1,
      actual_days: 1,
      on_time: 1,
      staff_name: 'Dimas',
      task_status: 'COMPLETED',
      qc_result: 'PASS',
      rework: 0,
      rack_location: '',
      rating: '',
      sentiment: '',
      dispute_category: '',
    },
    {
      order_code: 'HT-261214-0002',
      line_no: 1,
      order_date: '2026-12-14',
      order_hour: 19,
      due_date: '2026-12-19',
      done_date: '',
      pickup_date: '',
      order_status: 'READY',
      channel: 'WEB',
      return_method: 'DELIVERY',
      payment_method: 'CASH',
      customer_code: 'C0002',
      is_repeat: 1,
      service_name: 'Premium Treatment',
      qty: 1,
      unit_price: 85000,
      line_value: 85000,
      target_days: 4,
      actual_days: '',
      on_time: '',
      staff_name: 'Sari',
      task_status: 'COMPLETED',
      qc_result: 'PASS',
      rework: 0,
      rack_location: 'B3',
      rating: '',
      sentiment: '',
      dispute_category: '',
    },
  ];
  return toCsv(FACT_COLUMNS, sampleRows);
}

module.exports = {
  FACT_COLUMNS,
  resolveSource,
  rebuildLive,
  getMeta,
  getOverview,
  getSnapshot,
  validateUploadRows,
  commitUploadRows,
  deleteSource,
  buildTemplateCsv,
};
