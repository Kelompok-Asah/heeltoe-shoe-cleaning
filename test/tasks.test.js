'use strict';
// Tes lapisan data progress tracking: pembentukan unit barang, pembagian tugas
// multi-pengerja, ketahanan penugasan saat order diedit, dan transisi status tugas.
// Jalankan: npm test
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sk-tasks-'));
process.env.DB_PATH = path.join(tmp, 'tasks.db');

const { db, all, get, run, migrate } = require('../src/db');
const { seed } = require('../src/seed');
const orders = require('../src/services/orders');
const tasks = require('../src/services/tasks');

let fo;
let bo;
const svc = (code) => get('SELECT id FROM services WHERE code = ?', code).id;
const customer = { name: 'Uji Coba', phone: '081200000001', address: 'Jl. Uji 1' };

before(() => {
  migrate();
  seed({ demoOrders: false });
  fo = get(`SELECT id, name, role FROM users WHERE username = 'fo'`);
  bo = get(`SELECT id, name, role FROM users WHERE username = 'bo'`);
});

after(() => {
  // Windows menolak menghapus file SQLite yang koneksinya masih terbuka.
  db.close();
  fs.rmSync(tmp, { recursive: true, force: true });
});

test('migrasi menyiapkan tabel tugas, QC, ulasan pelanggan, dan menaikkan user_version', () => {
  assert.equal(get('PRAGMA user_version').user_version, 5);
  const names = all(`SELECT name FROM sqlite_master WHERE type = 'table'`).map((r) => r.name);
  assert.ok(names.includes('analytics_fact'), 'tabel analytics_fact harus ada');
  assert.ok(names.includes('order_units'), 'tabel order_units harus ada');
  assert.ok(names.includes('order_tasks'), 'tabel order_tasks harus ada');
  assert.ok(names.includes('task_reviews'), 'tabel task_reviews harus ada');
  assert.ok(names.includes('customer_reviews'), 'tabel customer_reviews harus ada');
  assert.ok(!names.includes('order_tasks_v3'), 'tabel sementara migrasi harus sudah hilang');
});

test('kode barang yang kosong terisi ulang saat aplikasi dijalankan', () => {
  const id = orders.createOrder({
    customer, items: [{ service_id: svc('FAST'), shoe: 'Sepatu tanpa kode', qty: 1 }], user: fo,
  });
  // Tiru data yang lolos dari migrasi dengan kode belum terisi.
  run('UPDATE order_units SET code = NULL WHERE order_id = ?', id);
  assert.equal(tasks.listUnits(id)[0].code, null);

  migrate();

  const kode = tasks.listUnits(id)[0].code;
  assert.match(kode, /^BRG-\d{5}$/, 'migrate() mengisi kode yang tertinggal');
});

test('tiap barang mendapat kode unik global untuk ditempel', () => {
  const satu = orders.createOrder({
    customer,
    items: [
      { service_id: svc('DEEP'), shoe: 'Nike Pegasus', qty: 1 },
      { service_id: svc('FAST'), shoe: 'Asics Gel', qty: 1 },
    ],
    user: fo,
  });
  const dua = orders.createOrder({
    customer: { name: 'Pelanggan Lain', phone: '081200000002' },
    items: [{ service_id: svc('DEEP'), shoe: 'Nike Pegasus', qty: 1 }],
    user: fo,
  });

  const unitsSatu = tasks.listUnits(satu);
  const unitsDua = tasks.listUnits(dua);
  const semua = [...unitsSatu, ...unitsDua];

  assert.ok(semua.every((u) => /^BRG-\d{5}$/.test(u.code)), 'format kode BRG-00001');
  assert.equal(new Set(semua.map((u) => u.code)).size, semua.length, 'kode tidak boleh kembar');

  // Sepatu bermerek sama milik pelanggan berbeda harus tetap terbedakan.
  assert.equal(unitsSatu[0].label, unitsDua[0].label);
  assert.notEqual(unitsSatu[0].code, unitsDua[0].code);
});

