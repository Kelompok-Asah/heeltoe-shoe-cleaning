'use strict';
// Parser & serializer CSV sesuai RFC 4180 (kutip ganda, koma/baris-baru dalam kutip, BOM UTF-8).

/**
 * Mengurai string CSV menjadi array of arrays (baris × kolom).
 * Menangani BOM UTF-8, CRLF/LF, dan field bertanda kutip ganda dengan escape "".
 */
function parseCsv(input) {
  let text = String(input ?? '');
  if (text.charCodeAt(0) === 0xfeff) {
    text = text.slice(1);
  }
  if (!text) return [];

  const rows = [];
  let row = [];
  let field = '';
  let inQuotes = false;

  for (let i = 0; i < text.length; i++) {
    const ch = text[i];

    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i += 1;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }

    if (ch === '"') {
      if (field.length > 0) {
        throw new Error(`Tanda kutip tidak valid di tengah field pada baris ${rows.length + 1}`);
      }
      inQuotes = true;
    } else if (ch === ',') {
      row.push(field);
      field = '';
    } else if (ch === '\r') {
      if (text[i + 1] === '\n') i += 1;
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else if (ch === '\n') {
      row.push(field);
      rows.push(row);
      row = [];
      field = '';
    } else {
      field += ch;
    }
  }

  if (inQuotes) {
    throw new Error(`Tanda kutip ganda tidak ditutup pada baris ${rows.length + 1}`);
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    rows.push(row);
  }

  // Buang baris kosong di akhir file.
  while (rows.length > 0 && rows[rows.length - 1].length === 1 && rows[rows.length - 1][0] === '') {
    rows.pop();
  }

  return rows;
}

/**
 * Mengubah CSV menjadi array objek memakai baris pertama sebagai header.
 */
function parseCsvObjects(input) {
  const rows = parseCsv(input);
  if (rows.length === 0) return { headers: [], rows: [] };

  const headers = rows[0].map((h) => h.trim());
  const objects = [];
  for (let i = 1; i < rows.length; i++) {
    const raw = rows[i];
    if (raw.length === 1 && raw[0].trim() === '') continue;
    const obj = {};
    for (let c = 0; c < headers.length; c++) {
      obj[headers[c]] = raw[c] !== undefined ? raw[c] : '';
    }
    objects.push(obj);
  }
  return { headers, rows: objects };
}

/**
 * Mengubah nilai menjadi sel CSV aman sesuai RFC 4180.
 */
function escapeCsvCell(value) {
  if (value === null || value === undefined) return '';
  const str = String(value);
  if (/[",\r\n]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

function toCsv(headers, rows) {
  const lines = [headers.map(escapeCsvCell).join(',')];
  for (const r of rows) {
    lines.push(headers.map((h) => escapeCsvCell(r[h])).join(','));
  }
  return lines.join('\r\n') + '\r\n';
}

module.exports = {
  parseCsv,
  parseCsvObjects,
  escapeCsvCell,
  toCsv,
};
