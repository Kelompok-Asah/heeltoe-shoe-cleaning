import { useState } from 'react'
import { Link } from 'react-router-dom'
import { formatRupiah } from '../../../services/api'
import { ExplainTip, StatusBadge } from './StatusBadge'

function ChapterShell({ chapter, tableColumns, tableRows, extraBottom, children }) {
  const [showTable, setShowTable] = useState(false)

  return (
    <section className="story-chapter">
      <div className="story-chapter-head">
        <div className="story-chapter-title-row">
          <h2>
            {chapter.title} <ExplainTip text={chapter.explain} title={chapter.title} />
          </h2>
          <StatusBadge status={chapter.status} label={chapter.status_label} />
        </div>
        <p className="story-chapter-headline">{chapter.headline}</p>
      </div>

      {tableColumns && (
        <div className="story-chapter-toolbar">
          <button
            type="button"
            className="analytics-table-toggle"
            onClick={() => setShowTable((v) => !v)}
            aria-expanded={showTable}
          >
            {showTable ? 'Lihat grafik' : 'Lihat tabel'}
          </button>
        </div>
      )}

      {showTable && tableColumns ? (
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
        children
      )}

      {extraBottom}

      <div className="story-advice">
        <strong>Saran:</strong> {chapter.advice}
      </div>
    </section>
  )
}

function PopularServicesChapter({ chapter }) {
  const items = chapter.chart?.items || []
  const maxPairs = Math.max(1, ...items.map((i) => i.pairs || 0))
  const height = Math.max(100, items.length * 38 + 16)

  return (
    <ChapterShell
      chapter={chapter}
      tableColumns={[
        { key: 'service_name', label: 'Layanan' },
        { key: 'pairs', label: 'Pasang' },
        { key: 'orders', label: 'Order' },
        { key: 'share_pct', label: 'Porsi (%)', format: (v) => `${v}%` },
      ]}
      tableRows={items}
    >
      {items.length === 0 ? (
        <p className="story-empty-inline">Belum ada layanan yang dikerjakan.</p>
      ) : (
        <div className="analytics-svg-wrap" role="img" aria-label="Grafik 5 layanan terlaris">
          <svg className="analytics-chart-svg" viewBox={`0 0 500 ${height}`}>
            {items.map((item, idx) => {
              const y = 12 + idx * 38
              const w = ((item.pairs || 0) / maxPairs) * 230
              const fill = item.is_top ? '#0f766e' : '#cbd5e1'
              return (
                <g key={item.service_name}>
                  <text x="4" y={y + 16} fontSize="13" fill="#0f172a" fontWeight={item.is_top ? '700' : '500'}>
                    {item.service_name}
                  </text>
                  <rect x="165" y={y + 2} width={Math.max(4, w)} height="20" rx="5" fill={fill} />
                  <text x={173 + Math.max(4, w)} y={y + 16} fontSize="12" fill="#334155" fontWeight="600">
                    {item.pairs} pasang ({item.share_pct}%)
                  </text>
                </g>
              )
            })}
          </svg>
        </div>
      )}
    </ChapterShell>
  )
}

function BusiestTimeChapter({ chapter }) {
  const items = chapter.chart?.items || []
  const maxOrders = Math.max(1, ...items.map((i) => i.orders || 0))

  return (
    <ChapterShell
      chapter={chapter}
      tableColumns={[
        { key: 'day', label: 'Hari' },
        { key: 'orders', label: 'Jumlah Order' },
      ]}
      tableRows={items}
      extraBottom={
        chapter.peak_hour_badge && (
          <div className="story-peak-badge">{chapter.peak_hour_badge}</div>
        )
      }
    >
      <div className="analytics-svg-wrap" role="img" aria-label="Grafik jumlah order 7 hari dalam sepekan">
        <svg className="analytics-chart-svg" viewBox="0 0 520 185">
          {items.map((item, idx) => {
            const colW = 520 / Math.max(1, items.length)
            const x = idx * colW + colW * 0.2
            const barW = colW * 0.6
            const h = ((item.orders || 0) / maxOrders) * 115
            const y = 140 - h
            const fill = item.is_peak ? '#0f766e' : '#cbd5e1'
            return (
              <g key={item.day}>
                <text x={x + barW / 2} y={Math.max(14, y - 6)} textAnchor="middle" fontSize="12" fill="#334155" fontWeight="700">
                  {item.orders}
                </text>
                <rect x={x} y={y} width={barW} height={Math.max(4, h)} rx="5" fill={fill} />
                <text x={x + barW / 2} y={165} textAnchor="middle" fontSize="12" fill="#0f172a" fontWeight={item.is_peak ? '700' : '500'}>
                  {item.day.slice(0, 3)}
                </text>
              </g>
            )
          })}
        </svg>
      </div>
    </ChapterShell>
  )
}