test('satu barang dengan dua layanan menjadi satu unit dan dua tugas', () => {
  const id = orders.createOrder({
    customer,
    items: [
      { service_id: svc('DEEP'), shoe: 'Adidas Samba cokelat', qty: 1 },
      { service_id: svc('RGLU'), shoe: 'Adidas Samba cokelat', qty: 1 },
    ],
    user: fo,
  });
  const units = tasks.listUnits(id);
  const list = tasks.listOrderTasks(id);
  assert.equal(units.length, 1, 'nama barang sama harus menjadi satu unit');
  assert.equal(list.length, 2, 'dua layanan pada barang yang sama menjadi dua tugas');
  assert.equal(new Set(list.map((t) => t.unit_id)).size, 1);
  assert.ok(list.every((t) => t.status === 'PENDING'));
});

test('dua barang berbeda menjadi dua unit terpisah', () => {
  const id = orders.createOrder({
    customer,
    items: [
      { service_id: svc('UNYL'), shoe: 'Converse Chuck 70 putih', qty: 1 },
      { service_id: svc('FAST'), shoe: 'Vans Old Skool hitam', qty: 1 },
    ],
    user: fo,
  });
  assert.equal(tasks.listUnits(id).length, 2);
  assert.equal(tasks.listOrderTasks(id).length, 2);
});

test('qty lebih dari satu memecah barang menjadi beberapa unit', () => {
  const id = orders.createOrder({
    customer,
    items: [
      { service_id: svc('DEEP'), shoe: 'Nike Air Force 1 putih', qty: 3 },
      { service_id: svc('WREP'), shoe: 'Nike Air Force 1 putih', qty: 1 },
    ],
    user: fo,
  });
  const units = tasks.listUnits(id);
  const list = tasks.listOrderTasks(id);
  assert.equal(units.length, 3, 'qty terbanyak menentukan jumlah unit');
  assert.equal(list.length, 4, '3 tugas cuci + 1 tugas water repellent');
  // Hanya unit pertama yang mendapat layanan tambahan.
  const extra = list.filter((t) => t.service_name === 'Water Repellent');
  assert.equal(extra.length, 1);
  assert.equal(extra[0].unit_ordinal, 0);
});

test('baris layanan yang sama dicatat dua kali tidak melanggar keunikan tugas', () => {
  const id = orders.createOrder({
    customer,
    items: [
      { service_id: svc('FAST'), shoe: 'Sepatu kembar', qty: 1 },
      { service_id: svc('FAST'), shoe: 'Sepatu kembar', qty: 1 },
    ],
    user: fo,
  });
  assert.equal(tasks.listUnits(id).length, 2, 'dua baris layanan sama menjadi dua unit');
  assert.equal(tasks.listOrderTasks(id).length, 2);
});

test('pembagian tugas: satu pesanan, dua staf berbeda', () => {
  const id = orders.createOrder({
    customer,
    items: [
      { service_id: svc('DEEP'), shoe: 'Adidas Samba hitam', qty: 1 },
      { service_id: svc('RGLU'), shoe: 'Adidas Samba hitam', qty: 1 },
    ],
    user: fo,
  });
  const [cuci, reparasi] = tasks.listOrderTasks(id);
  tasks.setAssignee(cuci.id, bo.id);
  tasks.setAssignee(reparasi.id, fo.id);

  const after2 = tasks.listOrderTasks(id);
  assert.equal(after2.find((t) => t.id === cuci.id).assigned_to, bo.id);
  assert.equal(after2.find((t) => t.id === reparasi.id).assigned_to, fo.id);
  assert.equal(after2.find((t) => t.id === cuci.id).staff_name, bo.name);
});

test('penugasan ke staf yang tidak ada ditolak', () => {
  const id = orders.createOrder({
    customer, items: [{ service_id: svc('FAST'), shoe: 'Sepatu uji', qty: 1 }], user: fo,
  });
  const [t1] = tasks.listOrderTasks(id);
  assert.throws(() => tasks.setAssignee(t1.id, 999999), /Staf tidak ditemukan/);
});

