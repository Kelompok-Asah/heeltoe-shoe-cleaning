'use strict';
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { parseCsv, parseCsvObjects, toCsv } = require('../src/lib/csv');

test('parseCsv menangani BOM UTF-8, kutip ganda, koma, dan baris baru dalam kutip', () => {
  const input = '\uFEFFnama,catatan,harga\r\n"Sepatu, Nike","Baris 1\nBaris ""2""",55000\r\nAdidas,Polos,30000\r\n';
  const rows = parseCsv(input);
  assert.deepEqual(rows, [
    ['nama', 'catatan', 'harga'],
    ['Sepatu, Nike', 'Baris 1\nBaris "2"', '55000'],
    ['Adidas', 'Polos', '30000'],
  ]);
});

test('parseCsvObjects dan toCsv melakukan round-trip dengan aman', () => {
  const headers = ['order_code', 'notes'];
  const original = [
    { order_code: 'HT-01', notes: 'Ada, koma' },
    { order_code: 'HT-02', notes: 'Ada "kutip"' },
  ];
  const csvText = toCsv(headers, original);
  const parsed = parseCsvObjects(csvText);
  assert.deepEqual(parsed.headers, headers);
  assert.deepEqual(parsed.rows, original);
});

test('parseCsv menolak kutip ganda yang tidak ditutup', () => {
  assert.throws(() => parseCsv('a,b\n"tidak tutup,123'), /tidak ditutup/);
});
