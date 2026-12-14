import { useCallback, useEffect, useState } from 'react'
import { useOutletContext } from 'react-router-dom'

import {
  HeatmapChart,
  ServiceMixChart,
  StatusQueueChart,
  TrendChart,
  TurnaroundChart,
  WorkloadChart,
} from '../../components/analytics/AnalyticsCharts'
import DataUpdatePanel from '../../components/analytics/DataUpdatePanel'
import { api, formatRupiah } from '../../services/api'
import '../../styles/analytics.css'

function shiftIsoDate(isoDate, deltaDays) {
  const [y, m, d] = isoDate.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays))
  return dt.toISOString().slice(0, 10)
}

function DeltaBadge({ pct, invert = false }) {
  if (pct === null || pct === undefined) return null
  let cls = 'flat'
  if (pct > 0) cls = invert ? 'down' : 'up'
  if (pct < 0) cls = invert ? 'up' : 'down'
  const sign = pct > 0 ? '+' : ''
  return <span className={`analytics-delta ${cls}`}>{`${sign}${pct}%`}</span>
}

function KpiCard({ label, value, sub, pct, invert = false }) {
  return (
    <div className="analytics-kpi-card">
      <div className="analytics-kpi-label">{label}</div>
      <div className="analytics-kpi-value">{value}</div>
      {(sub || pct != null) && (
        <div className="analytics-kpi-sub">
          <DeltaBadge pct={pct} invert={invert} />
          {sub && <span>{sub}</span>}
        </div>
      )}
    </div>
  )
}

