import { useState } from 'react'
import { formatRupiah } from '../../services/api'

function ChartCard({ title, legend, tableColumns, tableRows, ariaLabel, children }) {
  const [showTable, setShowTable] = useState(false)

  return (
    <section className="analytics-chart-card">
      <div className="analytics-chart-head">
        <h3>{title}</h3>
        <div className="analytics-chart-actions">
          <button
            type="button"
            className="analytics-table-toggle"
            onClick={() => setShowTable((v) => !v)}
            aria-expanded={showTable}
          >
            {showTable ? 'Lihat grafik' : 'Lihat tabel'}
          </button>
        </div>
      </div>

      {legend && <div className="analytics-legend">{legend}</div>}

      {showTable ? (
        <div className="analytics-data-table-wrap">
          <table className="analytics-data-table">
            <thead>
              <tr>
                {tableColumns.map((col) => (
                  <th key={col.key}>{col.label}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {tableRows.length === 0 ? (
                <tr>
                  <td colSpan={tableColumns.length}>Tidak ada data pada periode ini.</td>
                </tr>
              ) : (
                tableRows.map((row, idx) => (
                  <tr key={idx}>
                    {tableColumns.map((col) => (
                      <td key={col.key}>
                        {col.format ? col.format(row[col.key], row) : row[col.key]}
                      </td>
                    ))}
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      ) : (
        <div className="analytics-svg-wrap" role="img" aria-label={ariaLabel}>
          {children}
        </div>
      )}
    </section>
  )
}

export function TrendChart({ data = [], showMoney = false }) {
  const maxOrders = Math.max(1, ...data.map((d) => d.orders || 0))
  const width = Math.max(520, data.length * 28)
  const height = 220
  const padL = 40
  const padR = 20
  const padT = 20
  const padB = 36
  const plotW = width - padL - padR
  const plotH = height - padT - padB

  const barW = data.length ? Math.max(8, Math.min(24, plotW / data.length - 4)) : 12

  const columns = [
    { key: 'period', label: 'Periode' },
    { key: 'orders', label: 'Order' },
    { key: 'pairs', label: 'Pasang' },
    ...(showMoney ? [{ key: 'value', label: 'Nilai Layanan', format: formatRupiah }] : []),
  ]

  return (
    <div className="analytics-chart-card wide">
      <ChartCard
        title={showMoney ? 'Tren Order & Nilai Layanan' : 'Tren Jumlah Order'}
        ariaLabel="Grafik tren jumlah order per periode"
        tableColumns={columns}
        tableRows={data}
        legend={
          <>
            <span className="analytics-legend-item">
              <span className="analytics-swatch" style={{ background: '#0f766e' }} />
              Jumlah order
            </span>
            {showMoney && (
              <span className="analytics-legend-item">
                <span className="analytics-swatch" style={{ background: '#d97706' }} />
                Nilai layanan (di tabel / tooltip)
              </span>
            )}
          </>
        }
      >
        {data.length === 0 ? (
          <div className="analytics-state-box">Tidak ada data tren pada filter ini.</div>
        ) : (
          <svg
            className="analytics-chart-svg"
            viewBox={`0 0 ${width} ${height}`}
            preserveAspectRatio="xMidYMid meet"
          >
            {[0, 0.5, 1].map((t) => {
              const y = padT + plotH * (1 - t)
              const val = Math.round(maxOrders * t)
              return (
                <g key={t}>
                  <line x1={padL} y1={y} x2={width - padR} y2={y} stroke="#e2e8f0" strokeDasharray="3 3" />
                  <text x={padL - 6} y={y + 4} textAnchor="end" fontSize="10" fill="#64748b">
                    {val}
                  </text>
                </g>
              )
            })}
            {data.map((d, idx) => {
              const x = padL + (idx + 0.5) * (plotW / data.length) - barW / 2
              const h = ((d.orders || 0) / maxOrders) * plotH
              const y = padT + plotH - h
              const labelStep = data.length > 14 ? Math.ceil(data.length / 10) : 1
              const moneyNote = showMoney && d.value != null ? ` · ${formatRupiah(d.value)}` : ''
              return (
                <g key={d.period}>
                  <rect x={x} y={y} width={barW} height={Math.max(2, h)} rx="3" fill="#0f766e">
                    <title>{`${d.period}: ${d.orders} order, ${d.pairs} pasang${moneyNote}`}</title>
                  </rect>
                  {idx % labelStep === 0 && (
                    <text
                      x={x + barW / 2}
                      y={height - 12}
                      textAnchor="middle"
                      fontSize="10"
                      fill="#475569"
                    >
                      {String(d.period).slice(-5)}
                    </text>
                  )}
                </g>
              )
            })}
          </svg>
        )}
      </ChartCard>
    </div>
  )
}

export function ServiceMixChart({ data = [], showMoney = false }) {
  const maxPairs = Math.max(1, ...data.map((d) => d.pairs || 0))
  const rowH = 30
  const height = Math.max(120, data.length * rowH + 24)
  const columns = [
    { key: 'service_name', label: 'Layanan' },
    { key: 'pairs', label: 'Pasang' },
    { key: 'orders', label: 'Order' },
    ...(showMoney ? [{ key: 'value', label: 'Nilai Layanan', format: formatRupiah }] : []),
  ]

  return (
    <ChartCard
      title="Bauran Layanan"
      ariaLabel="Grafik batang horizontal bauran layanan berdasarkan jumlah pasang"
      tableColumns={columns}
      tableRows={data}
      legend={
        <span className="analytics-legend-item">
          <span className="analytics-swatch" style={{ background: '#2563eb' }} />
          Jumlah pasang per layanan
        </span>
      }
    >
      {data.length === 0 ? (
        <div className="analytics-state-box">Belum ada data layanan.</div>
      ) : (
        <svg className="analytics-chart-svg" viewBox={`0 0 460 ${height}`}>
          {data.map((d, i) => {
            const y = 12 + i * rowH
            const w = ((d.pairs || 0) / maxPairs) * 230
            return (
              <g key={d.service_name}>
                <text x="4" y={y + 15} fontSize="11" fill="#1e293b" fontWeight="600">
                  {d.service_name}
                </text>
                <rect x="150" y={y + 3} width={Math.max(3, w)} height="16" rx="4" fill="#2563eb">
                  <title>{`${d.service_name}: ${d.pairs} pasang (${d.orders} order)`}</title>
                </rect>
                <text x={156 + Math.max(3, w)} y={y + 15} fontSize="11" fill="#475569">
                  {d.pairs} pasang
                </text>
              </g>
            )
          })}
        </svg>
      )}
    </ChartCard>
  )
}

export function StatusQueueChart({ data = [] }) {
  const maxOrders = Math.max(1, ...data.map((d) => d.orders || 0))
  const rowH = 30
  const height = Math.max(120, data.length * rowH + 24)
  const columns = [
    { key: 'status', label: 'Status' },
    { key: 'orders', label: 'Order' },
    { key: 'pairs', label: 'Pasang' },
  ]

  return (
    <ChartCard
      title="Antrian Aktif per Status"
      ariaLabel="Grafik jumlah order aktif per status"
      tableColumns={columns}
      tableRows={data}
      legend={
        <span className="analytics-legend-item">
          <span className="analytics-swatch" style={{ background: '#d97706' }} />
          Order belum selesai
        </span>
      }
    >
      {data.length === 0 ? (
        <div className="analytics-state-box">Tidak ada antrian aktif saat ini.</div>
      ) : (
        <svg className="analytics-chart-svg" viewBox={`0 0 440 ${height}`}>
          {data.map((d, i) => {
            const y = 12 + i * rowH
            const w = ((d.orders || 0) / maxOrders) * 220
            return (
              <g key={d.status}>
                <text x="4" y={y + 15} fontSize="11" fill="#1e293b" fontWeight="600">
                  {d.status}
                </text>
                <rect x="130" y={y + 3} width={Math.max(3, w)} height="16" rx="4" fill="#d97706">
                  <title>{`${d.status}: ${d.orders} order (${d.pairs} pasang)`}</title>
                </rect>
                <text x={136 + Math.max(3, w)} y={y + 15} fontSize="11" fill="#475569">
                  {d.orders} order
                </text>
              </g>
            )
          })}
        </svg>
      )}
    </ChartCard>
  )
}

export function WorkloadChart({ data = [] }) {
  const maxTotal = Math.max(1, ...data.map((d) => d.total || 0))
  const rowH = 34
  const height = Math.max(120, data.length * rowH + 24)
  const columns = [
    { key: 'staff_name', label: 'Staf' },
    { key: 'pending', label: 'Menunggu' },
    { key: 'in_progress', label: 'Dikerjakan' },
    { key: 'waiting_qc', label: 'Menunggu QC' },
    { key: 'completed', label: 'Selesai' },
    { key: 'on_time_pct', label: 'Tepat Waktu (%)', format: (v) => (v != null ? `${v}%` : '-') },
  ]

  return (
    <ChartCard
      title="Pembagian Kerja Tim"
      ariaLabel="Grafik batang bertumpuk beban kerja dan ketepatan waktu per staf"
      tableColumns={columns}
      tableRows={data}
      legend={
        <>
          <span className="analytics-legend-item">
            <span className="analytics-swatch" style={{ background: '#94a3b8' }} /> Menunggu
          </span>
          <span className="analytics-legend-item">
            <span className="analytics-swatch" style={{ background: '#f59e0b' }} /> Dikerjakan/QC
          </span>
          <span className="analytics-legend-item">
            <span className="analytics-swatch" style={{ background: '#16a34a' }} /> Selesai
          </span>
        </>
      }
    >
      {data.length === 0 ? (
        <div className="analytics-state-box">Belum ada data staf.</div>
      ) : (
        <svg className="analytics-chart-svg" viewBox={`0 0 460 ${height}`}>
          {data.map((d, i) => {
            const y = 12 + i * rowH
            const scale = 210 / maxTotal
            const wWait = (d.pending || 0) * scale
            const wProg = ((d.in_progress || 0) + (d.waiting_qc || 0)) * scale
            const wDone = (d.completed || 0) * scale
            const endX = 120 + wWait + wProg + wDone
            return (
              <g key={d.staff_name}>
                <text x="4" y={y + 16} fontSize="11" fill="#1e293b" fontWeight="600">
                  {d.staff_name}
                </text>
                <rect x="120" y={y + 4} width={wWait} height="16" fill="#94a3b8">
                  <title>{`Menunggu: ${d.pending}`}</title>
                </rect>
                <rect x={120 + wWait} y={y + 4} width={wProg} height="16" fill="#f59e0b">
                  <title>{`Dikerjakan/QC: ${(d.in_progress || 0) + (d.waiting_qc || 0)}`}</title>
                </rect>
                <rect x={120 + wWait + wProg} y={y + 4} width={wDone} height="16" fill="#16a34a">
                  <title>{`Selesai: ${d.completed}`}</title>
                </rect>
                <text x={endX + 6} y={y + 16} fontSize="11" fill="#475569">
                  {d.total} ({d.on_time_pct != null ? `${d.on_time_pct}%` : '-'})
                </text>
              </g>
            )
          })}
        </svg>
      )}
    </ChartCard>
  )
}

export function TurnaroundChart({ data = [] }) {
  const maxDays = Math.max(1, ...data.map((d) => Math.max(d.avg_actual_days || 0, d.avg_target_days || 0)))
  const rowH = 34
  const height = Math.max(120, data.length * rowH + 24)
  const columns = [
    { key: 'service_name', label: 'Layanan' },
    { key: 'avg_actual_days', label: 'Aktual (hari)', format: (v) => (v != null ? v : '-') },
    { key: 'avg_target_days', label: 'Target (hari)' },
    { key: 'on_time_pct', label: 'Tepat Waktu (%)', format: (v) => (v != null ? `${v}%` : '-') },
  ]

  return (
    <ChartCard
      title="Lama Pengerjaan (Hari) — Target vs Kenyataan"
      ariaLabel="Grafik perbandingan rata-rata hari pengerjaan aktual dan target per layanan"
      tableColumns={columns}
      tableRows={data}
      legend={
        <>
          <span className="analytics-legend-item">
            <span className="analytics-swatch" style={{ background: '#0284c7' }} /> Aktual (hari)
          </span>
          <span className="analytics-legend-item">
            <span className="analytics-swatch" style={{ background: '#cbd5e1' }} /> Target (hari)
          </span>
        </>
      }
    >
      {data.length === 0 ? (
        <div className="analytics-state-box">Belum ada data turnaround.</div>
      ) : (
        <svg className="analytics-chart-svg" viewBox={`0 0 460 ${height}`}>
          {data.map((d, i) => {
            const y = 12 + i * rowH
            const wAct = ((d.avg_actual_days || 0) / maxDays) * 200
            const wTgt = ((d.avg_target_days || 0) / maxDays) * 200
            return (
              <g key={d.service_name}>
                <text x="4" y={y + 16} fontSize="11" fill="#1e293b" fontWeight="600">
                  {d.service_name}
                </text>
                <rect x="145" y={y + 2} width={Math.max(2, wAct)} height="9" rx="2" fill="#0284c7">
                  <title>{`Aktual: ${d.avg_actual_days ?? '-'} hari`}</title>
                </rect>
                <rect x="145" y={y + 13} width={Math.max(2, wTgt)} height="9" rx="2" fill="#cbd5e1">
                  <title>{`Target: ${d.avg_target_days} hari`}</title>
                </rect>
                <text x={152 + Math.max(wAct, wTgt)} y={y + 16} fontSize="11" fill="#475569">
                  {d.avg_actual_days ?? '-'} / {d.avg_target_days} hari
                </text>
              </g>
            )
          })}
        </svg>
      )}
    </ChartCard>
  )
}

const DAY_NAMES = ['Min', 'Sen', 'Sel', 'Rab', 'Kam', 'Jum', 'Sab']

export function HeatmapChart({ data = [] }) {
  const hours = Array.from({ length: 15 }, (_, i) => i + 8) // 08..22
  const lookup = new Map(data.map((d) => [`${d.dow}-${d.hour}`, d.orders]))
  const maxVal = Math.max(1, ...data.map((d) => d.orders || 0))

  const tableRows = data.map((d) => ({
    day: DAY_NAMES[d.dow] || d.dow,
    hour: `${String(d.hour).padStart(2, '0')}:00`,
    orders: d.orders,
  }))

  return (
    <div className="analytics-chart-card wide">
      <ChartCard
        title="Hari & Jam Paling Ramai (Hari × Jam)"
        ariaLabel="Heatmap intensitas order berdasarkan hari dalam minggu dan jam"
        tableColumns={[
          { key: 'day', label: 'Hari' },
          { key: 'hour', label: 'Jam' },
          { key: 'orders', label: 'Jumlah Order' },
        ]}
        tableRows={tableRows}
      >
        <table className="analytics-heatmap-table">
          <thead>
            <tr>
              <th>Hari</th>
              {hours.map((h) => (
                <th key={h}>{String(h).padStart(2, '0')}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {[1, 2, 3, 4, 5, 6, 0].map((dow) => (
              <tr key={dow}>
                <th>{DAY_NAMES[dow]}</th>
                {hours.map((h) => {
                  const val = lookup.get(`${dow}-${h}`) || 0
                  const intensity = val / maxVal
                  const bg = val === 0 ? '#f8fafc' : `rgba(15, 118, 110, ${0.15 + intensity * 0.8})`
                  const color = intensity > 0.55 ? '#fff' : '#0f172a'
                  return (
                    <td
                      key={h}
                      className="analytics-heatmap-cell"
                      style={{ background: bg, color }}
                      title={`${DAY_NAMES[dow]} ${String(h).padStart(2, '0')}:00 — ${val} order`}
                    >
                      {val || ''}
                    </td>
                  )
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </ChartCard>
    </div>
  )
}
