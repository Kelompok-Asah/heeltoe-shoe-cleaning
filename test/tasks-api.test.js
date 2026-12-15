'use strict';
// Tes API progress tracking: pembagian tugas multi-pengerja, pembaruan status
// tiap tugas, dan pembatasan hak akses per peran.
// Jalankan: npm test
const { test, before, after } = require('node:test');
const assert = require('node:assert/strict');
const { spawn } = require('node:child_process');
const path = require('node:path');
const fs = require('node:fs');
const os = require('node:os');

const PORT = 3000 + Math.floor(Math.random() * 1000) + 2500;
const BASE = `http://127.0.0.1:${PORT}`;
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'sk-tasks-api-'));
let proc;

async function api(method, url, body, cookie) {
  const res = await fetch(BASE + url, {
    method,
    headers: { ...(body ? { 'Content-Type': 'application/json' } : {}), ...(cookie ? { Cookie: cookie } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  const data = await res.json();
  return { status: res.status, data, cookie: (res.headers.get('set-cookie') || '').split(';')[0] };
}
async function login(u, p) {
  const r = await api('POST', '/api/auth/login', { username: u, password: p });
  assert.equal(r.status, 200, JSON.stringify(r.data));
  return r.cookie;
}

let admin, fo, bo, kurir;
let foId, boId;
let svc = {};

// Satu sepatu dengan dua layanan: skenario inti pembagian tugas multi-pengerja.
async function newOrder(shoe = 'Adidas Samba cokelat') {
  const r = await api('POST', '/api/orders', {
    customer: { name: 'Pelanggan Uji', phone: '081288880001', address: 'Jl. Uji 2' },
    items: [
      { service_id: svc.DEEP, shoe, qty: 1 },
      { service_id: svc.RGLU, shoe, qty: 1 },
    ],
  }, fo);
  assert.equal(r.status, 200, JSON.stringify(r.data));
  return r.data;
}

before(async () => {
  proc = spawn(process.execPath, ['--disable-warning=ExperimentalWarning', path.join(__dirname, '..', 'server.js')], {
    env: { ...process.env, GROQ_API_KEY: '', PORT: String(PORT), HOST: '127.0.0.1', DB_PATH: path.join(tmp, 'test.db'), SEED_DEMO: '0' },
    stdio: ['ignore', 'pipe', 'inherit'],
  });
  await new Promise((resolve, reject) => {
    proc.stdout.on('data', (d) => { if (String(d).includes('berjalan')) resolve(); });
    proc.on('exit', (c) => reject(new Error('server exit ' + c)));
  });
  admin = await login('admin', 'admin123');
  fo = await login('fo', 'fo123');
  bo = await login('bo', 'bo123');
  kurir = await login('kurir1', 'kurir123');

  const users = (await api('GET', '/api/users', null, admin)).data;
  foId = users.find((u) => u.username === 'fo').id;
  boId = users.find((u) => u.username === 'bo').id;
  for (const s of (await api('GET', '/api/public/services')).data) svc[s.code] = s.id;
});

after(async () => {
  if (proc && proc.exitCode === null && proc.signalCode === null) {
    const exited = new Promise((resolve) => proc.once('exit', resolve));
    proc.kill();
    await exited;
  }
  await fs.promises.rm(tmp, { recursive: true, force: true, maxRetries: 10, retryDelay: 200 });
});

test('order baru otomatis memiliki tugas, kurir tidak boleh mengaksesnya', async () => {
  const order = await newOrder();
  assert.equal(order.tasks.length, 2, 'detail order ikut membawa daftar tugas');
  assert.equal(order.units.length, 1, 'dua layanan pada satu sepatu = satu unit barang');
  assert.equal(order.progress.total, 2);

  const r = await api('GET', `/api/orders/${order.id}/tasks`, null, bo);
  assert.equal(r.status, 200);
  assert.equal(r.data.tasks.length, 2);

  assert.equal((await api('GET', `/api/orders/${order.id}/tasks`, null, kurir)).status, 403);
  assert.equal((await api('GET', `/api/orders/${order.id}/tasks`)).status, 401);
});

test('admin membagi satu pesanan kepada dua staf berbeda', async () => {
  const order = await newOrder();
  const [cuci, reparasi] = order.tasks;

  const a = await api('POST', `/api/tasks/${cuci.id}/assign`, { user_id: boId }, admin);
  assert.equal(a.status, 200, JSON.stringify(a.data));
  const b = await api('POST', `/api/tasks/${reparasi.id}/assign`, { user_id: foId }, admin);
  assert.equal(b.status, 200);

  const list = b.data.tasks;
  assert.equal(list.find((t) => t.id === cuci.id).assigned_to, boId);
  assert.equal(list.find((t) => t.id === reparasi.id).assigned_to, foId);
  assert.equal(list.find((t) => t.id === cuci.id).staff_name, 'Dimas (Back Office)');
});

test('staf tidak boleh menugaskan staf lain, tetapi boleh mengambil tugas kosong', async () => {
  const order = await newOrder();
  const [cuci] = order.tasks;

  const tolak = await api('POST', `/api/tasks/${cuci.id}/assign`, { user_id: boId }, fo);
  assert.equal(tolak.status, 403, 'fo tidak boleh menugaskan bo');

  const ambil = await api('POST', `/api/tasks/${cuci.id}/assign`, { user_id: foId }, fo);
  assert.equal(ambil.status, 200, 'fo boleh mengambil tugas kosong untuk dirinya');
  assert.equal(ambil.data.tasks.find((t) => t.id === cuci.id).assigned_to, foId);

  const rebut = await api('POST', `/api/tasks/${cuci.id}/assign`, { user_id: boId }, bo);
  assert.equal(rebut.status, 403, 'bo tidak boleh merebut tugas milik fo');

  const lepas = await api('POST', `/api/tasks/${cuci.id}/assign`, { user_id: null }, fo);
  assert.equal(lepas.status, 200, 'pemilik boleh melepas tugasnya sendiri');
  assert.equal(lepas.data.tasks.find((t) => t.id === cuci.id).assigned_to, null);
});

test('kurir tidak bisa ditugaskan ke pekerjaan produksi', async () => {
  const order = await newOrder();
  const users = (await api('GET', '/api/users', null, admin)).data;
  const kurirId = users.find((u) => u.username === 'kurir1').id;
  const r = await api('POST', `/api/tasks/${order.tasks[0].id}/assign`, { user_id: kurirId }, admin);
  assert.equal(r.status, 400);
  assert.match(r.data.error || '', /Kurir tidak menangani/);
});

test('alur tugas lewat API: dikerjakan, ditandai selesai, lalu diperiksa QC', async () => {
  const order = await newOrder();
  const [cuci] = order.tasks;
  await api('POST', `/api/tasks/${cuci.id}/assign`, { user_id: boId }, admin);

  const mulai = await api('POST', `/api/tasks/${cuci.id}/status`, { status: 'IN_PROGRESS' }, bo);
  assert.equal(mulai.status, 200, JSON.stringify(mulai.data));
  const berjalan = mulai.data.tasks.find((t) => t.id === cuci.id);
  assert.equal(berjalan.status, 'IN_PROGRESS');
  assert.equal(berjalan.status_label, 'Sedang dikerjakan');
  assert.ok(berjalan.started_at);

  // Pekerja menandai pekerjaannya selesai; belum terhitung beres.
  const tandai = await api('POST', `/api/tasks/${cuci.id}/status`, { status: 'WAITING_QC' }, bo);
  assert.equal(tandai.status, 200);
  assert.equal(tandai.data.progress.waiting_qc, 1);
  assert.equal(tandai.data.progress.done, 0, 'menunggu QC belum terhitung selesai');

  const qc = await api('POST', `/api/tasks/${cuci.id}/review`,
    { result: 'PASS', note: 'Hasil cuci rapi, tidak ada noda tersisa' }, bo);
  assert.equal(qc.status, 200, JSON.stringify(qc.data));
  const diperiksa = qc.data.tasks.find((t) => t.id === cuci.id);
  assert.equal(diperiksa.status, 'COMPLETED');
  assert.equal(diperiksa.status_label, 'Lolos QC');
  assert.equal(diperiksa.qc_result, 'PASS');
  assert.equal(diperiksa.qc_by, 'Dimas (Back Office)');
  assert.ok(diperiksa.qc_at, 'tanggal pemeriksaan tercatat');
  assert.equal(qc.data.progress.done, 1);
  assert.equal(qc.data.progress.percent, 50);
});

test('QC gagal mengembalikan pekerjaan, riwayat pemeriksaan tersimpan lengkap', async () => {
  const order = await newOrder('Mizuno Runner');
  const [cuci] = order.tasks;
  await api('POST', `/api/tasks/${cuci.id}/assign`, { user_id: boId }, admin);
  await api('POST', `/api/tasks/${cuci.id}/status`, { status: 'IN_PROGRESS' }, bo);
  await api('POST', `/api/tasks/${cuci.id}/status`, { status: 'WAITING_QC' }, bo);

  const kosong = await api('POST', `/api/tasks/${cuci.id}/review`, { result: 'FAIL' }, admin);
  assert.equal(kosong.status, 400, 'alasan wajib diisi saat pekerjaan ditolak');

  const gagal = await api('POST', `/api/tasks/${cuci.id}/review`,
    { result: 'FAIL', note: 'Midsole masih kuning, mohon diulang' }, admin);
  assert.equal(gagal.status, 200, JSON.stringify(gagal.data));
  assert.equal(gagal.data.tasks.find((t) => t.id === cuci.id).status, 'IN_PROGRESS');

  await api('POST', `/api/tasks/${cuci.id}/status`, { status: 'WAITING_QC' }, bo);
  await api('POST', `/api/tasks/${cuci.id}/review`, { result: 'PASS', note: 'Sudah bersih' }, admin);

  const riwayat = await api('GET', `/api/tasks/${cuci.id}/reviews`, null, bo);
  assert.equal(riwayat.status, 200);
  assert.equal(riwayat.data.length, 2);
  assert.equal(riwayat.data[0].result, 'PASS');
  assert.equal(riwayat.data[1].result, 'FAIL');
  assert.equal(riwayat.data[1].note, 'Midsole masih kuning, mohon diulang');
  assert.equal(riwayat.data[1].checked_by_name, 'Pemilik (Admin)');
});

test('front office tidak boleh QC, antrian QC memuat pekerjaan siap periksa', async () => {
  const order = await newOrder('Hoka Clifton');
  const [cuci] = order.tasks;
  await api('POST', `/api/tasks/${cuci.id}/assign`, { user_id: boId }, admin);
  await api('POST', `/api/tasks/${cuci.id}/status`, { status: 'IN_PROGRESS' }, bo);
  await api('POST', `/api/tasks/${cuci.id}/status`, { status: 'WAITING_QC' }, bo);

  const tolak = await api('POST', `/api/tasks/${cuci.id}/review`, { result: 'PASS' }, fo);
  assert.equal(tolak.status, 403, 'front office tidak menangani QC');

  const antrian = await api('GET', '/api/tasks/qc-queue', null, bo);
  assert.equal(antrian.status, 200);
  assert.ok(antrian.data.some((t) => t.id === cuci.id), 'tugas siap periksa masuk antrian QC');

  await api('POST', `/api/tasks/${cuci.id}/review`, { result: 'PASS', note: 'Oke' }, bo);
  const sesudah = await api('GET', '/api/tasks/qc-queue', null, bo);
  assert.ok(!sesudah.data.some((t) => t.id === cuci.id), 'yang sudah diperiksa keluar dari antrian');
});

test('tiap barang punya kode unik yang terbawa sampai daftar tugas', async () => {
  const satu = await newOrder('Nike Air Max');
  const dua = await newOrder('Nike Air Max');

  const kodeSatu = satu.units[0].code;
  const kodeDua = dua.units[0].code;

  assert.match(kodeSatu, /^BRG-\d{5}$/);
  assert.notEqual(kodeSatu, kodeDua, 'sepatu bermerek sama tetap punya kode berbeda');
  assert.ok(satu.tasks.every((t) => t.unit_code === kodeSatu), 'tugas membawa kode barangnya');
});

test('staf lain tidak boleh mengubah status tugas yang bukan miliknya', async () => {
  const order = await newOrder();
  const [cuci] = order.tasks;
  await api('POST', `/api/tasks/${cuci.id}/assign`, { user_id: boId }, admin);

  const r = await api('POST', `/api/tasks/${cuci.id}/status`, { status: 'IN_PROGRESS' }, fo);
  assert.equal(r.status, 403);

  const olehAdmin = await api('POST', `/api/tasks/${cuci.id}/status`, { status: 'IN_PROGRESS' }, admin);
  assert.equal(olehAdmin.status, 200, 'admin tetap boleh menimpa');
});

test('tugas kosong otomatis menjadi milik staf yang memulainya', async () => {
  const order = await newOrder();
  const [cuci] = order.tasks;

  const langsungSelesai = await api('POST', `/api/tasks/${cuci.id}/status`, { status: 'COMPLETED' }, bo);
  assert.equal(langsungSelesai.status, 400, 'tidak boleh menyelesaikan tugas yang belum diambil');

  const mulai = await api('POST', `/api/tasks/${cuci.id}/status`, { status: 'IN_PROGRESS' }, bo);
  assert.equal(mulai.status, 200);
  assert.equal(mulai.data.tasks.find((t) => t.id === cuci.id).assigned_to, boId);
});

test('status tugas tidak valid dan lompatan alur ditolak', async () => {
  const order = await newOrder();
  const [cuci] = order.tasks;
  await api('POST', `/api/tasks/${cuci.id}/assign`, { user_id: boId }, admin);

  const salah = await api('POST', `/api/tasks/${cuci.id}/status`, { status: 'ENTAH' }, bo);
  assert.equal(salah.status, 400);

  const lompat = await api('POST', `/api/tasks/${cuci.id}/status`, { status: 'COMPLETED' }, bo);
  assert.equal(lompat.status, 400);
  assert.match(lompat.data.error || '', /Tidak bisa mengubah tugas/);
});

test('daftar tugas saya hanya berisi tugas milik sendiri', async () => {
  const order = await newOrder('Puma Suede hijau');
  const [cuci, reparasi] = order.tasks;
  await api('POST', `/api/tasks/${cuci.id}/assign`, { user_id: boId }, admin);
  await api('POST', `/api/tasks/${reparasi.id}/assign`, { user_id: foId }, admin);

  const milikBo = (await api('GET', '/api/my/tasks', null, bo)).data;
  assert.ok(milikBo.some((t) => t.id === cuci.id));
  assert.ok(!milikBo.some((t) => t.id === reparasi.id), 'tugas milik fo tidak ikut muncul');
  assert.ok(milikBo.every((t) => t.order_code && t.unit_label), 'bawa konteks order dan nama barang');
});

test('antrian memuat tugas yang belum ada pemiliknya', async () => {
  const order = await newOrder('Reebok Club C');
  const antrian = (await api('GET', '/api/tasks/queue', null, fo)).data;
  const kode = antrian.filter((t) => t.order_code === order.code);
  assert.equal(kode.length, 2, 'dua tugas tanpa pemilik masuk antrian');

  await api('POST', `/api/tasks/${order.tasks[0].id}/assign`, { user_id: boId }, admin);
  const sesudah = (await api('GET', '/api/tasks/queue', null, fo)).data;
  assert.equal(sesudah.filter((t) => t.order_code === order.code).length, 1,
    'tugas yang sudah ada pemiliknya keluar dari antrian');
});

test('semua tugas selesai memunculkan saran kenaikan status order', async () => {
  const order = await newOrder('Nike Dunk Low');
  await api('POST', `/api/orders/${order.id}/status`, { status: 'WASHING' }, bo);

  for (const t of order.tasks) {
    await api('POST', `/api/tasks/${t.id}/assign`, { user_id: boId }, admin);
    await api('POST', `/api/tasks/${t.id}/status`, { status: 'IN_PROGRESS' }, bo);
  }
  const belum = (await api('GET', `/api/orders/${order.id}/tasks`, null, bo)).data;
  assert.equal(belum.progress.suggested_status, null, 'belum disarankan selagi ada tugas berjalan');

  for (const t of order.tasks) {
    await api('POST', `/api/tasks/${t.id}/status`, { status: 'WAITING_QC' }, bo);
  }
  const menungguQc = (await api('GET', `/api/orders/${order.id}/tasks`, null, bo)).data;
  assert.equal(menungguQc.progress.suggested_status, null, 'belum disarankan selagi menunggu QC');

  let akhir;
  for (const t of order.tasks) {
    akhir = await api('POST', `/api/tasks/${t.id}/review`, { result: 'PASS', note: 'Oke' }, bo);
  }
  assert.equal(akhir.data.progress.all_done, true);
  assert.equal(akhir.data.progress.percent, 100);
  assert.equal(akhir.data.progress.suggested_status, 'QC', 'saran muncul, bukan perubahan otomatis');

  const masihWashing = (await api('GET', `/api/orders/${order.id}`, null, bo)).data;
  assert.equal(masihWashing.status, 'WASHING', 'status order tetap menunggu konfirmasi staf');
});

test('menaikkan status order merapikan tugas yang tertinggal dan tercatat di riwayat', async () => {
  const order = await newOrder('Vans Authentic');
  await api('POST', `/api/orders/${order.id}/status`, { status: 'WASHING' }, bo);

  const qc = await api('POST', `/api/orders/${order.id}/status`, { status: 'QC' }, bo);
  assert.equal(qc.status, 200, JSON.stringify(qc.data));
  const saatQc = (await api('GET', `/api/orders/${order.id}/tasks`, null, bo)).data;
  assert.ok(saatQc.tasks.every((t) => t.status === 'WAITING_QC'),
    'pekerjaan yang belum ditandai ikut menunggu diperiksa');

  await api('POST', `/api/orders/${order.id}/status`, { status: 'READY' }, bo);
  const saatReady = (await api('GET', `/api/orders/${order.id}/tasks`, null, bo)).data;
  assert.ok(saatReady.tasks.every((t) => t.status === 'COMPLETED'),
    'order lolos QC menutup sisa pemeriksaan');

  const detail = (await api('GET', `/api/orders/${order.id}`, null, bo)).data;
  const jejak = detail.logs.filter((l) => /^Tugas /.test(l.note || ''));
  assert.equal(jejak.length, 4, 'tiap perubahan tugas meninggalkan catatan');
});

test('order yang sudah selesai menolak perubahan tugas', async () => {
  const order = await newOrder('Onitsuka Tiger');
  await api('POST', `/api/orders/${order.id}/status`, { status: 'CANCELLED' }, fo);

  const sesudah = (await api('GET', `/api/orders/${order.id}/tasks`, null, bo)).data;
  assert.ok(sesudah.tasks.every((t) => t.status === 'CANCELLED'), 'tugas ikut dibatalkan');

  const r = await api('POST', `/api/tasks/${order.tasks[0].id}/status`, { status: 'IN_PROGRESS' }, admin);
  assert.equal(r.status, 400);
});

// ---------- Lokasi penyimpanan dan pencarian barang ----------

test('staf menyimpan nomor rak dan menemukannya kembali lewat kode barang', async () => {
  const order = await newOrder('New Balance 574 abu');
  const unit = order.units[0];
  assert.ok(unit.code, 'barang punya kode untuk ditempel');

  const simpan = await api('POST', `/api/units/${unit.id}/rack`, { rack_location: 'R-02-15' }, fo);
  assert.equal(simpan.status, 200, JSON.stringify(simpan.data));
  assert.equal(simpan.data.units[0].rack_location, 'R-02-15');

  const cari = await api('GET', `/api/units/search?q=${encodeURIComponent(unit.code)}`, null, fo);
  assert.equal(cari.status, 200);
  assert.equal(cari.data.length, 1, 'kode barang bersifat unik');
  assert.equal(cari.data[0].id, unit.id);
  assert.equal(cari.data[0].rack_location, 'R-02-15');
  assert.equal(cari.data[0].label, 'New Balance 574 abu');
  assert.equal(cari.data[0].customer_name, 'Pelanggan Uji');
  assert.equal(cari.data[0].task_total, 2, 'dua layanan pada barang ini');
  assert.equal(cari.data[0].task_done, 0);
  assert.equal(cari.data[0].ready, false, 'belum ada pekerjaan yang lolos QC');

  const spasi = await api('POST', `/api/units/${unit.id}/rack`, { rack_location: '  R-03-01  ' }, bo);
  assert.equal(spasi.data.units[0].rack_location, 'R-03-01', 'spasi berlebih dirapikan');

  const panjang = await api('POST', `/api/units/${unit.id}/rack`, { rack_location: 'R'.repeat(31) }, fo);
  assert.equal(panjang.status, 400, 'nomor rak dibatasi 30 karakter');
});

test('pencarian barang juga menerima kode order, nama pelanggan, nama sepatu, dan nomor rak', async () => {
  const order = await newOrder('Converse Chuck 70 hitam');
  const unit = order.units[0];
  await api('POST', `/api/units/${unit.id}/rack`, { rack_location: 'RAK-UJI-9' }, fo);

  const lewatKodeOrder = await api('GET', `/api/units/search?q=${order.code}`, null, fo);
  assert.ok(lewatKodeOrder.data.some((u) => u.id === unit.id), 'ditemukan lewat kode order');
  assert.equal(lewatKodeOrder.data[0].order_code, order.code);

  const lewatNamaSepatu = await api('GET', '/api/units/search?q=chuck%2070', null, fo);
  assert.ok(lewatNamaSepatu.data.some((u) => u.id === unit.id), 'ditemukan lewat nama sepatu');

  const lewatRak = await api('GET', '/api/units/search?q=RAK-UJI-9', null, bo);
  assert.ok(lewatRak.data.some((u) => u.id === unit.id), 'ditemukan lewat nomor rak');

  const lewatPelanggan = await api('GET', '/api/units/search?q=pelanggan%20uji', null, fo);
  assert.ok(lewatPelanggan.data.some((u) => u.id === unit.id), 'ditemukan lewat nama pelanggan');

  const kosong = await api('GET', '/api/units/search?q=', null, fo);
  assert.deepEqual(kosong.data, [], 'kata kunci kosong tidak membanjiri hasil');

  const takAda = await api('GET', '/api/units/search?q=BRG-tidak-ada-999', null, fo);
  assert.deepEqual(takAda.data, []);
});

test('pencarian mengutamakan kecocokan kode barang yang persis', async () => {
  // Nama sepatu sengaja memuat teks kode barang milik unit lain, supaya
  // terbukti hasil pindai QR tidak tertimbun kecocokan sebagian.
  const target = await newOrder('Asics Gel sepatu');
  const kode = target.units[0].code;

  const penyusup = await api('POST', '/api/orders', {
    customer: { name: 'Pelanggan Penyusup', phone: '081288880777', address: 'Jl. Uji 7' },
    items: [{ service_id: svc.DEEP, shoe: `Sepatu titipan ${kode}`, qty: 1 }],
  }, fo);
  assert.equal(penyusup.status, 200, JSON.stringify(penyusup.data));

  const cari = await api('GET', `/api/units/search?q=${encodeURIComponent(kode)}`, null, fo);
  assert.ok(cari.data.length >= 2, 'keduanya cocok sebagian');
  assert.equal(cari.data[0].code, kode, 'kode yang persis berada di urutan pertama');
});

test('pencarian menandai barang yang seluruh pekerjaannya sudah lolos QC', async () => {
  const order = await newOrder('Puma Suede biru');
  const unit = order.units[0];

  const [cuci, lem] = order.tasks;
  for (const t of [cuci, lem]) {
    await api('POST', `/api/tasks/${t.id}/assign`, { user_id: boId }, admin);
    await api('POST', `/api/tasks/${t.id}/status`, { status: 'IN_PROGRESS' }, bo);
    await api('POST', `/api/tasks/${t.id}/status`, { status: 'WAITING_QC' }, bo);
  }

  await api('POST', `/api/tasks/${cuci.id}/review`, { result: 'PASS' }, admin);

  const separuh = await api('GET', `/api/units/search?q=${encodeURIComponent(unit.code)}`, null, fo);
  assert.equal(separuh.data[0].task_done, 1);
  assert.equal(separuh.data[0].ready, false, 'satu layanan masih menunggu QC');

  await api('POST', `/api/tasks/${lem.id}/review`, { result: 'PASS' }, admin);

  const penuh = await api('GET', `/api/units/search?q=${encodeURIComponent(unit.code)}`, null, fo);
  assert.equal(penuh.data[0].task_done, 2);
  assert.equal(penuh.data[0].ready, true, 'seluruh layanan lolos QC, barang siap diserahkan');
  assert.ok(penuh.data[0].services.includes('Deep Clean'), 'daftar layanan ikut terbawa');
});

test('nomor rak dapat dikosongkan dan tiap perubahannya tercatat di riwayat order', async () => {
  const order = await newOrder('Reebok Classic putih');
  const unit = order.units[0];

  await api('POST', `/api/units/${unit.id}/rack`, { rack_location: 'R-09-02' }, fo);
  // Nilai yang sama tidak boleh menambah catatan baru.
  await api('POST', `/api/units/${unit.id}/rack`, { rack_location: 'R-09-02' }, fo);

  const kosongkan = await api('POST', `/api/units/${unit.id}/rack`, { rack_location: '' }, fo);
  assert.equal(kosongkan.status, 200, JSON.stringify(kosongkan.data));
  assert.equal(kosongkan.data.units[0].rack_location, null, 'rak bisa dikosongkan saat sepatu diambil');

  const detail = (await api('GET', `/api/orders/${order.id}`, null, bo)).data;
  const jejak = detail.logs.filter((l) => /rak/i.test(l.note || ''));
  assert.equal(jejak.length, 2, 'satu catatan saat disimpan, satu saat dikeluarkan');
  assert.ok(jejak.some((l) => /disimpan di rak R-09-02/.test(l.note)));
  assert.ok(jejak.some((l) => /dikeluarkan dari rak R-09-02/.test(l.note)));
  assert.ok(jejak.every((l) => l.user_name && l.user_name !== 'Sistem'), 'tercatat atas nama staf');

  const hilang = await api('POST', '/api/units/999999/rack', { rack_location: 'R-01' }, fo);
  assert.equal(hilang.status, 404);
});

test('kurir tidak boleh mengubah maupun mencari lokasi barang', async () => {
  const order = await newOrder('Nike Air Force putih');
  const unit = order.units[0];

  assert.equal((await api('GET', '/api/units/search?q=BRG', null, kurir)).status, 403);
  assert.equal((await api('POST', `/api/units/${unit.id}/rack`, { rack_location: 'R-01' }, kurir)).status, 403);

  assert.equal((await api('GET', '/api/units/search?q=BRG')).status, 401);
  assert.equal((await api('POST', `/api/units/${unit.id}/rack`, { rack_location: 'R-01' })).status, 401);
});

test('dashboard operasional menghitung beban kerja staf dan membatasi akses', async () => {
  const order = await newOrder('Adidas Campus workload dashboard');
  const [workingTask] = order.tasks;

  const assignment = await api(
    'POST',
    `/api/tasks/${workingTask.id}/assign`,
    { user_id: boId },
    admin
  );

  assert.equal(assignment.status, 200, JSON.stringify(assignment.data));

  const statusUpdate = await api(
    'POST',
    `/api/tasks/${workingTask.id}/status`,
    { status: 'IN_PROGRESS' },
    bo
  );

  assert.equal(statusUpdate.status, 200, JSON.stringify(statusUpdate.data));

  const response = await api('GET', '/api/tasks/overview', null, bo);

  assert.equal(response.status, 200, JSON.stringify(response.data));

  const overview = response.data;

  assert.ok(overview.generated_at, 'waktu pembaruan tersedia');
  assert.ok(overview.as_of, 'tanggal operasional tersedia');

  assert.ok(overview.summary.active_tasks >= 2);
  assert.ok(overview.summary.in_progress_tasks >= 1);
  assert.ok(overview.summary.unassigned_tasks >= 1);
  assert.equal(typeof overview.summary.attention_tasks, 'number');
  assert.ok(
    overview.summary.attention_tasks >= overview.summary.unassigned_tasks,
    'seluruh tugas aktif tanpa penanggung jawab masuk hitungan perhatian'
  );

  assert.ok(Array.isArray(overview.staff));
  assert.ok(Array.isArray(overview.queue));
  assert.ok(Array.isArray(overview.qc_queue));

  const backOffice = overview.staff.find((staff) => staff.id === boId);

  assert.ok(backOffice, 'Back Office aktif masuk distribusi workload');
  assert.ok(backOffice.active_tasks >= 1);
  assert.ok(backOffice.in_progress_tasks >= 1);

  assert.ok(
    overview.queue.every((task) =>
      ['OVERDUE', 'DUE_TODAY', 'DUE_SOON', 'ON_TRACK', 'UNSCHEDULED']
        .includes(task.urgency)
    ),
    'setiap tugas antrean memiliki klasifikasi urgensi'
  );

  const adminResponse = await api('GET', '/api/tasks/overview', null, admin);
  assert.equal(adminResponse.status, 200, 'Admin boleh melihat overview');

  const frontOfficeResponse = await api('GET', '/api/tasks/overview', null, fo);
  assert.equal(frontOfficeResponse.status, 403, 'Front Office tidak boleh melihat workload seluruh staf');

  const courierResponse = await api('GET', '/api/tasks/overview', null, kurir);
  assert.equal(courierResponse.status, 403, 'Kurir tidak mendapat akses dashboard operasional');

  const anonymousResponse = await api('GET', '/api/tasks/overview');
  assert.equal(anonymousResponse.status, 401, 'pengguna tanpa login ditolak');
});
