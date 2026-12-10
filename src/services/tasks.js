'use strict';
// Tugas pengerjaan per barang.
//
// Unit kerja di toko adalah BARANG FISIK (sepasang sepatu), bukan baris nota.
// Satu barang bisa butuh beberapa layanan (mis. cuci + reparasi) yang dikerjakan
// staf berbeda, masing-masing dengan statusnya sendiri. Dua tabel menanganinya:
//
//   order_units  = barang fisik dalam sebuah order (juga menyimpan nomor rak)
//   order_tasks  = satu barang x satu layanan = satu tugas yang bisa ditugaskan
//
// order_items (baris nota) tetap menjadi sumber harga dan subtotal; tabel di sini
// adalah turunannya. Karena writeItems() di services/orders.js menghapus lalu
// menulis ulang seluruh order_items setiap kali order diedit, sinkronisasi di
// bawah sengaja dibuat idempoten: unit dan tugas yang masih relevan dipertahankan
// beserta penugasan staf, status, dan nomor raknya.

const { all, get, run, tx } = require('../db');
const { bad, notFound, now, today, addDays } = require('../lib/util');

const TASK_STATUS = {
  PENDING: 'Menunggu',
  IN_PROGRESS: 'Sedang dikerjakan',
  WAITING_QC: 'Menunggu QC',
  COMPLETED: 'Lolos QC',
  CANCELLED: 'Dibatalkan',
};

// Alur tugas mengikuti cara kerja di toko: pekerja menandai pekerjaannya
// selesai (WAITING_QC), lalu QC memeriksa dan memutuskan lolos (COMPLETED)
// atau harus dikerjakan ulang (kembali ke IN_PROGRESS).
const TASK_FLOW = {
  PENDING: ['IN_PROGRESS', 'CANCELLED'],
  IN_PROGRESS: ['WAITING_QC', 'PENDING', 'CANCELLED'],
  WAITING_QC: ['COMPLETED', 'IN_PROGRESS', 'CANCELLED'],
  COMPLETED: ['IN_PROGRESS'],
  CANCELLED: ['PENDING'],
};

// Tugas yang masih menjadi pekerjaan terbuka bagi pengerjanya.
const TASK_OPEN = ['PENDING', 'IN_PROGRESS'];

// Status tugas yang masuk akal untuk order yang sudah berjalan, dipakai saat
// mengisi data lama dan saat order yang sedang dikerjakan ditambah layanan baru.
const STATUS_FROM_ORDER = {
  BOOKED: 'PENDING',
  RECEIVED: 'PENDING',
  WASHING: 'IN_PROGRESS',
  QC: 'WAITING_QC',
  READY: 'COMPLETED',
  DELIVERING: 'COMPLETED',
  DELIVERED: 'COMPLETED',
  PICKED_UP: 'COMPLETED',
  CANCELLED: 'CANCELLED',
};

const QC_RESULT = { PASS: 'Lolos', FAIL: 'Harus diulang' };

// Kode barang: nomor urut global yang dicetak dan ditempel ke sepatu, supaya
// barang milik pelanggan berbeda tidak tertukar. Formatnya BRG-00001.
const UNIT_CODE_PREFIX = 'BRG-';
function nextUnitCode() {
  const last = get(
    `SELECT code FROM order_units WHERE code LIKE ? ORDER BY code DESC LIMIT 1`,
    `${UNIT_CODE_PREFIX}%`);
  const seq = last ? Number(last.code.slice(UNIT_CODE_PREFIX.length)) + 1 : 1;
  return UNIT_CODE_PREFIX + String(seq).padStart(5, '0');
}

// Status order yang pantas disarankan ketika seluruh tugasnya sudah selesai.
// Hanya saran yang ditampilkan di layar; staf tetap yang menekan tombolnya.
const SUGGEST_NEXT = {
  WASHING: 'QC',
  QC: 'READY',
};

