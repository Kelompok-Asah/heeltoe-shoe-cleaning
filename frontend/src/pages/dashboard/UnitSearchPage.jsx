import { useCallback, useEffect, useState } from 'react'
import { Link, useSearchParams } from 'react-router-dom'
import { api } from '../../services/api'

// Halaman pencarian barang fisik.
//
// Dipakai saat pelanggan datang mengambil sepatunya: staf memindai QR pada
// label atau mengetik kode barang, lalu melihat di rak mana sepatu itu
// disimpan. Bila label hilang, barang masih bisa dicari lewat kode order, nama
// pelanggan, nama sepatu, atau nomor rak.

const ORDER_STATUS = {
  RECEIVED: 'Diterima',
  WASHING: 'Dikerjakan',
  QC: 'Quality control',
  READY: 'Siap diambil',
  DELIVERING: 'Diantar',
  DELIVERED: 'Terkirim',
  PICKED_UP: 'Sudah diambil',
  CANCELLED: 'Dibatalkan',
}

export default function UnitSearchPage() {
  const [searchParams, setSearchParams] = useSearchParams()
  const initial = searchParams.get('q') || ''

  const [query, setQuery] = useState(initial)
  const [results, setResults] = useState([])
  const [loading, setLoading] = useState(false)
  const [error, setError] = useState('')
  const [searched, setSearched] = useState(false)
  const [savingId, setSavingId] = useState(null)

  const search = useCallback(async (value) => {
    const q = String(value || '').trim()

    if (!q) {
      setResults([])
      setSearched(false)
      return
    }

    setLoading(true)
    setError('')

    try {
      const data = await api(`/api/units/search?q=${encodeURIComponent(q)}`)

      setResults(data)
      setSearched(true)
    } catch (err) {
      setError(err.message || 'Pencarian gagal.')
      setResults([])
    } finally {
      setLoading(false)
    }
  }, [])

  // Hasil pindai QR label membuka halaman ini dengan ?q=KODE, jadi pencarian
  // langsung dijalankan tanpa staf perlu menekan tombol.
  useEffect(() => {
    if (initial) search(initial)
  }, [initial, search])

  function handleSubmit(event) {
    event.preventDefault()

    const q = query.trim()

    setSearchParams(q ? { q } : {})
    search(q)
  }

  // Nomor rak bisa langsung diperbaiki dari hasil pencarian, supaya staf yang
  // sedang berdiri di depan rak tidak perlu membuka detail order.
  async function saveRack(unit, rack) {
    const value = String(rack || '').trim()

    if (value === String(unit.rack_location || '')) return

    setSavingId(unit.id)
    setError('')

    try {
      await api(`/api/units/${unit.id}/rack`, {
        method: 'POST',
        body: { rack_location: value },
      })

      setResults((previous) =>
        previous.map((u) =>
          u.id === unit.id ? { ...u, rack_location: value || null } : u))
    } catch (err) {
      setError(err.message || 'Nomor rak gagal disimpan.')
    } finally {
      setSavingId(null)
    }
  }

  return (
    <section className="card">
      <div className="card-head">
        <h3>Cari barang</h3>

        <span className="small muted">
          Kode barang, kode order, nama pelanggan, nama sepatu, atau nomor rak
        </span>
      </div>

      <div className="card-body">
        <form className="unit-search-form" onSubmit={handleSubmit}>
          <input
            type="search"
            name="q"
            value={query}
            placeholder="mis. BRG-00001"
            aria-label="Kata kunci pencarian barang"
            onChange={(event) => setQuery(event.target.value)}
          />

          <button className="btn btn-primary" type="submit" disabled={loading}>
            {loading ? 'Mencari...' : 'Cari'}
          </button>
        </form>

        {error && (
          <p role="alert" style={{ color: 'var(--danger)' }}>
            {error}
          </p>
        )}

        {searched && !loading && !results.length && (
          <p className="muted small">
            Barang tidak ditemukan. Coba cari dengan nama pelanggan atau kode
            order.
          </p>
        )}

        {results.length > 0 && (
          <div className="table-wrap">
            <table>
              <thead>
                <tr>
                  <th>Kode barang</th>
                  <th>Barang</th>
                  <th>Pelanggan</th>
                  <th>Order</th>
                  <th>Layanan</th>
                  <th>Progres</th>
                  <th>Nomor rak</th>
                </tr>
              </thead>

              <tbody>
                {results.map((unit) => (
                  <tr key={unit.id}>
                    <td>
                      <span className="mono">{unit.code || '-'}</span>

                      {unit.ready && (
                        <>
                          {' '}
                          <span className="badge b-ok">Siap diserahkan</span>
                        </>
                      )}
                    </td>

                    <td>{unit.label}</td>

                    <td>
                      {unit.customer_name}

                      {unit.customer_phone && (
                        <div className="small muted">{unit.customer_phone}</div>
                      )}
                    </td>

                    <td>
                      <Link to={`/app/order/${unit.order_id}?barang=${unit.code || ''}`}>
                        {unit.order_code}
                      </Link>

                      <div className="small muted">
                        {ORDER_STATUS[unit.order_status] || unit.order_status}
                      </div>
                    </td>

                    <td className="small">{unit.services || '-'}</td>

                    <td className="small">
                      {unit.task_done}/{unit.task_total} lolos QC
                    </td>

                    <td>
                      <input
                        type="text"
                        className="rack-input"
                        maxLength={30}
                        placeholder="mis. R-02-15"
                        aria-label={`Nomor rak ${unit.code || unit.label}`}
                        defaultValue={unit.rack_location || ''}
                        disabled={savingId === unit.id}
                        onBlur={(event) => saveRack(unit, event.target.value)}
                        onKeyDown={(event) => {
                          if (event.key === 'Enter') {
                            event.preventDefault()
                            event.target.blur()
                          }
                        }}
                      />
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>
    </section>
  )
}
