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
import StoryChapters from './analytics/StoryChapters'
import StoryHeader from './analytics/StoryHeader'
import { SummaryLine } from './analytics/SummaryLine'
import '../../styles/analytics.css'

function shiftIsoDate(isoDate, deltaDays) {
  const [y, m, d] = isoDate.split('-').map(Number)
  const dt = new Date(Date.UTC(y, m - 1, d + deltaDays))
  return dt.toISOString().slice(0, 10)
}

function rangeForChip(chipKey, maxDate) {
  const refTo = maxDate || new Date().toISOString().slice(0, 10)
  if (chipKey === '7d') return { from: shiftIsoDate(refTo, -6), to: refTo, grain: 'day' }
  if (chipKey === '30d') return { from: shiftIsoDate(refTo, -29), to: refTo, grain: 'day' }
  if (chipKey === 'year') return { from: `${refTo.slice(0, 4)}-01-01`, to: refTo, grain: 'month' }
  // Default: Bulan ini
  return { from: `${refTo.slice(0, 7)}-01`, to: refTo, grain: 'day' }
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

  const [mode, setMode] = useState('story')
  const [activeChip, setActiveChip] = useState('month')
  const [showAdvanced, setShowAdvanced] = useState(false)

  const [meta, setMeta] = useState(null)
  const [story, setStory] = useState(null)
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
  })

  const loadData = useCallback(async (nextFilters, chipKey = activeChip, targetMode = mode) => {
    setLoading(true)
    setError('')
    try {
      const metaParams = new URLSearchParams()
      if (nextFilters.source) metaParams.set('source', nextFilters.source)
      const metaRes = await api(`/api/analytics/meta?${metaParams.toString()}`)
      setMeta(metaRes)

      const activeSource = nextFilters.source || metaRes.active_source
      const srcInfo = metaRes.sources?.find((s) => s.source === activeSource)
      const computedRange =
        nextFilters.from && nextFilters.to
          ? { from: nextFilters.from, to: nextFilters.to, grain: nextFilters.grain || 'day' }
          : rangeForChip(chipKey, srcInfo?.max_date)

      const params = new URLSearchParams()
      params.set('source', activeSource)
      params.set('from', computedRange.from)
      params.set('to', computedRange.to)
      if (nextFilters.service) params.set('service', nextFilters.service)
      if (nextFilters.channel) params.set('channel', nextFilters.channel)
      if (nextFilters.staff) params.set('staff', nextFilters.staff)

      if (targetMode === 'story') {
        const storyRes = await api(`/api/analytics/story?${params.toString()}`)
        setStory(storyRes)
      } else {
        params.set('grain', computedRange.grain)
        if (nextFilters.compare) params.set('compare', '1')
        const [ovRes, snapRes] = await Promise.all([
          api(`/api/analytics/overview?${params.toString()}`),
          api(`/api/analytics/snapshot?source=${encodeURIComponent(activeSource)}`),
        ])
        setOverview(ovRes)
        setSnapshot(snapRes)
      }

      setFilters((prev) => ({
        ...prev,
        source: activeSource,
        from: computedRange.from,
        to: computedRange.to,
        grain: computedRange.grain,
      }))
    } catch (err) {
      setError(err.message || 'Gagal memuat data analitik.')
    } finally {
      setLoading(false)
    }
  }, [activeChip, mode])

  useEffect(() => {
    loadData(filters, 'month', 'story')
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  function handleSelectChip(chipKey) {
    const activeSrcInfo = meta?.sources?.find((s) => s.source === (filters.source || meta?.active_source))
    const range = rangeForChip(chipKey, activeSrcInfo?.max_date)
    const updated = { ...filters, ...range }
    setActiveChip(chipKey)
    setFilters(updated)
    loadData(updated, chipKey, mode)
  }

  function handleFilterChange(patch) {
    const updated = { ...filters, ...patch }
    setFilters(updated)
    loadData(updated, activeChip, mode)
  }

  function handleSourceChange(newSource) {
    const updated = {
      ...filters,
      source: newSource,
      from: '',
      to: '',
      service: '',
      staff: '',
    }
    setActiveChip('month')
    setFilters(updated)
    loadData(updated, 'month', mode)
  }

  function handleModeChange(nextMode) {
    setMode(nextMode)
    if (nextMode !== 'update') {
      loadData(filters, activeChip, nextMode)
    }
  }

  const showMoney = Boolean(overview?.money)
  const showReviews = Boolean(overview?.reviews)
  const activePeriod = mode === 'story' ? story?.period : overview?.range
  const isDemo = mode === 'story' ? Boolean(story?.is_demo) : Boolean(overview?.is_demo)

  return (
    <div className="analytics-page">
      <StoryHeader
        mode={mode}
        onModeChange={handleModeChange}
        isBackoffice={isBackoffice}
        isDemo={isDemo}
        period={activePeriod}
        activeChip={activeChip}
        onSelectChip={handleSelectChip}
        showAdvanced={showAdvanced}
        onToggleAdvanced={() => setShowAdvanced((v) => !v)}
        filters={filters}
        meta={meta}
        onFilterChange={handleFilterChange}
        onSourceChange={handleSourceChange}
      />

      {mode === 'update' && isBackoffice ? (
        <DataUpdatePanel
          meta={meta}
          isAdmin={isAdmin}
          onDataChanged={async (newSource) => {
            const next = newSource
              ? { ...filters, source: newSource, from: '', to: '' }
              : filters
            setActiveChip('month')
            setFilters(next)
            await loadData(next, 'month', 'story')
          }}
        />
      ) : error ? (
        <div className="analytics-state-box" role="alert">
          <p>{error}</p>
          <button
            type="button"
            className="btn btn-primary story-btn-tall"
            onClick={() => loadData(filters, activeChip, mode)}
          >
            Coba lagi
          </button>
        </div>
      ) : loading && ((mode === 'story' && !story) || (mode === 'detail' && !overview)) ? (
        <div className="story-skeleton" role="status" aria-label="Memuat data analitik">
          <div className="story-skeleton-line" />
          <div className="story-stat-grid">
            {[1, 2, 3, 4].map((n) => (
              <div key={n} className="story-skeleton-card" />
            ))}
          </div>
        </div>
      ) : mode === 'story' && story ? (
        story.cards?.[0]?.value === 0 ? (
          <div className="analytics-state-box">
            <p>Belum ada data. Coba pilih periode lain atau muat data demo.</p>
          </div>
        ) : (
          <>
            <SummaryLine summary={story.summary} cards={story.cards} />
            <StoryChapters
              chapters={story.chapters}
              onOpenDetail={() => handleModeChange('detail')}
            />
          </>
        )
      ) : overview ? (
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
              <div className="analytics-rack-bar" aria-label="Rak terisi">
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
      ) : null}
    </div>
  )
}
