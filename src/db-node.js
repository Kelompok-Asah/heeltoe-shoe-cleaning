'use strict';
// Driver SQLite untuk Node.js (node:sqlite, file lokal, mode WAL).
const fs = require('node:fs');
const path = require('node:path');

function createNodeDriver() {
  const { DatabaseSync } = require('node:sqlite'); // di dalam fungsi: tidak dimuat di Workers
  const DB_PATH = process.env.DB_PATH || path.join(__dirname, '..', 'data', 'sepatu-kinclong.db');
  fs.mkdirSync(path.dirname(DB_PATH), { recursive: true });

  const db = new DatabaseSync(DB_PATH);
  db.exec(`
    PRAGMA journal_mode = WAL;
    PRAGMA synchronous = NORMAL;
    PRAGMA foreign_keys = ON;
    PRAGMA busy_timeout = 5000;
    PRAGMA temp_store = MEMORY;
    PRAGMA cache_size = -16000;
  `);

  const cache = new Map();
  const stmt = (sql) => {
    let s = cache.get(sql);
    if (!s) { s = db.prepare(sql); cache.set(sql, s); }
    return s;
  };

  return {
    raw: db,
    path: DB_PATH,
    all: (sql, p) => stmt(sql).all(...p),
    get: (sql, p) => stmt(sql).get(...p),
    run: (sql, p) => stmt(sql).run(...p),
    exec: (sql) => db.exec(sql),
    transaction(fn) {
      db.exec('BEGIN IMMEDIATE');
      try { const r = fn(); db.exec('COMMIT'); return r; }
      catch (e) { db.exec('ROLLBACK'); throw e; }
    },
    getVersion: () => db.prepare('PRAGMA user_version').get().user_version,
    setVersion: (v) => db.exec(`PRAGMA user_version = ${Number(v)}`),
    setForeignKeys: (on) => db.exec(`PRAGMA foreign_keys = ${on ? 'ON' : 'OFF'}`),
  };
}

module.exports = { createNodeDriver };