export default function AnalyticsPage() {
  const { user } = useOutletContext() || {}
  const isBackoffice = user?.role === 'backoffice' || user?.role === 'admin'
  const isAdmin = user?.role === 'admin'

  const [activeTab, setActiveTab] = useState('overview')

  const [meta, setMeta] = useState(null)
  const [overview, setOverview] = useState(null)
  const [snapshot, setSnapshot] = useState(null)
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const [filters, setFilters] = useState({
    source: '',
    from: '',
    to: '',
    grain: 'day',
    service: '',
    channel: '',
    staff: '',
    compare: true,
    preset: '30d',
  })

  const loadData = useCallback(async (nextFilters) => {
    setLoading(true)
    setError('')
    try {
      const metaParams = new URLSearchParams()
      if (nextFilters.source) metaParams.set('source', nextFilters.source)
      const metaRes = await api(`/api/analytics/meta?${metaParams.toString()}`)
      setMeta(metaRes)

      const activeSource = nextFilters.source || metaRes.active_source
      const ovParams = new URLSearchParams()
      ovParams.set('source', activeSource)
      if (nextFilters.from) ovParams.set('from', nextFilters.from)
      if (nextFilters.to) ovParams.set('to', nextFilters.to)
      if (nextFilters.grain) ovParams.set('grain', nextFilters.grain)
      if (nextFilters.service) ovParams.set('service', nextFilters.service)
      if (nextFilters.channel) ovParams.set('channel', nextFilters.channel)
      if (nextFilters.staff) ovParams.set('staff', nextFilters.staff)
      if (nextFilters.compare) ovParams.set('compare', '1')

      const [ovRes, snapRes] = await Promise.all([
        api(`/api/analytics/overview?${ovParams.toString()}`),
        api(`/api/analytics/snapshot?source=${encodeURIComponent(activeSource)}`),
      ])

      setOverview(ovRes)
      setSnapshot(snapRes)
      setFilters((prev) => ({
        ...prev,
        source: activeSource,
        from: prev.from || ovRes.range.from,
        to: prev.to || ovRes.range.to,
      }))
    } catch (err) {
      setError(err.message || 'Gagal memuat data analitik.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    loadData(filters)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  function applyPreset(presetKey) {
    const activeSrcInfo = meta?.sources?.find((s) => s.source === (filters.source || meta?.active_source))
    const refTo = activeSrcInfo?.max_date || overview?.range?.to || new Date().toISOString().slice(0, 10)
    let nextFrom = shiftIsoDate(refTo, -29)
    let nextGrain = 'day'

    if (presetKey === '7d') {
      nextFrom = shiftIsoDate(refTo, -6)
    } else if (presetKey === '90d') {
      nextFrom = shiftIsoDate(refTo, -89)
      nextGrain = 'week'
    } else if (presetKey === 'ytd') {
      nextFrom = `${refTo.slice(0, 4)}-01-01`
      nextGrain = 'month'
    }

    const updated = { ...filters, from: nextFrom, to: refTo, grain: nextGrain, preset: presetKey }
    setFilters(updated)
    loadData(updated)
  }

  function handleFilterChange(patch) {
    const updated = { ...filters, ...patch, preset: '' }
    setFilters(updated)
    loadData(updated)
  }

  function handleSourceChange(newSource) {
    const updated = {
      ...filters,
      source: newSource,
      from: '',
      to: '',
      service: '',
      staff: '',
      preset: '30d',
    }
    setFilters(updated)
    loadData(updated)
  }

  const showMoney = Boolean(overview?.money)
  const showReviews = Boolean(overview?.reviews)

  return (
    <div className="analytics-page">
      <div className="analytics-header">
        <div>
          <h1>Analitik bisnis</h1>
          <p>
            Pantau volume order, ketepatan waktu, beban staf, okupansi rak, dan performa layanan HeelToe.
          </p>
        </div>
        <div className="analytics-header-actions">
          {isBackoffice && (
            <div className="analytics-tabs" role="tablist" aria-label="Tampilan analitik">
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'overview'}
                className={`analytics-preset-btn ${activeTab === 'overview' ? 'active' : ''}`}
                onClick={() => setActiveTab('overview')}
              >
                Ringkasan Analitik
              </button>
              <button
                type="button"
                role="tab"
                aria-selected={activeTab === 'update'}
                className={`analytics-preset-btn ${activeTab === 'update' ? 'active' : ''}`}
                onClick={() => setActiveTab('update')}
              >
                Perbarui data
              </button>
            </div>
          )}
          <button
            type="button"
            className="btn btn-outline btn-sm"
            onClick={() => loadData(filters)}
            disabled={loading}
          >
            {loading ? 'Memuat...' : 'Muat ulang'}
          </button>
        </div>
      </div>

      {activeTab === 'update' && isBackoffice ? (
        <DataUpdatePanel
          meta={meta}
          isAdmin={isAdmin}
          onDataChanged={async (newSource) => {
            const next = newSource
              ? { ...filters, source: newSource, from: '', to: '', preset: '30d' }
              : filters
            setFilters(next)
            await loadData(next)
          }}
        />
      ) : (
        <>

      {overview?.is_demo && (
        <div className="analytics-demo-banner" role="status">
          <span>Data demo — bukan data asli UMKM</span>
          <span>Periode acuan: {overview.range.from} s.d. {overview.range.to}</span>
        </div>
      )}

      <section className="analytics-filter-bar" aria-label="Filter analitik">
        <div className="analytics-presets">
          <span style={{ fontSize: 12, fontWeight: 700, color: 'var(--muted)' }}>Rentang cepat:</span>
          {[
            ['7d', '7 hari'],
            ['30d', '30 hari'],
            ['90d', '90 hari'],
            ['ytd', 'Tahun berjalan'],
          ].map(([key, label]) => (
            <button
              key={key}
              type="button"
              className={`analytics-preset-btn ${filters.preset === key ? 'active' : ''}`}
              onClick={() => applyPreset(key)}
            >
              {label}
            </button>
          ))}
        </div>

        <div className="analytics-filter-grid">
          {isBackoffice && (
            <label className="analytics-field">
              Sumber data
              <select
                value={filters.source || meta?.active_source || 'dummy'}
                onChange={(e) => handleSourceChange(e.target.value)}
              >
                {(meta?.sources || []).map((s) => (
                  <option key={s.source} value={s.source}>
                    {s.source === 'live'
                      ? `Live aplikasi (${s.rows})`
                      : s.source === 'upload'
                        ? `Unggahan CSV (${s.rows})`
                        : `Data demo (${s.rows})`}
                  </option>
                ))}
              </select>
            </label>
          )}

          <label className="analytics-field">
            Dari tanggal
            <input
              type="date"
              value={filters.from}
              onChange={(e) => handleFilterChange({ from: e.target.value })}
            />
          </label>

          <label className="analytics-field">
            Sampai tanggal
            <input
              type="date"
              value={filters.to}
              onChange={(e) => handleFilterChange({ to: e.target.value })}
            />
          </label>

          <label className="analytics-field">
            Granularitas
            <select
              value={filters.grain}
              onChange={(e) => handleFilterChange({ grain: e.target.value })}
            >
              <option value="day">Harian</option>
              <option value="week">Mingguan</option>
              <option value="month">Bulanan</option>
            </select>
          </label>

          <label className="analytics-field">
            Layanan
            <select
              value={filters.service}
              onChange={(e) => handleFilterChange({ service: e.target.value })}
            >
              <option value="">Semua layanan</option>
              {(meta?.filters?.services || []).map((svc) => (
                <option key={svc} value={svc}>{svc}</option>
              ))}
            </select>
          </label>

          <label className="analytics-field">
            Kanal
            <select
              value={filters.channel}
              onChange={(e) => handleFilterChange({ channel: e.target.value })}
            >
              <option value="">Semua kanal</option>
              <option value="COUNTER">Datang langsung</option>
              <option value="WEB">Pesan online</option>
            </select>
          </label>

          <label className="analytics-field">
            Staf
            <select
              value={filters.staff}
              onChange={(e) => handleFilterChange({ staff: e.target.value })}
            >
              <option value="">Semua staf</option>
              {(meta?.filters?.staffs || []).map((st) => (
                <option key={st} value={st}>{st}</option>
              ))}
            </select>
          </label>
        </div>

        <label className="analytics-toggle">
          <input
            type="checkbox"
            checked={filters.compare}
            onChange={(e) => handleFilterChange({ compare: e.target.checked })}
          />
          Bandingkan dengan periode sebelumnya
          {overview?.range?.prev && (
            <span style={{ fontSize: 12, color: 'var(--muted)' }}>
              ({overview.range.prev.from} s.d. {overview.range.prev.to})
            </span>
          )}
        </label>
      </section>

      {error && (
        <div className="analytics-state-box" role="alert">
          <p>{error}</p>
          <button type="button" className="btn btn-primary btn-sm" onClick={() => loadData(filters)}>
            Coba lagi
          </button>
        </div>
      )}

      {!error && loading && !overview && (
        <div className="analytics-state-box" role="status">
          Memuat data analitik bisnis...
        </div>
      )}

      {!error && overview && (
        <>
          <section className="analytics-kpi-grid" aria-label="Indikator utama">
            <KpiCard
              label="Order masuk"
              value={overview.kpis.orders.value}
              pct={overview.kpis.orders.pct_change}
              sub={overview.kpis.orders.prev != null ? `Lalu: ${overview.kpis.orders.prev}` : null}
            />
            <KpiCard
              label="Pasang sepatu dikerjakan"
              value={overview.kpis.pairs.value}
              pct={overview.kpis.pairs.pct_change}
              sub={overview.kpis.pairs.prev != null ? `Lalu: ${overview.kpis.pairs.prev}` : null}
            />
            <KpiCard
              label="Selesai sesuai janji"
              value={overview.kpis.on_time_pct.value != null ? `${overview.kpis.on_time_pct.value}%` : '-'}
              pct={overview.kpis.on_time_pct.pct_change}
              sub={overview.kpis.on_time_pct.prev != null ? `Lalu: ${overview.kpis.on_time_pct.prev}%` : null}
            />
            <KpiCard
              label="Lama pengerjaan (hari)"
              value={
                overview.kpis.avg_actual_days.value != null
                  ? `${overview.kpis.avg_actual_days.value} hari`
                  : '-'
              }
              pct={overview.kpis.avg_actual_days.pct_change}
              invert
              sub={
                overview.kpis.avg_target_days.value != null
                  ? `Target: ${overview.kpis.avg_target_days.value} hari`
                  : null
              }
            />
            <KpiCard
              label="Lewat batas janji"
              value={snapshot?.late_now ?? overview.kpis.late_now.value}
              sub={`Jatuh tempo hari acuan: ${snapshot?.due_today ?? 0}`}
            />

            {showMoney && (
              <>
                <KpiCard
                  label="Perkiraan pemasukan dari layanan"
                  value={formatRupiah(overview.money.service_value.value)}
                  pct={overview.money.service_value.pct_change}
                  sub={
                    overview.money.service_value.prev != null
                      ? `Lalu: ${formatRupiah(overview.money.service_value.prev)}`
                      : null
                  }
                />
                <KpiCard
                  label="Rata-rata belanja per order"
                  value={formatRupiah(overview.money.avg_order_value.value)}
                  pct={overview.money.avg_order_value.pct_change}
                />
                <KpiCard
                  label="Pelanggan yang kembali"
                  value={`${overview.money.repeat_pct.value}%`}
                  pct={overview.money.repeat_pct.pct_change}
                />
              </>
            )}

            {showReviews && (
              <KpiCard
                label="Rating rata-rata"
                value={overview.reviews.avg_rating.value != null ? `${overview.reviews.avg_rating.value} / 5` : '-'}
                pct={overview.reviews.avg_rating.pct_change}
                sub={`${overview.reviews.review_count} ulasan · ${overview.reviews.dispute_count} dispute`}
              />
            )}
          </section>

          <div className="analytics-charts-grid">
            <TrendChart data={overview.trend} showMoney={showMoney} />
            <ServiceMixChart data={overview.service_mix} showMoney={showMoney} />
            <StatusQueueChart data={snapshot?.by_status || []} />
            <WorkloadChart data={overview.workload} />
            <TurnaroundChart data={overview.turnaround} />
            <HeatmapChart data={overview.heatmap} />
          </div>

          <div className="analytics-charts-grid">
            <section className="analytics-chart-card">
              <div className="analytics-chart-head">
                <h3>Rak Terisi & Barang Terlama</h3>
                <span>
                  {snapshot?.rack?.occupied ?? 0} / {snapshot?.rack?.capacity ?? 45} slot (
                  {snapshot?.rack?.occupancy_pct ?? 0}%)
                </span>
              </div>
              <div className="analytics-rack-bar" aria-label="Okupansi rak">
                <div
                  className="analytics-rack-fill"
                  style={{ width: `${Math.min(100, snapshot?.rack?.occupancy_pct ?? 0)}%` }}
                />
              </div>
              <div className="analytics-data-table-wrap">
                <table className="analytics-data-table">
                  <thead>
                    <tr>
                      <th>Rak</th>
                      <th>Order</th>
                      <th>Layanan</th>
                      <th>Lama di rak</th>
                    </tr>
                  </thead>
                  <tbody>
                    {(snapshot?.rack?.oldest_items || []).length === 0 ? (
                      <tr>
                        <td colSpan={4}>Tidak ada barang siap ambil di rak.</td>
                      </tr>
                    ) : (
                      snapshot.rack.oldest_items.map((item) => (
                        <tr key={`${item.order_code}-${item.line_no}`}>
                          <td><strong>{item.rack_location}</strong></td>
                          <td>{item.order_code}</td>
                          <td>{item.service_name}</td>
                          <td>{item.days_on_rack} hari</td>
                        </tr>
                      ))
                    )}
                  </tbody>
                </table>
              </div>
            </section>

            <section className="analytics-chart-card">
              <div className="analytics-chart-head">
                <h3>Kualitas QC{showReviews ? ' & Dispute' : ''}</h3>
              </div>
              <div className="analytics-kpi-grid">
                <KpiCard
                  label="QC Gagal"
                  value={`${overview.quality.qc_fail_pct}%`}
                  sub={`${overview.quality.qc_fail} dari ${overview.quality.total_qc} QC`}
                />
                <KpiCard
                  label="Dicuci ulang karena belum bersih"
                  value={`${overview.quality.rework_pct}%`}
                  sub={`${overview.quality.rework_count} baris`}
                />
              </div>

              {showReviews && (
                <div className="analytics-data-table-wrap">
                  <table className="analytics-data-table">
                    <thead>
                      <tr>
                        <th>Kategori Dispute</th>
                        <th>Jumlah</th>
                      </tr>
                    </thead>
                    <tbody>
                      {(overview.reviews.disputes || []).length === 0 ? (
                        <tr>
                          <td colSpan={2}>Tidak ada dispute pada periode ini.</td>
                        </tr>
                      ) : (
                        overview.reviews.disputes.map((d) => (
                          <tr key={d.category}>
                            <td>{d.category}</td>
                            <td>{d.count}</td>
                          </tr>
                        ))
                      )}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>
        </>
      )}
        </>
      )}
    </div>
  )
}
