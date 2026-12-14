'use strict';
// Driver SQLite untuk Cloudflare Durable Object (ctx.storage.sql).

function createDurableObjectDriver(storage) {
  const sql = storage.sql;

  // DO tidak menjamin PRAGMA user_version tersedia, jadi versi skema disimpan di tabel sendiri.
  sql.exec(`CREATE TABLE IF NOT EXISTS _schema_meta (
    id INTEGER PRIMARY KEY CHECK (id = 1),
    version INTEGER NOT NULL
  )`);

  return {
    raw: null,
    path: 'durable-object',
    all: (q, p) => sql.exec(q, ...p).toArray(),
    get: (q, p) => sql.exec(q, ...p).toArray()[0],      // undefined bila kosong, sama seperti node:sqlite
    run: (q, p) => {
      sql.exec(q, ...p).toArray();                        // habiskan cursor agar statement selesai
      const r = sql.exec('SELECT changes() AS changes, last_insert_rowid() AS id').one();
      return { changes: r.changes, lastInsertRowid: r.id }; // bentuk sama dengan node:sqlite
    },
    exec: (q) => { sql.exec(q).toArray(); },
    transaction: (fn) => storage.transactionSync(fn),     // BEGIN/COMMIT dilarang di DO
    getVersion: () => {
      const r = sql.exec('SELECT version FROM _schema_meta WHERE id = 1').toArray()[0];
      return r ? r.version : 0;
    },
    setVersion: (v) => {
      sql.exec(`INSERT INTO _schema_meta (id, version) VALUES (1, ?)
                ON CONFLICT(id) DO UPDATE SET version = excluded.version`, v).toArray();
    },
    setForeignKeys: (on) => {
      try { sql.exec(`PRAGMA foreign_keys = ${on ? 'ON' : 'OFF'}`); } catch { /* bila PRAGMA ditolak DO */ }
    },
  };
}

module.exports = { createDurableObjectDriver };