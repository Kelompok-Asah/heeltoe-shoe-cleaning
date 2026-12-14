import { useState } from 'react'
import { api } from '../../services/api'
import { parseCsvObjects } from '../../utils/csv'

const CHUNK_SIZE = 500
const MAX_ROWS_PER_UPLOAD = 3000

const SOURCE_LABELS = {
  live: 'Live aplikasi (tabel operasional)',
  upload: 'Unggahan CSV',
  dummy: 'Data demo (bukan data asli UMKM)',
}

function formatDateTime(iso) {
  if (!iso) return 'Belum pernah diperbarui'
  try {
    return new Date(iso).toLocaleString('id-ID')
  } catch {
    return iso
  }
}

export default function DataUpdatePanel({ meta, isAdmin, onDataChanged }) {
  const [fileName, setFileName] = useState('')
  const [parsedRows, setParsedRows] = useState([])
  const [validation, setValidation] = useState(null)
  const [parseError, setParseError] = useState('')
  const [progress, setProgress] = useState({ active: false, done: 0, total: 0 })
  const [statusMsg, setStatusMsg] = useState('')
  const [busyAction, setBusyAction] = useState('')

  async function handleFileSelect(event) {
    const file = event.target.files?.[0]
    setValidation(null)
    setParseError('')
    setStatusMsg('')
    setParsedRows([])
    setFileName('')
    if (!file) return

    setFileName(file.name)
    try {
      const text = await file.text()
      const { rows } = parseCsvObjects(text)
      if (!rows.length) {
        setParseError('File CSV kosong atau hanya berisi header.')
        return
      }
      if (rows.length > MAX_ROWS_PER_UPLOAD) {
        setParseError(
          `File memiliki ${rows.length} baris. Batas maksimal ${MAX_ROWS_PER_UPLOAD} baris per unggahan (dikirim per ${CHUNK_SIZE} baris).`
        )
        return
      }
      setParsedRows(rows)

      // Validasi seluruh baris per chunk <= 500
      setBusyAction('validate')
      let validCount = 0
      const allErrors = []
      for (let i = 0; i < rows.length; i += CHUNK_SIZE) {
        const chunk = rows.slice(i, i + CHUNK_SIZE)
        const res = await api('/api/analytics/upload', {
          method: 'POST',
          body: { mode: 'validate', rows: chunk },
        })
        validCount += res.validCount || 0
        if (Array.isArray(res.errors)) allErrors.push(...res.errors)
      }
      setValidation({ validCount, errorCount: allErrors.length, errors: allErrors })
    } catch (err) {
      setParseError(err.message || 'Gagal membaca atau memvalidasi CSV.')
    } finally {
      setBusyAction('')
    }
  }

  async function handleCommitUpload() {
    if (!parsedRows.length || (validation && validation.errorCount > 0)) return
    setBusyAction('commit')
    setStatusMsg('')
    setProgress({ active: true, done: 0, total: parsedRows.length })
    try {
      let committedTotal = 0
      for (let i = 0; i < parsedRows.length; i += CHUNK_SIZE) {
        const chunk = parsedRows.slice(i, i + CHUNK_SIZE)
        const res = await api('/api/analytics/upload', {
          method: 'POST',
          body: { mode: 'commit', rows: chunk },
        })
        committedTotal += res.committed || 0
        setProgress({
          active: true,
          done: Math.min(parsedRows.length, i + chunk.length),
          total: parsedRows.length,
        })
      }
      setStatusMsg(`Berhasil mengimpor ${committedTotal} baris ke sumber "Unggahan CSV".`)
      await onDataChanged('upload')
    } catch (err) {
      setParseError(err.message || 'Gagal mengimpor data CSV.')
    } finally {
      setBusyAction('')
      setProgress((p) => ({ ...p, active: false }))
    }
  }

  async function handleRebuildLive() {
    setBusyAction('live')
    setStatusMsg('')
    setParseError('')
    try {
      const res = await api('/api/analytics/rebuild-live', { method: 'POST' })
      setStatusMsg(`Data live berhasil disinkronkan (${res.rows} baris layanan).`)
      await onDataChanged('live')
    } catch (err) {
      setParseError(err.message || 'Gagal menyinkronkan data live.')
    } finally {
      setBusyAction('')
    }
  }

  async function handleSeedDemo() {
    setBusyAction('seed-demo')
    setStatusMsg('')
    setParseError('')
    try {
      const res = await api('/api/analytics/seed-demo', { method: 'POST' })
      setStatusMsg(`Data demo berhasil dimuat (${res.rowCount} baris / ${res.orderCount} order).`)
      await onDataChanged('dummy')
    } catch (err) {
      setParseError(err.message || 'Gagal memuat data demo.')
    } finally {
      setBusyAction('')
    }
  }

  async function handleDeleteDemo() {
    setBusyAction('delete-demo')
    setStatusMsg('')
    setParseError('')
    try {
      const res = await api('/api/analytics/source/dummy', { method: 'DELETE' })
      setStatusMsg(`Data demo dihapus (${res.deleted} baris).`)
      await onDataChanged()
    } catch (err) {
      setParseError(err.message || 'Gagal menghapus data demo.')
    } finally {
      setBusyAction('')
    }
  }

  return (
    <div className="analytics-upload-panel">
      <section className="analytics-chart-card">
        <div className="analytics-chart-head">
          <h3>Status Sumber Data</h3>
        </div>
        <div className="analytics-data-table-wrap">
          <table className="analytics-data-table">
            <thead>
              <tr>
                <th>Sumber</th>
                <th>Baris</th>
                <th>Order</th>
                <th>Rentang Tanggal</th>
                <th>Terakhir Diperbarui</th>
              </tr>
            </thead>
            <tbody>
              {(meta?.sources || []).map((s) => (
                <tr key={s.source}>
                  <td><strong>{SOURCE_LABELS[s.source] || s.source}</strong></td>
                  <td>{s.rows}</td>
                  <td>{s.orders}</td>
                  <td>{s.min_date ? `${s.min_date} s.d. ${s.max_date}` : '-'}</td>
                  <td>{formatDateTime(s.last_updated)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>

        <div className="analytics-actions-row">
          <button
            type="button"
            className="btn btn-primary btn-sm"
            onClick={handleRebuildLive}
            disabled={Boolean(busyAction)}
          >
            {busyAction === 'live' ? 'Menyinkronkan...' : 'Sinkronkan data aplikasi (live)'}
          </button>

          {isAdmin && (
            <>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={handleSeedDemo}
                disabled={Boolean(busyAction)}
              >
                {busyAction === 'seed-demo' ? 'Memuat demo...' : 'Muat data demo'}
              </button>
              <button
                type="button"
                className="btn btn-outline btn-sm"
                onClick={handleDeleteDemo}
                disabled={Boolean(busyAction)}
              >
                {busyAction === 'delete-demo' ? 'Menghapus...' : 'Hapus data demo'}
              </button>
            </>
          )}
        </div>
      </section>

      <section className="analytics-chart-card">
        <div className="analytics-chart-head">
          <h3>Unggah Data CSV</h3>
          <a
            href="/api/analytics/template.csv"
            download="analytics-template.csv"
            className="btn btn-outline btn-sm"
          >
            Unduh template CSV
          </a>
        </div>
        <p style={{ margin: 0, fontSize: 13, color: 'var(--muted)' }}>
          Unggah file CSV sesuai template (maksimal {MAX_ROWS_PER_UPLOAD} baris per unggahan; dikirim bertahap per {CHUNK_SIZE} baris). Impor ulang dengan kode order dan nomor baris yang sama akan memperbarui data tanpa menggandakan.
        </p>

        <div className="analytics-actions-row">
          <input
            type="file"
            accept=".csv,text/csv"
            aria-label="Pilih file CSV analitik"
            onChange={handleFileSelect}
            disabled={Boolean(busyAction)}
          />
          {parsedRows.length > 0 && validation?.errorCount === 0 && (
            <button
              type="button"
              className="btn btn-primary btn-sm"
              onClick={handleCommitUpload}
              disabled={Boolean(busyAction)}
            >
              {busyAction === 'commit' ? 'Mengimpor...' : `Impor ${parsedRows.length} baris`}
            </button>
          )}
        </div>

        {progress.total > 0 && progress.active && (
          <div>
            <div style={{ fontSize: 12, marginBottom: 4 }}>
              Mengimpor {progress.done} / {progress.total} baris...
            </div>
            <div className="analytics-rack-bar">
              <div
                className="analytics-rack-fill"
                style={{ width: `${Math.round((progress.done / progress.total) * 100)}%` }}
              />
            </div>
          </div>
        )}

        {parseError && (
          <div className="analytics-demo-banner" style={{ borderColor: '#ef4444', background: '#fef2f2', color: '#991b1b' }} role="alert">
            {parseError}
          </div>
        )}

        {statusMsg && (
          <div className="analytics-demo-banner" style={{ borderColor: '#16a34a', background: '#f0fdf4', color: '#166534' }} role="status">
            {statusMsg}
          </div>
        )}

        {validation && (
          <div>
            <p style={{ margin: '4px 0', fontSize: 13 }}>
              File: <strong>{fileName}</strong> · Valid: <strong>{validation.validCount}</strong> · Galat:{' '}
              <strong>{validation.errorCount}</strong>
            </p>
            {validation.errors.length > 0 && (
              <ul className="analytics-error-list">
                {validation.errors.slice(0, 30).map((e, idx) => (
                  <li key={idx}>
                    Baris {e.row}: {e.message}
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}

        {parsedRows.length > 0 && (
          <div className="analytics-data-table-wrap">
            <table className="analytics-data-table">
              <thead>
                <tr>
                  <th>Baris</th>
                  <th>Order</th>
                  <th>Tanggal</th>
                  <th>Status</th>
                  <th>Layanan</th>
                  <th>Nilai</th>
                </tr>
              </thead>
              <tbody>
                {parsedRows.slice(0, 5).map((r) => (
                  <tr key={r._row}>
                    <td>{r._row}</td>
                    <td>{r.order_code}</td>
                    <td>{r.order_date}</td>
                    <td>{r.order_status}</td>
                    <td>{r.service_name}</td>
                    <td>{r.line_value}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </div>
  )
}
