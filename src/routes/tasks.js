'use strict';
// API progress tracking: antrian pengerjaan, pembagian tugas multi-pengerja,
// dan pembaruan status tiap tugas.
//
// Aturan hak akses (admin selalu boleh):
//   - Menugaskan staf lain       : hanya admin.
//   - Mengambil tugas kosong     : staf mana pun, untuk dirinya sendiri.
//   - Melepas tugas              : pemiliknya sendiri, atau admin.
//   - Mengubah status tugas      : hanya pemiliknya. Tugas tanpa pemilik otomatis
//                                  menjadi milik staf yang memulainya.
//   - Memeriksa QC               : admin dan back office, termasuk atas
//                                  pekerjaannya sendiri.
//   - Mencatat lokasi rak          : front office dan back office.
//   - Mencari barang               : front office dan back office.
//   - Kurir tidak punya akses ke tugas produksi maupun lokasi barang.
const { get } = require('../db');
const { bad, forbidden, int, oneOf, str } = require('../lib/util');
const { requireRole } = require('../lib/auth');
const tasks = require('../services/tasks');
const orders = require('../services/orders');

const STAFF = requireRole('frontoffice', 'backoffice');
// QC dikerjakan back office; admin selalu diizinkan oleh requireRole.
const QC = requireRole('backoffice');
const MANAGEMENT = requireRole('backoffice');
const TASK_STATES = Object.keys(tasks.TASK_STATUS);

const isAdmin = (user) => user.role === 'admin';

// Tampilan balikan yang sama untuk setiap perubahan, supaya layar pemanggil
// bisa langsung menyegarkan daftar tugas sekaligus ringkasan progresnya.
function orderTaskView(orderId) {
  return {
    order_id: orderId,
    tasks: tasks.listOrderTasks(orderId),
    units: tasks.listUnits(orderId),
    progress: tasks.orderProgress(orderId),
  };
}

module.exports = (r) => {
  // ---------- Daftar ----------
  r.get('/api/orders/:id/tasks', STAFF, (ctx) => {
    const id = int(ctx.params.id, 'ID');
    orders.orderOrThrow(id);
    return orderTaskView(id);
  });

  // Antrian pengerjaan: tugas yang belum ada pemiliknya, jatuh tempo terdekat dulu.
  r.get('/api/tasks/queue', STAFF, () => tasks.listQueue());

  // Antrian QC: pekerjaan yang sudah ditandai selesai dan menunggu diperiksa.
  r.get('/api/tasks/qc-queue', STAFF, () => tasks.listQcQueue());

  // Ringkasan operasional khusus Admin dan Back Office.
  r.get('/api/tasks/overview', MANAGEMENT, () => tasks.workloadOverview());

  // Riwayat pemeriksaan satu tugas, termasuk pemeriksaan yang gagal.
  r.get('/api/tasks/:id/reviews', STAFF, (ctx) => {
    const taskId = int(ctx.params.id, 'ID');
    tasks.taskOrThrow(taskId);
    return tasks.listTaskReviews(taskId);
  });

  // Tugas milik staf yang sedang login.
  r.get('/api/my/tasks', STAFF, (ctx) =>
    tasks.listStaffTasks(ctx.user.id, { includeDone: String(ctx.query.done || '') === '1' }));

  // ---------- Penugasan ----------
  r.post('/api/tasks/:id/assign', STAFF, (ctx) => {
    const taskId = int(ctx.params.id, 'ID');
    const task = tasks.taskOrThrow(taskId);
    const raw = ctx.body.user_id;
    const target = raw === null || raw === undefined || raw === '' ? null : int(raw, 'Staf');

    if (!isAdmin(ctx.user)) {
      if (target !== null && target !== ctx.user.id) {
        throw forbidden('Hanya admin yang dapat menugaskan staf lain');
      }
      if (task.assigned_to && task.assigned_to !== ctx.user.id) {
        throw forbidden('Tugas ini sudah dipegang staf lain');
      }
    }
    if (target !== null) {
      const staff = get('SELECT role FROM users WHERE id = ?', target);
      if (staff && staff.role === 'kurir') throw bad('Kurir tidak menangani tugas produksi');
    }

    tasks.setAssignee(taskId, target, { user: ctx.user });
    return orderTaskView(task.order_id);
  });

  // ---------- Status pengerjaan ----------
  r.post('/api/tasks/:id/status', STAFF, (ctx) => {
    const taskId = int(ctx.params.id, 'ID');
    const task = tasks.taskOrThrow(taskId);
    const to = oneOf(ctx.body.status, 'Status tugas', TASK_STATES);
    const order = orders.orderOrThrow(task.order_id);
    if (orders.FINAL.includes(order.status)) {
      throw bad('Order sudah selesai atau dibatalkan, tugas tidak bisa diubah lagi');
    }

    if (!isAdmin(ctx.user)) {
      if (task.assigned_to && task.assigned_to !== ctx.user.id) {
        throw forbidden('Tugas ini dipegang staf lain');
      }
      if (!task.assigned_to) {
        // Staf yang memulai tugas kosong otomatis menjadi pemiliknya, supaya
        // tidak ada pekerjaan berjalan tanpa penanggung jawab.
        if (to !== 'IN_PROGRESS') throw bad('Ambil tugas ini terlebih dahulu sebelum mengubah statusnya');
        tasks.setAssignee(taskId, ctx.user.id, { user: ctx.user });
      }
    }

    tasks.setTaskStatus(taskId, to, { user: ctx.user });
    return orderTaskView(task.order_id);
  });

  // ---------- Lokasi penyimpanan barang ----------
  // Dipakai saat pelanggan datang mengambil sepatu: staf memindai QR pada label
  // atau mengetik kode barang. Kode order, nama pelanggan, nama sepatu, dan
  // nomor rak menjadi jalan cadangan bila labelnya hilang.
  r.get('/api/units/search', STAFF, (ctx) =>
    tasks.searchUnits(ctx.query.q, { limit: 30 }));

  r.post('/api/units/:id/rack', STAFF, (ctx) => {
    const unitId = int(ctx.params.id, 'ID');
    const unit = tasks.unitOrThrow(unitId);
    // Nomor rak boleh dikosongkan, misalnya saat sepatu diserahkan ke pelanggan.
    const rack = str(ctx.body.rack_location, 'Nomor rak', { required: false, max: 30 });

    tasks.setRack(unitId, rack, { user: ctx.user });
    return orderTaskView(unit.order_id);
  });

  // ---------- Quality control ----------
  // Pemeriksaan dilakukan per layanan oleh admin atau back office. Catatan
  // pemeriksa tersimpan lengkap dengan nama dan waktunya.
  r.post('/api/tasks/:id/review', QC, (ctx) => {
    const taskId = int(ctx.params.id, 'ID');
    const task = tasks.taskOrThrow(taskId);
    const result = oneOf(ctx.body.result, 'Hasil QC', Object.keys(tasks.QC_RESULT));
    const note = str(ctx.body.note, 'Catatan QC', { required: false, max: 500 });

    tasks.reviewTask(taskId, { result, note, user: ctx.user });
    return orderTaskView(task.order_id);
  });
};
