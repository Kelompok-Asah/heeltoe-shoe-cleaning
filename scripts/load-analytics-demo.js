'use strict';
// Memuat data dummy analitik dari CSV ke tabel analytics_fact (source = 'dummy', idempoten).

const fs = require('node:fs');
const path = require('node:path');
const { run, tx, migrate, setSetting } = require('../src/db');
const { parseCsvObjects } = require('../src/lib/csv');

// Dihitung saat dibutuhkan: Cloudflare Workers tidak punya __dirname maupun file system.
const defaultCsvPath = () => path.resolve(__dirname, '..', 'data', 'analytics_demo.csv');

// Di Cloudflare Worker, isi CSV di-bundle sebagai teks dan disuntikkan oleh worker/index.js.
let bundledCsvText = null;
function setBundledDemoCsv(text) { bundledCsvText = text; }

const FACT_COLUMNS = [
  'order_code', 'line_no', 'order_date', 'order_hour', 'due_date', 'done_date', 'pickup_date',
  'order_status', 'channel', 'return_method', 'payment_method', 'customer_code', 'is_repeat',
  'service_name', 'qty', 'unit_price', 'line_value', 'target_days', 'actual_days', 'on_time',
  'staff_name', 'task_status', 'qc_result', 'rework', 'rack_location',
  'rating', 'sentiment', 'dispute_category',
];

const ORDER_STATUSES = new Set([
  'BOOKED', 'RECEIVED', 'WASHING', 'QC', 'READY', 'DELIVERING', 'DELIVERED', 'PICKED_UP', 'CANCELLED',
]);
const CHANNELS = new Set(['COUNTER', 'WEB']);
const RETURN_METHODS = new Set(['STORE', 'DELIVERY']);
const PAYMENT_METHODS = new Set(['CASH', 'QRIS']);
const QC_RESULTS = new Set(['PASS', 'FAIL']);
const DISPUTE_CATS = new Set(['DAMAGE', 'LOST', 'QUALITY', 'LATE', 'PAYMENT', 'OTHER']);
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

function parseOptInt(val, label, rowNum) {
  if (val === undefined || val === null || String(val).trim() === '') return null;
  const n = Number(val);
  if (!Number.isInteger(n)) throw new Error(`Baris ${rowNum}: ${label} harus bilangan bulat (${val})`);
  return n;
}

function parseReqInt(val, label, rowNum) {
  const n = parseOptInt(val, label, rowNum);
  if (n === null) throw new Error(`Baris ${rowNum}: ${label} wajib diisi`);
  return n;
}

function parseOptDate(val, label, rowNum) {
  const s = String(val ?? '').trim();
  if (!s) return null;
  if (!DATE_RE.test(s)) throw new Error(`Baris ${rowNum}: ${label} harus berformat YYYY-MM-DD (${s})`);
  return s;
}