function OnTimeChapter({ chapter }) {
  const items = chapter.chart?.items || []
  const target = chapter.chart?.target_pct || 90
  const width = Math.max(480, items.length * 46)
  const height = 190
  const padL = 40
  const padR = 24
  const padT = 20
  const padB = 34
  const plotW = width - padL - padR
  const plotH = height - padT - padB

  const points = items.map((d, i) => {
    const x = items.length === 1 ? padL + plotW / 2 : padL + (i / (items.length - 1)) * plotW
    const y = padT + plotH * (1 - Math.min(100, Math.max(0, d.on_time_pct || 0)) / 100)
    return { ...d, x, y }
  })
  const minPt = points.reduce((best, cur) => (!best || cur.on_time_pct < best.on_time_pct ? cur : best), null)
  const targetY = padT + plotH * (1 - target / 100)

  const tightList = chapter.tight_services || []

  return (
    <ChapterShell
      chapter={chapter}
      tableColumns={[
        { key: 'week', label: 'Minggu' },
        { key: 'on_time_pct', label: 'Selesai Sesuai Janji (%)', format: (v) => `${v}%` },
        { key: 'orders', label: 'Order' },
      ]}
      tableRows={items}
      extraBottom={
        tightList.length > 0 && (
          <ul className="story-tight-list">
            {tightList.map((s) => (
              <li key={s.service_name}>{s.note}</li>
            ))}
          </ul>
        )
      }
    >
      {items.length === 0 ? (
        <p className="story-empty-inline">Belum ada data ketepatan waktu mingguan.</p>
      ) : (
        <div className="analytics-svg-wrap" role="img" aria-label="Grafik garis persentase selesai sesuai janji per minggu">
          <svg className="analytics-chart-svg" viewBox={`0 0 ${width} ${height}`}>
            <line x1={padL} y1={targetY} x2={width - padR} y2={targetY} stroke="#0f766e" strokeDasharray="5 4" strokeWidth="1.5" />
            <text x={width - padR} y={targetY - 5} textAnchor="end" fontSize="11" fill="#0f766e" fontWeight="700">
              Target {target}%
            </text>
            <polyline
              fill="none"
              stroke="#0f766e"
              strokeWidth="2.5"
              points={points.map((p) => `${p.x},${p.y}`).join(' ')}
            />
            {points.map((p) => {
              const isMin = minPt && p.week === minPt.week && p.on_time_pct < target
              return (
                <g key={p.week}>
                  <circle cx={p.x} cy={p.y} r={isMin ? 5 : 3.5} fill={isMin ? '#dc2626' : '#0f766e'}>
                    <title>{`${p.week}: ${p.on_time_pct}%`}</title>
                  </circle>
                  {isMin && (
                    <text x={p.x} y={Math.max(14, p.y - 8)} textAnchor="middle" fontSize="11" fill="#dc2626" fontWeight="700">
                      Terendah: {p.on_time_pct}%
                    </text>
                  )}
                  <text x={p.x} y={height - 10} textAnchor="middle" fontSize="10" fill="#475569">
                    {String(p.week).slice(-3)}
                  </text>
                </g>
              )
            })}
          </svg>
        </div>
      )}
    </ChapterShell>
  )
}