test('alur tugas: Menunggu -> Sedang dikerjakan -> Menunggu QC -> Lolos QC', () => {
  const id = orders.createOrder({
    customer, items: [{ service_id: svc('FAST'), shoe: 'Sepatu alur', qty: 1 }], user: fo,
  });
  const [t1] = tasks.listOrderTasks(id);

  const working = tasks.setTaskStatus(t1.id, 'IN_PROGRESS');
  assert.equal(working.status, 'IN_PROGRESS');
  assert.ok(working.started_at, 'started_at terisi saat tugas dimulai');

  const waiting = tasks.setTaskStatus(t1.id, 'WAITING_QC');
  assert.equal(waiting.status, 'WAITING_QC', 'pekerja menandai selesai, menunggu diperiksa');

  const passed = tasks.reviewTask(t1.id, { result: 'PASS', note: 'Bersih merata', user: bo });
  assert.equal(passed.status, 'COMPLETED');
  assert.ok(passed.finished_at, 'finished_at terisi saat lolos QC');
  assert.equal(passed.started_at, working.started_at, 'started_at tidak tertimpa');
});

test('QC gagal mengembalikan tugas untuk dikerjakan ulang dan catatannya tersimpan', () => {
  const id = orders.createOrder({
    customer, items: [{ service_id: svc('DEEP'), shoe: 'Sepatu QC', qty: 1 }], user: fo,
  });
  const [t1] = tasks.listOrderTasks(id);
  tasks.setAssignee(t1.id, bo.id);
  tasks.setTaskStatus(t1.id, 'IN_PROGRESS');
  tasks.setTaskStatus(t1.id, 'WAITING_QC');

  const gagal = tasks.reviewTask(t1.id, {
    result: 'FAIL', note: 'Masih ada noda di bagian tumit', user: fo,
  });
  assert.equal(gagal.status, 'IN_PROGRESS', 'tugas kembali dikerjakan');
  assert.equal(gagal.assigned_to, bo.id, 'penanggung jawab tidak berubah');

  // Diulang, lalu lolos. Kedua pemeriksaan harus tersimpan sebagai riwayat.
  tasks.setTaskStatus(t1.id, 'WAITING_QC');
  tasks.reviewTask(t1.id, { result: 'PASS', note: 'Sudah bersih', user: fo });

  const riwayat = tasks.listTaskReviews(t1.id);
  assert.equal(riwayat.length, 2, 'riwayat pemeriksaan tidak ditimpa');
  assert.equal(riwayat[0].result, 'PASS');
  assert.equal(riwayat[1].result, 'FAIL');
  assert.equal(riwayat[1].note, 'Masih ada noda di bagian tumit');
  assert.equal(riwayat[1].checked_by_name, fo.name, 'nama pemeriksa tercatat');
  assert.ok(riwayat[1].created_at, 'waktu pemeriksaan tercatat');

  const terakhir = tasks.listOrderTasks(id)[0];
  assert.equal(terakhir.qc_result, 'PASS', 'tugas membawa hasil QC terakhirnya');
  assert.equal(terakhir.qc_count, 2);
});

test('QC menolak catatan kosong saat pekerjaan dinyatakan harus diulang', () => {
  const id = orders.createOrder({
    customer, items: [{ service_id: svc('FAST'), shoe: 'Sepatu tanpa catatan', qty: 1 }], user: fo,
  });
  const [t1] = tasks.listOrderTasks(id);
  tasks.setTaskStatus(t1.id, 'IN_PROGRESS');
  tasks.setTaskStatus(t1.id, 'WAITING_QC');

  assert.throws(
    () => tasks.reviewTask(t1.id, { result: 'FAIL', note: '   ', user: bo }),
    /Catatan wajib diisi/);
});

test('tugas yang belum ditandai selesai tidak bisa diperiksa QC', () => {
  const id = orders.createOrder({
    customer, items: [{ service_id: svc('FAST'), shoe: 'Sepatu belum siap', qty: 1 }], user: fo,
  });
  const [t1] = tasks.listOrderTasks(id);
  assert.throws(
    () => tasks.reviewTask(t1.id, { result: 'PASS', user: bo }),
    /belum siap diperiksa/);
});