function validateAndNormalizeRow(raw, rowNum) {
  const order_code = String(raw.order_code || '').trim();
  if (!order_code) throw new Error(`Baris ${rowNum}: order_code wajib diisi`);

  const line_no = parseReqInt(raw.line_no, 'line_no', rowNum);
  if (line_no < 1) throw new Error(`Baris ${rowNum}: line_no minimal 1`);

  const order_date = parseOptDate(raw.order_date, 'order_date', rowNum);
  if (!order_date) throw new Error(`Baris ${rowNum}: order_date wajib diisi`);

  const order_hour = parseOptInt(raw.order_hour, 'order_hour', rowNum);
  if (order_hour !== null && (order_hour < 0 || order_hour > 23)) {
    throw new Error(`Baris ${rowNum}: order_hour harus 0-23`);
  }

  const due_date = parseOptDate(raw.due_date, 'due_date', rowNum);
  const done_date = parseOptDate(raw.done_date, 'done_date', rowNum);
  const pickup_date = parseOptDate(raw.pickup_date, 'pickup_date', rowNum);

  const order_status = String(raw.order_status || '').trim();
  if (!ORDER_STATUSES.has(order_status)) throw new Error(`Baris ${rowNum}: order_status tidak valid (${order_status})`);

  const channel = String(raw.channel || '').trim();
  if (!CHANNELS.has(channel)) throw new Error(`Baris ${rowNum}: channel tidak valid (${channel})`);

  const return_method = String(raw.return_method || '').trim();
  if (!RETURN_METHODS.has(return_method)) throw new Error(`Baris ${rowNum}: return_method tidak valid (${return_method})`);

  const payment_method = String(raw.payment_method || '').trim() || null;
  if (payment_method && !PAYMENT_METHODS.has(payment_method)) {
    throw new Error(`Baris ${rowNum}: payment_method tidak valid (${payment_method})`);
  }

  const customer_code = String(raw.customer_code || '').trim();
  if (!customer_code) throw new Error(`Baris ${rowNum}: customer_code wajib diisi`);

  const is_repeat = parseReqInt(raw.is_repeat, 'is_repeat', rowNum);
  if (is_repeat !== 0 && is_repeat !== 1) throw new Error(`Baris ${rowNum}: is_repeat harus 0 atau 1`);

  const service_name = String(raw.service_name || '').trim();
  if (!service_name) throw new Error(`Baris ${rowNum}: service_name wajib diisi`);

  const qty = parseReqInt(raw.qty, 'qty', rowNum);
  if (qty <= 0) throw new Error(`Baris ${rowNum}: qty harus > 0`);

  const unit_price = parseReqInt(raw.unit_price, 'unit_price', rowNum);
  const line_value = parseReqInt(raw.line_value, 'line_value', rowNum);
  if (line_value !== qty * unit_price) {
    throw new Error(`Baris ${rowNum}: line_value (${line_value}) != qty*unit_price (${qty * unit_price})`);
  }

  const target_days = parseReqInt(raw.target_days, 'target_days', rowNum);
  const actual_days = parseOptInt(raw.actual_days, 'actual_days', rowNum);
  const on_time = parseOptInt(raw.on_time, 'on_time', rowNum);
  if (on_time !== null && on_time !== 0 && on_time !== 1) {
    throw new Error(`Baris ${rowNum}: on_time harus 0, 1, atau kosong`);
  }

  const staff_name = String(raw.staff_name || '').trim() || null;
  const task_status = String(raw.task_status || '').trim() || null;
  const qc_result = String(raw.qc_result || '').trim() || null;
  if (qc_result && !QC_RESULTS.has(qc_result)) {
    throw new Error(`Baris ${rowNum}: qc_result tidak valid (${qc_result})`);
  }

  const rework = parseOptInt(raw.rework, 'rework', rowNum) ?? 0;
  const rack_location = String(raw.rack_location || '').trim() || null;
  const rating = parseOptInt(raw.rating, 'rating', rowNum);
  if (rating !== null && (rating < 1 || rating > 5)) {
    throw new Error(`Baris ${rowNum}: rating harus 1-5`);
  }

  const sentiment = String(raw.sentiment || '').trim() || null;
  const dispute_category = String(raw.dispute_category || '').trim() || null;
  if (dispute_category && !DISPUTE_CATS.has(dispute_category)) {
    throw new Error(`Baris ${rowNum}: dispute_category tidak valid (${dispute_category})`);
  }

  return {
    order_code, line_no, order_date, order_hour, due_date, done_date, pickup_date,
    order_status, channel, return_method, payment_method, customer_code, is_repeat,
    service_name, qty, unit_price, line_value, target_days, actual_days, on_time,
    staff_name, task_status, qc_result, rework, rack_location,
    rating, sentiment, dispute_category,
  };
}

function loadDemoCsv(csvPath) {
  migrate();
  const raw = !csvPath && bundledCsvText != null
    ? bundledCsvText
    : fs.readFileSync(csvPath || defaultCsvPath(), 'utf8');
  const { headers, rows } = parseCsvObjects(raw);
  const missing = FACT_COLUMNS.filter((c) => !headers.includes(c));
  if (missing.length > 0) {
    throw new Error(`Header CSV kurang kolom: ${missing.join(', ')}`);
  }

  const normalized = rows.map((r, i) => validateAndNormalizeRow(r, i + 2));

  tx(() => {
    run("DELETE FROM analytics_fact WHERE source = 'dummy'");
    const sql = `
      INSERT INTO analytics_fact (
        source, order_code, line_no, order_date, order_hour, due_date, done_date, pickup_date,
        order_status, channel, return_method, payment_method, customer_code, is_repeat,
        service_name, qty, unit_price, line_value, target_days, actual_days, on_time,
        staff_name, task_status, qc_result, rework, rack_location,
        rating, sentiment, dispute_category
      ) VALUES (
        'dummy', ?, ?, ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?, ?, ?,
        ?, ?, ?, ?, ?,
        ?, ?, ?
      )
    `;
    for (const row of normalized) {
      run(
        sql,
        row.order_code, row.line_no, row.order_date, row.order_hour, row.due_date, row.done_date, row.pickup_date,
        row.order_status, row.channel, row.return_method, row.payment_method, row.customer_code, row.is_repeat,
        row.service_name, row.qty, row.unit_price, row.line_value, row.target_days, row.actual_days, row.on_time,
        row.staff_name, row.task_status, row.qc_result, row.rework, row.rack_location,
        row.rating, row.sentiment, row.dispute_category
      );
    }
    setSetting('analytics.dummy_updated_at', new Date().toISOString());
  });

  const orderCount = new Set(normalized.map((r) => r.order_code)).size;
  return { rowCount: normalized.length, orderCount };
}

if (require.main === module) {
  const target = process.argv[2] ? path.resolve(process.argv[2]) : defaultCsvPath();
  const res = loadDemoCsv(target);
  console.log(`✓ Berhasil memuat ${res.rowCount} baris (${res.orderCount} order) ke analytics_fact [source='dummy'].`);
}

module.exports = { loadDemoCsv, setBundledDemoCsv, FACT_COLUMNS };