function ActionNowChapter({ chapter }) {
  const [openCard, setOpenCard] = useState(null)
  const actions = chapter.actions || []

  return (
    <ChapterShell chapter={chapter}>
      <div className="story-action-grid">
        {actions.map((act) => (
          <div key={act.id} className={`story-action-card ${act.status}`}>
            <div className="story-stat-top">
              <strong>{act.title}</strong>
              <StatusBadge status={act.status} label={act.status_label} />
            </div>
            <div className="story-action-val">{act.display}</div>
            <p className="story-action-meaning">{act.meaning}</p>
            <div className="story-action-foot">
              {act.items && act.items.length > 0 ? (
                <button
                  type="button"
                  className="btn btn-outline btn-sm story-btn-tall"
                  onClick={() => setOpenCard(openCard?.id === act.id ? null : act)}
                >
                  {openCard?.id === act.id ? 'Tutup daftar' : 'Lihat daftar'}
                </button>
              ) : (
                <Link to={act.route} className="btn btn-outline btn-sm story-btn-tall">
                  {act.action_label}
                </Link>
              )}
            </div>
          </div>
        ))}
      </div>

      {openCard && (
        <div className="story-drawer" role="region" aria-label={`Daftar ${openCard.title}`}>
          <div className="story-drawer-head">
            <strong>{openCard.title}</strong>
            <div className="story-drawer-links">
              <Link to={openCard.route} className="btn btn-primary btn-sm">
                Buka halaman terkait
              </Link>
              <button type="button" className="btn btn-outline btn-sm" onClick={() => setOpenCard(null)}>
                Tutup
              </button>
            </div>
          </div>
          <div className="analytics-data-table-wrap">
            <table className="analytics-data-table">
              <thead>
                <tr>
                  <th>Kode Order</th>
                  <th>Layanan</th>
                  <th>Info</th>
                </tr>
              </thead>
              <tbody>
                {openCard.items.map((it, idx) => (
                  <tr key={idx}>
                    <td><strong>{it.order_code}</strong></td>
                    <td>{it.service_name}</td>
                    <td>
                      {it.rack_location
                        ? `Rak ${it.rack_location} (${it.days_on_rack} hari)`
                        : `Janji: ${it.due_date || '-'} · ${it.staff_name || ''}`}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
    </ChapterShell>
  )
}

function CustomersMoneyChapter({ chapter }) {
  const items = chapter.chart?.items || []
  const maxVal = Math.max(1, ...items.map((i) => i.value || 0))
  const width = Math.max(480, items.length * 46)
  const height = 185

  return (
    <ChapterShell
      chapter={chapter}
      tableColumns={[
        { key: 'week', label: 'Minggu' },
        { key: 'orders', label: 'Order' },
        { key: 'value', label: 'Perkiraan Pemasukan', format: formatRupiah },
      ]}
      tableRows={items}
      extraBottom={
        <div className="story-money-meta">
          <div className="story-badges-row">
            <span className="story-peak-badge">{chapter.rating_badge}</span>
            <span>{chapter.top_dispute_text}</span>
          </div>
          <p className="story-disclaimer">{chapter.disclaimer}</p>
        </div>
      }
    >
      {items.length === 0 ? (
        <p className="story-empty-inline">Belum ada data pemasukan mingguan.</p>
      ) : (
        <div className="analytics-svg-wrap" role="img" aria-label="Grafik perkiraan pemasukan per minggu">
          <svg className="analytics-chart-svg" viewBox={`0 0 ${width} ${height}`}>
            {items.map((d, idx) => {
              const colW = (width - 20) / items.length
              const barW = Math.max(10, Math.min(28, colW * 0.65))
              const x = 10 + idx * colW + (colW - barW) / 2
              const h = ((d.value || 0) / maxVal) * 125
              const y = 148 - h
              return (
                <g key={d.week}>
                  <rect x={x} y={y} width={barW} height={Math.max(4, h)} rx="4" fill="#0f766e">
                    <title>{`${d.week}: ${formatRupiah(d.value)} (${d.orders} order)`}</title>
                  </rect>
                  <text x={x + barW / 2} y={170} textAnchor="middle" fontSize="10" fill="#475569">
                    {String(d.week).slice(-3)}
                  </text>
                </g>
              )
            })}
          </svg>
        </div>
      )}
    </ChapterShell>
  )
}

export default function StoryChapters({ chapters = [], onOpenDetail }) {
  return (
    <div className="story-chapters-list">
      {chapters.map((ch) => {
        if (ch.id === 'popular_services') return <PopularServicesChapter key={ch.id} chapter={ch} />
        if (ch.id === 'busiest_time') return <BusiestTimeChapter key={ch.id} chapter={ch} />
        if (ch.id === 'on_time_promise') return <OnTimeChapter key={ch.id} chapter={ch} />
        if (ch.id === 'action_now') return <ActionNowChapter key={ch.id} chapter={ch} />
        if (ch.id === 'customers_money') return <CustomersMoneyChapter key={ch.id} chapter={ch} />
        return null
      })}

      <section className="story-detail-cta">
        <div>
          <h3>Ingin melihat rincian lebih lengkap?</h3>
          <p>Buka mode Detail lengkap untuk melihat pembagian kerja tim, lama pengerjaan per layanan, dan jam sibuk lengkap.</p>
        </div>
        <button type="button" className="btn btn-outline story-btn-tall" onClick={onOpenDetail}>
          Buka Detail lengkap
        </button>
      </section>
    </div>
  )
}