test('lompatan status tugas yang tidak sah ditolak', () => {
  const id = orders.createOrder({
    customer, items: [{ service_id: svc('FAST'), shoe: 'Sepatu lompat', qty: 1 }], user: fo,
  });
  const [t1] = tasks.listOrderTasks(id);
  assert.throws(() => tasks.setTaskStatus(t1.id, 'COMPLETED'), /Tidak bisa mengubah tugas/);
  assert.throws(() => tasks.setTaskStatus(t1.id, 'ENTAH'), /Status tugas tidak dikenal/);
});

test('mengedit item order tidak menghapus penugasan, status, dan nomor rak', () => {
  const id = orders.createOrder({
    customer,
    items: [
      { service_id: svc('DEEP'), shoe: 'Puma Suede biru', qty: 1 },
      { service_id: svc('RGLU'), shoe: 'Puma Suede biru', qty: 1 },
    ],
    user: fo,
  });
  const before2 = tasks.listOrderTasks(id);
  const cuci = before2.find((t) => t.service_name === 'Deep Clean');
  tasks.setAssignee(cuci.id, bo.id);
  tasks.setTaskStatus(cuci.id, 'IN_PROGRESS');
  // Kolom rak milik fitur pencarian lokasi barang; diuji agar edit item tidak menghapusnya.
  run('UPDATE order_units SET rack_location = ? WHERE id = ?', 'R-02-15', cuci.unit_id);

  // Pelanggan membatalkan reparasi, cuci tetap jalan.
  orders.updateOrder(id, { items: [{ service_id: svc('DEEP'), shoe: 'Puma Suede biru', qty: 1 }] }, fo);

  const after2 = tasks.listOrderTasks(id);
  assert.equal(after2.length, 1, 'tugas reparasi ikut terhapus');
  assert.equal(after2[0].id, cuci.id, 'tugas cuci tetap baris yang sama');
  assert.equal(after2[0].assigned_to, bo.id, 'penugasan staf bertahan');
  assert.equal(after2[0].status, 'IN_PROGRESS', 'status pengerjaan bertahan');
  assert.equal(after2[0].rack_location, 'R-02-15', 'nomor rak bertahan');
});

test('ringkasan progres menghitung tugas selesai', () => {
  const id = orders.createOrder({
    customer,
    items: [
      { service_id: svc('DEEP'), shoe: 'New Balance 550', qty: 1 },
      { service_id: svc('RGLU'), shoe: 'New Balance 550', qty: 1 },
    ],
    user: fo,
  });
  const list = tasks.listOrderTasks(id);
  assert.deepEqual(
    { ...tasks.orderProgress(id) },
    {
      total: 2, done: 0, working: 0, waiting_qc: 0, pending: 2, cancelled: 0, open: 2,
      all_done: false, percent: 0, suggested_status: null,
    });

  const selesaikan = (taskId) => {
    tasks.setTaskStatus(taskId, 'IN_PROGRESS');
    tasks.setTaskStatus(taskId, 'WAITING_QC');
    tasks.reviewTask(taskId, { result: 'PASS', user: bo });
  };

  selesaikan(list[0].id);
  assert.equal(tasks.orderProgress(id).percent, 50);
  assert.equal(tasks.orderProgress(id).all_done, false);

  selesaikan(list[1].id);
  const p = tasks.orderProgress(id);
  assert.equal(p.percent, 100);
  assert.equal(p.all_done, true, 'semua tugas selesai menjadi penanda order siap naik status');
});

test('backfill mengisi tugas data lama dengan status turunan status order', () => {
  const id = orders.createOrder({
    customer, items: [{ service_id: svc('DEEP'), shoe: 'Sepatu lama', qty: 1 }], user: fo,
  });
  // Tiru kondisi database sebelum fitur ini ada: order berjalan tanpa baris tugas.
  run('DELETE FROM order_tasks WHERE order_id = ?', id);
  run('DELETE FROM order_units WHERE order_id = ?', id);
  orders.changeStatus(id, 'WASHING', { user: bo });
  assert.equal(tasks.listOrderTasks(id).length, 0);

  tasks.backfillExisting();

  const list = tasks.listOrderTasks(id);
  assert.equal(list.length, 1, 'tugas dibuat untuk order lama');
  assert.equal(list[0].status, 'IN_PROGRESS', 'order yang sedang dicuci menghasilkan tugas berjalan');
});