const slug = (label) => String(label).trim().toLowerCase();
const unitLabel = (shoe, index) => {
  const s = (shoe || '').trim();
  return s || `Barang ${index + 1}`;
};

// Menyusun rencana unit + tugas dari baris nota, tanpa menyentuh database.
// Baris dengan nama barang sama dianggap barang yang sama, sehingga cuci dan
// reparasi untuk "Nike Air Force 1" menempel pada satu unit, bukan dua.
// Jumlah unit per nama barang = qty terbanyak yang dibutuhkan satu layanan,
// jadi "cuci qty 2" + "reparasi qty 1" menghasilkan 2 unit: unit pertama punya
// dua tugas, unit kedua hanya tugas cuci.
function planUnits(items) {
  const groups = new Map();
  items.forEach((it, i) => {
    const label = unitLabel(it.shoe, i);
    const key = slug(label);
    let g = groups.get(key);
    if (!g) {
      g = { label, services: new Map() };
      groups.set(key, g);
    }
    const prev = g.services.get(it.service_id);
    if (prev) prev.count += it.qty;
    else {
      g.services.set(it.service_id, {
        service_id: it.service_id,
        service_name: it.service_name,
        order_item_id: it.id,
        count: it.qty,
      });
    }
  });

  const units = [];
  for (const g of groups.values()) {
    const services = [...g.services.values()];
    const size = services.reduce((m, s) => Math.max(m, s.count), 0);
    for (let ordinal = 0; ordinal < size; ordinal++) {
      units.push({
        label: g.label,
        ordinal,
        tasks: services.filter((s) => ordinal < s.count),
      });
    }
  }
  return units;
}

// Menyelaraskan order_units dan order_tasks dengan isi order_items saat ini.
// Tugas yang masih ada dipertahankan apa adanya; hanya yang sudah tidak punya
// baris nota yang dihapus.
function syncOrderTasks(orderId, { status = 'PENDING' } = {}) {
  return tx(() => {
    const items = all(
      'SELECT id, service_id, service_name, shoe, qty FROM order_items WHERE order_id = ? ORDER BY id',
      orderId);
    const plan = planUnits(items);
    const t = now();

    const oldUnits = all('SELECT * FROM order_units WHERE order_id = ? ORDER BY id', orderId);
    const oldTasks = all('SELECT * FROM order_tasks WHERE order_id = ?', orderId);
    const unitBySlot = new Map(oldUnits.map((u) => [`${slug(u.label)}#${u.ordinal}`, u]));
    const taskBySlot = new Map(oldTasks.map((x) => [`${x.unit_id}:${x.service_id}`, x]));

    const keptUnits = new Set();
    const keptTasks = new Set();

    for (const u of plan) {
      let unitId = unitBySlot.get(`${slug(u.label)}#${u.ordinal}`)?.id;
      if (unitId) {
        run('UPDATE order_units SET label = ? WHERE id = ?', u.label, unitId);
      } else {
        unitId = Number(run(
          'INSERT INTO order_units (order_id, code, label, ordinal, created_at) VALUES (?, ?, ?, ?, ?)',
          orderId, nextUnitCode(), u.label, u.ordinal, t).lastInsertRowid);
      }
      keptUnits.add(unitId);

      for (const task of u.tasks) {
        const old = taskBySlot.get(`${unitId}:${task.service_id}`);
        if (old) {
          run('UPDATE order_tasks SET order_item_id = ?, service_name = ?, updated_at = ? WHERE id = ?',
            task.order_item_id, task.service_name, t, old.id);
          keptTasks.add(old.id);
        } else {
          const id = Number(run(
            `INSERT INTO order_tasks (order_id, unit_id, order_item_id, service_id, service_name, status, created_at, updated_at)
             VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
            orderId, unitId, task.order_item_id, task.service_id, task.service_name,
            TASK_STATUS[status] ? status : 'PENDING', t, t).lastInsertRowid);
          keptTasks.add(id);
        }
      }
    }

    for (const x of oldTasks) if (!keptTasks.has(x.id)) run('DELETE FROM order_tasks WHERE id = ?', x.id);
    for (const u of oldUnits) if (!keptUnits.has(u.id)) run('DELETE FROM order_units WHERE id = ?', u.id);

    return { units: keptUnits.size, tasks: keptTasks.size };
  });
}

// Mengisi tabel tugas untuk order yang sudah ada sebelum fitur ini dibuat.
// Status tugas diturunkan dari status order agar data lama tidak tampak mundur.
function backfillExisting() {
  return tx(() => {
    const orders = all('SELECT id, status FROM orders ORDER BY id');
    let n = 0;
    for (const o of orders) {
      syncOrderTasks(o.id, { status: STATUS_FROM_ORDER[o.status] || 'PENDING' });
      n += 1;
    }
    return n;
  });
}

// Tiap tugas membawa hasil QC terakhirnya, supaya layar bisa menampilkan
// catatan pemeriksa tanpa panggilan tambahan.
const LAST_REVIEW = `
  (SELECT result FROM task_reviews v WHERE v.task_id = t.id ORDER BY v.id DESC LIMIT 1) AS qc_result,
  (SELECT note FROM task_reviews v WHERE v.task_id = t.id ORDER BY v.id DESC LIMIT 1) AS qc_note,
  (SELECT checked_by_name FROM task_reviews v WHERE v.task_id = t.id ORDER BY v.id DESC LIMIT 1) AS qc_by,
  (SELECT created_at FROM task_reviews v WHERE v.task_id = t.id ORDER BY v.id DESC LIMIT 1) AS qc_at,
  (SELECT COUNT(*) FROM task_reviews v WHERE v.task_id = t.id) AS qc_count`;

const decorate = (t) => ({
  ...t,
  status_label: TASK_STATUS[t.status] || t.status,
  qc_result_label: t.qc_result ? QC_RESULT[t.qc_result] : null,
});

function listOrderTasks(orderId) {
  return all(
    `SELECT t.*, u.code AS unit_code, u.label AS unit_label, u.ordinal AS unit_ordinal,
            u.rack_location, s.name AS staff_name, ${LAST_REVIEW}
       FROM order_tasks t
       JOIN order_units u ON u.id = t.unit_id
       LEFT JOIN users s ON s.id = t.assigned_to
      WHERE t.order_id = ?
      ORDER BY u.ordinal, u.id, t.id`,
    orderId).map(decorate);
}

function listTaskReviews(taskId) {
  return all('SELECT * FROM task_reviews WHERE task_id = ? ORDER BY id DESC', taskId)
    .map((v) => ({ ...v, result_label: QC_RESULT[v.result] || v.result }));
}

// Mengisi kode barang untuk unit yang dibuat sebelum fitur kode ini ada.
function backfillUnitCodes() {
  return tx(() => {
    const rows = all(`SELECT id FROM order_units WHERE code IS NULL OR code = '' ORDER BY id`);
    for (const r of rows) run('UPDATE order_units SET code = ? WHERE id = ?', nextUnitCode(), r.id);
    return rows.length;
  });
}

function listUnits(orderId) {
  return all('SELECT * FROM order_units WHERE order_id = ? ORDER BY ordinal, id', orderId);
}

// ---------- Lokasi penyimpanan barang ----------

function unitOrThrow(unitId) {
  const unit = get('SELECT * FROM order_units WHERE id = ?', unitId);
  if (!unit) throw notFound('Barang tidak ditemukan');
  return unit;
}

// Nomor rak dicatat per barang, bukan per order, karena satu order bisa
// menitipkan beberapa sepatu yang disimpan di tempat berbeda. Nilai kosong
// berarti barang belum disimpan, atau sudah diambil kembali dari rak.
function setRack(unitId, rack, { user = null } = {}) {
  const unit = unitOrThrow(unitId);
  const value = rack === null || rack === undefined ? '' : String(rack).trim();
  if (value.length > 30) throw bad('Nomor rak maksimal 30 karakter');

  const next = value === '' ? null : value;
  const prev = unit.rack_location || null;
  // Penyimpanan ulang ke rak yang sama tidak perlu mengotori riwayat order.
  if (next === prev) return unit;

  run('UPDATE order_units SET rack_location = ? WHERE id = ?', next, unitId);

  const name = unit.code || unit.label;
  logTask(
    unit.order_id,
    next
      ? `Barang ${name} disimpan di rak ${next}`
      : `Barang ${name} dikeluarkan dari rak ${prev}`,
    user ? user.name : null);

  return unitOrThrow(unitId);
}

// Pencarian barang untuk staf yang sedang memegang sepatunya. Kode pada label
// fisik diutamakan supaya hasil pindai QR langsung menunjuk barang yang benar;
// kode order, nama pelanggan, nama sepatu, dan nomor rak menjadi jalan cadangan
// ketika labelnya hilang.
function searchUnits(query, { limit = 30 } = {}) {
  const q = String(query || '').trim();
  if (!q) return [];

  const like = `%${q.toLowerCase()}%`;

  return all(
    `SELECT u.id, u.order_id, u.code, u.label, u.ordinal, u.rack_location,
            o.code AS order_code, o.status AS order_status, o.due_date,
            c.name AS customer_name, c.phone AS customer_phone,
            (SELECT COUNT(*) FROM order_tasks t WHERE t.unit_id = u.id) AS task_total,
            (SELECT COUNT(*) FROM order_tasks t WHERE t.unit_id = u.id
               AND t.status = 'COMPLETED') AS task_done,
            (SELECT GROUP_CONCAT(t.service_name, ', ') FROM order_tasks t
              WHERE t.unit_id = u.id) AS services
       FROM order_units u
       JOIN orders o ON o.id = u.order_id
       JOIN customers c ON c.id = o.customer_id
      WHERE LOWER(u.code) LIKE ?
         OR LOWER(o.code) LIKE ?
         OR LOWER(c.name) LIKE ?
         OR LOWER(u.label) LIKE ?
         OR LOWER(COALESCE(u.rack_location, '')) LIKE ?
      ORDER BY CASE WHEN LOWER(u.code) = LOWER(?) THEN 0 ELSE 1 END,
               u.id DESC
      LIMIT ?`,
    like, like, like, like, like, q, limit)
    .map((u) => ({
      ...u,
      // Siap diserahkan hanya bila seluruh layanan pada barang ini lolos QC.
      ready: u.task_total > 0 && u.task_done === u.task_total,
    }));
}

// Ringkasan progres satu order: dipakai dashboard dan nanti menjadi dasar
// saran kenaikan status order saat semua tugas selesai.
function orderProgress(orderId) {
  const r = get(
    `SELECT COUNT(*) AS total,
            SUM(CASE WHEN status = 'COMPLETED' THEN 1 ELSE 0 END) AS done,
            SUM(CASE WHEN status = 'IN_PROGRESS' THEN 1 ELSE 0 END) AS working,
            SUM(CASE WHEN status = 'WAITING_QC' THEN 1 ELSE 0 END) AS waiting_qc,
            SUM(CASE WHEN status = 'PENDING' THEN 1 ELSE 0 END) AS pending,
            SUM(CASE WHEN status = 'CANCELLED' THEN 1 ELSE 0 END) AS cancelled
       FROM order_tasks WHERE order_id = ?`, orderId) || {};
  const total = r.total || 0;
  const done = r.done || 0;
  const cancelled = r.cancelled || 0;
  const active = total - cancelled;
  const allDone = active > 0 && done === active;
  const o = get('SELECT status FROM orders WHERE id = ?', orderId);
  return {
    total,
    done,
    working: r.working || 0,
    waiting_qc: r.waiting_qc || 0,
    pending: r.pending || 0,
    cancelled,
    open: total - done - cancelled,
    all_done: allDone,
    percent: active > 0 ? Math.round((done / active) * 100) : 0,
    // Saran, bukan perintah: status order tetap dinaikkan oleh staf lewat
    // endpoint status order yang sudah ada, dengan aturan peran yang berlaku.
    suggested_status: allDone && o && SUGGEST_NEXT[o.status] ? SUGGEST_NEXT[o.status] : null,
  };
}

// Menentukan urgensi berdasarkan target penyelesaian order.
function queueUrgency(task, asOf) {
  if (!task.due_date) {
    return {
      urgency: 'UNSCHEDULED',
      urgency_label: 'Belum ada target',
    };
  }

  const due = String(task.due_date).slice(0, 10);

  if (due < asOf) {
    return {
      urgency: 'OVERDUE',
      urgency_label: 'Terlambat',
    };
  }

  if (due === asOf) {
    return {
      urgency: 'DUE_TODAY',
      urgency_label: 'Jatuh tempo hari ini',
    };
  }

  const daysUntil = Math.round(
    (
      Date.parse(due + 'T00:00:00Z') -
      Date.parse(asOf + 'T00:00:00Z')
    ) / 86400000
  );

  if (daysUntil <= 2) {
    return {
      urgency: 'DUE_SOON',
      urgency_label: 'Segera jatuh tempo',
    };
  }

  return {
    urgency: 'ON_TRACK',
    urgency_label: 'Sesuai jadwal',
  };
}

// Ringkasan operasional untuk Admin dan Back Office.
// Semua nilai dihitung langsung dari database, bukan disimpan terpisah.
function workloadOverview() {
  const asOf = today();
  const attentionUntil = addDays(asOf, 2);

  const summary = get(
    `SELECT
       COUNT(*) AS active_tasks,
       COALESCE(SUM(CASE
         WHEN t.assigned_to IS NULL
          AND t.status IN ('PENDING', 'IN_PROGRESS')
         THEN 1 ELSE 0 END), 0) AS unassigned_tasks,
       COALESCE(SUM(CASE
         WHEN t.status = 'PENDING'
         THEN 1 ELSE 0 END), 0) AS pending_tasks,
       COALESCE(SUM(CASE
         WHEN t.status = 'IN_PROGRESS'
         THEN 1 ELSE 0 END), 0) AS in_progress_tasks,
       COALESCE(SUM(CASE
         WHEN t.status = 'WAITING_QC'
         THEN 1 ELSE 0 END), 0) AS waiting_qc_tasks,
       COALESCE(SUM(CASE
         WHEN o.due_date IS NOT NULL
          AND substr(o.due_date, 1, 10) < ?
         THEN 1 ELSE 0 END), 0) AS overdue_tasks,
       COALESCE(SUM(CASE
         WHEN o.due_date IS NOT NULL
          AND substr(o.due_date, 1, 10) = ?
         THEN 1 ELSE 0 END), 0) AS due_today_tasks,
       COALESCE(SUM(CASE
         WHEN (
           (
             t.assigned_to IS NULL
             AND t.status IN ('PENDING', 'IN_PROGRESS')
           )
           OR (
             o.due_date IS NOT NULL
             AND substr(o.due_date, 1, 10) <= ?
           )
         )
         THEN 1 ELSE 0 END), 0) AS attention_tasks
     FROM order_tasks t
     JOIN orders o ON o.id = t.order_id
     WHERE t.status IN ('PENDING', 'IN_PROGRESS', 'WAITING_QC')
       AND o.status NOT IN ('CANCELLED', 'DELIVERED', 'PICKED_UP')`,
    asOf,
    asOf,
    attentionUntil
  );

  // Hanya staf aktif Front Office dan Back Office yang masuk distribusi.
  // Admin dan Kurir tidak dihitung sebagai kapasitas produksi.
  const staff = all(
    `SELECT
       u.id,
       u.name,
       u.role,
       COALESCE(w.active_tasks, 0) AS active_tasks,
       COALESCE(w.pending_tasks, 0) AS pending_tasks,
       COALESCE(w.in_progress_tasks, 0) AS in_progress_tasks,
       COALESCE(w.waiting_qc_tasks, 0) AS waiting_qc_tasks,
       COALESCE(w.overdue_tasks, 0) AS overdue_tasks,
       COALESCE(w.due_today_tasks, 0) AS due_today_tasks
     FROM users u
     LEFT JOIN (
       SELECT
         t.assigned_to,
         COUNT(*) AS active_tasks,
         SUM(CASE
           WHEN t.status = 'PENDING' THEN 1 ELSE 0 END) AS pending_tasks,
         SUM(CASE
           WHEN t.status = 'IN_PROGRESS' THEN 1 ELSE 0 END) AS in_progress_tasks,
         SUM(CASE
           WHEN t.status = 'WAITING_QC' THEN 1 ELSE 0 END) AS waiting_qc_tasks,
         SUM(CASE
           WHEN o.due_date IS NOT NULL
            AND substr(o.due_date, 1, 10) < ?
           THEN 1 ELSE 0 END) AS overdue_tasks,
         SUM(CASE
           WHEN o.due_date IS NOT NULL
            AND substr(o.due_date, 1, 10) = ?
           THEN 1 ELSE 0 END) AS due_today_tasks
       FROM order_tasks t
       JOIN orders o ON o.id = t.order_id
       WHERE t.assigned_to IS NOT NULL
         AND t.status IN ('PENDING', 'IN_PROGRESS', 'WAITING_QC')
         AND o.status NOT IN ('CANCELLED', 'DELIVERED', 'PICKED_UP')
       GROUP BY t.assigned_to
     ) w ON w.assigned_to = u.id
     WHERE u.active = 1
       AND u.role IN ('frontoffice', 'backoffice')
     ORDER BY active_tasks DESC,
       CASE u.role WHEN 'backoffice' THEN 0 ELSE 1 END,
       u.name COLLATE NOCASE`,
    asOf,
    asOf
  );

  // Menampilkan maksimal 20 tugas antrean dan antrean QC.
  const queue = listQueue({ limit: 20 }).map((task) => ({
    ...task,
    ...queueUrgency(task, asOf),
  }));

  const qcQueue = listQcQueue({ limit: 20 }).map((task) => ({
    ...task,
    ...queueUrgency(task, asOf),
  }));

  return {
    generated_at: now(),
    as_of: asOf,
    summary,
    staff,
    queue,
    qc_queue: qcQueue,
  };
}
// Daftar tugas milik satu staf. Yang masih berjalan didahulukan, lalu yang
// jatuh temponya paling dekat — ini sumber data halaman "Tugas saya".
function listStaffTasks(userId, { includeDone = true } = {}) {
  return all(
    `SELECT t.*, u.code AS unit_code, u.label AS unit_label, u.ordinal AS unit_ordinal, u.rack_location,
            o.code AS order_code, o.status AS order_status, o.due_date,
            c.name AS customer_name, ${LAST_REVIEW}
       FROM order_tasks t
       JOIN order_units u ON u.id = t.unit_id
       JOIN orders o ON o.id = t.order_id
       JOIN customers c ON c.id = o.customer_id
      WHERE t.assigned_to = ?
        AND (? = 1 OR t.status NOT IN ('COMPLETED','CANCELLED'))
      ORDER BY CASE t.status WHEN 'IN_PROGRESS' THEN 0 WHEN 'PENDING' THEN 1
                             WHEN 'WAITING_QC' THEN 2 ELSE 3 END,
               COALESCE(o.due_date, '9999-12-31'), o.id, t.id`,
    userId, includeDone ? 1 : 0).map(decorate);
}

const QUEUE_SELECT = `
  SELECT t.*, u.code AS unit_code, u.label AS unit_label, u.rack_location,
         o.code AS order_code, o.due_date, o.created_at AS order_created_at,
         c.name AS customer_name, s.name AS staff_name, ${LAST_REVIEW}
    FROM order_tasks t
    JOIN order_units u ON u.id = t.unit_id
    JOIN orders o ON o.id = t.order_id
    JOIN customers c ON c.id = o.customer_id
    LEFT JOIN users s ON s.id = t.assigned_to`;

// Antrian pengerjaan: tugas yang belum ada pemiliknya, diurutkan berdasarkan
// jatuh tempo lalu urutan masuk.
function listQueue({ limit = 100 } = {}) {
  return all(
    `${QUEUE_SELECT}
      WHERE t.assigned_to IS NULL AND t.status IN ('PENDING','IN_PROGRESS')
        AND o.status NOT IN ('CANCELLED','DELIVERED','PICKED_UP')
      ORDER BY COALESCE(o.due_date, '9999-12-31'), o.created_at, t.id
      LIMIT ?`, limit).map(decorate);
}

// Antrian QC: pekerjaan yang sudah ditandai selesai pengerjanya dan menunggu
// diperiksa. Inilah daftar kerja petugas QC.
function listQcQueue({ limit = 100 } = {}) {
  return all(
    `${QUEUE_SELECT}
      WHERE t.status = 'WAITING_QC' AND o.status NOT IN ('CANCELLED','DELIVERED','PICKED_UP')
      ORDER BY COALESCE(o.due_date, '9999-12-31'), t.updated_at, t.id
      LIMIT ?`, limit).map(decorate);
}

function taskOrThrow(taskId) {
  const task = get(
    `SELECT t.*, u.label AS unit_label FROM order_tasks t JOIN order_units u ON u.id = t.unit_id WHERE t.id = ?`,
    taskId);
  if (!task) throw notFound('Tugas tidak ditemukan');
  return task;
}

// Jejak perubahan tugas ikut masuk ke order_logs agar riwayat satu order tetap
// terbaca di satu tempat. Ditulis lokal supaya modul ini tidak perlu memuat
// services/orders.js, yang justru memuat modul ini.
function logTask(orderId, note, userName) {
  const o = get('SELECT status FROM orders WHERE id = ?', orderId);
  run('INSERT INTO order_logs (order_id, status, note, user_name, created_at) VALUES (?, ?, ?, ?, ?)',
    orderId, o ? o.status : 'RECEIVED', note, userName || 'Sistem', now());
}

// Pemeriksaan hak akses tidak di sini melainkan di lapisan route, supaya fungsi
// ini tetap murni soal data dan mudah dipakai ulang oleh seed maupun tes.
function setAssignee(taskId, userId, { user = null } = {}) {
  return tx(() => {
    const task = taskOrThrow(taskId);
    let staff = null;
    if (userId !== null && userId !== undefined) {
      staff = get('SELECT id, name FROM users WHERE id = ? AND active = 1', userId);
      if (!staff) throw bad('Staf tidak ditemukan atau tidak aktif');
    }
    run('UPDATE order_tasks SET assigned_to = ?, updated_at = ? WHERE id = ?', staff ? staff.id : null, now(), taskId);
    logTask(task.order_id,
      staff
        ? `Tugas ${task.service_name} (${task.unit_label}) ditugaskan ke ${staff.name}`
        : `Penugasan tugas ${task.service_name} (${task.unit_label}) dilepas`,
      user ? user.name : null);
    return get('SELECT * FROM order_tasks WHERE id = ?', taskId);
  });
}

// system = true melewati pemeriksaan alur; dipakai saat status order yang
// dikonfirmasi staf merapikan tugas yang tertinggal.
function setTaskStatus(taskId, to, { user = null, system = false } = {}) {
  return tx(() => {
    const task = taskOrThrow(taskId);
    if (!TASK_STATUS[to]) throw bad('Status tugas tidak dikenal');
    if (!system && task.status !== to && !TASK_FLOW[task.status].includes(to)) {
      throw bad(`Tidak bisa mengubah tugas dari "${TASK_STATUS[task.status]}" ke "${TASK_STATUS[to]}"`);
    }
    const t = now();
    const startedAt = to === 'IN_PROGRESS' && !task.started_at ? t : task.started_at;
    const finishedAt = to === 'COMPLETED' ? t : null;
    run('UPDATE order_tasks SET status = ?, started_at = ?, finished_at = ?, updated_at = ? WHERE id = ?',
      to, startedAt, finishedAt, t, taskId);
    if (task.status !== to) {
      logTask(task.order_id,
        `Tugas ${task.service_name} (${task.unit_label}): ${TASK_STATUS[task.status]} -> ${TASK_STATUS[to]}`,
        user ? user.name : null);
    }
    return get('SELECT * FROM order_tasks WHERE id = ?', taskId);
  });
}

// Pemeriksaan QC satu tugas layanan. Hasilnya selalu tersimpan sebagai catatan
// tersendiri — termasuk nama pemeriksa dan waktunya — sehingga riwayat
// pemeriksaan tetap ada walau tugas diulang beberapa kali.
function reviewTask(taskId, { result, note = null, user }) {
  return tx(() => {
    const task = taskOrThrow(taskId);
    if (!QC_RESULT[result]) throw bad('Hasil QC tidak dikenal');
    if (task.status !== 'WAITING_QC') {
      throw bad(`Tugas belum siap diperiksa (status sekarang: ${TASK_STATUS[task.status]})`);
    }
    const trimmed = note ? String(note).trim().slice(0, 500) : null;
    if (result === 'FAIL' && !trimmed) throw bad('Catatan wajib diisi bila pekerjaan harus diulang');

    run(`INSERT INTO task_reviews (order_id, task_id, result, note, checked_by, checked_by_name, created_at)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
      task.order_id, taskId, result, trimmed, user ? user.id : null, user ? user.name : 'Sistem', now());

    setTaskStatus(taskId, result === 'PASS' ? 'COMPLETED' : 'IN_PROGRESS', { user, system: true });
    logTask(task.order_id,
      `QC ${task.service_name} (${task.unit_label}): ${QC_RESULT[result]}${trimmed ? ` — ${trimmed}` : ''}`,
      user ? user.name : null);

    return get('SELECT * FROM order_tasks WHERE id = ?', taskId);
  });
}

// Merapikan tugas yang masih terbuka saat staf memajukan status order.
// Perubahan status order adalah tindakan sadar staf, dan setiap tugas yang
// ikut berubah tetap tercatat di order_logs.
function closeOpenTasks(orderId, to, { user = null, includeQc = false } = {}) {
  const states = includeQc ? ['PENDING', 'IN_PROGRESS', 'WAITING_QC'] : ['PENDING', 'IN_PROGRESS'];
  const open = all(
    `SELECT id FROM order_tasks WHERE order_id = ? AND status IN (${states.map(() => '?').join(',')})`,
    orderId, ...states);
  for (const t of open) setTaskStatus(t.id, to, { user, system: true });
  return open.length;
}

module.exports = {
  TASK_STATUS, TASK_FLOW, TASK_OPEN, STATUS_FROM_ORDER, QC_RESULT,
  planUnits, syncOrderTasks, backfillExisting, backfillUnitCodes, nextUnitCode,
  listOrderTasks, listUnits, listStaffTasks, listQueue, listQcQueue,
  unitOrThrow, setRack, searchUnits,
  listTaskReviews, orderProgress, workloadOverview,
  taskOrThrow, setAssignee, setTaskStatus, reviewTask, closeOpenTasks,
};
