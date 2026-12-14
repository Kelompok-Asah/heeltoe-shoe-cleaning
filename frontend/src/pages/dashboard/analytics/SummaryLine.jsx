import { ExplainTip, StatusBadge } from './StatusBadge'

function formatChangeText(pct) {
  if (pct === null || pct === undefined) return null
  if (Math.abs(pct) < 0.1) return 'sama dengan periode lalu'
  const arrow = pct > 0 ? '↑' : '↓'
  const word = pct > 0 ? 'naik' : 'turun'
  return `${arrow} ${word} ${Math.abs(pct).toLocaleString('id-ID', { maximumFractionDigits: 1 })}%`
}

export function StatCard({ card }) {
  const changeText = formatChangeText(card.pct_change)
  return (
    <article className="story-stat-card">
      <div className="story-stat-top">
        <span className="story-stat-label">
          {card.label} <ExplainTip text={card.explain} title={card.label} />
        </span>
        <StatusBadge status={card.status} label={card.status_label} />
      </div>
      <div className="story-stat-value">{card.display}</div>
      {changeText && <div className="story-stat-change">{changeText}</div>}
    </article>
  )
}

export function SummaryLine({ summary, cards = [] }) {
  return (
    <section className="story-hero" aria-label="Ringkasan utama">
      <p className="story-summary-text">{summary}</p>
      <div className="story-stat-grid">
        {cards.slice(0, 4).map((card) => (
          <StatCard key={card.id} card={card} />
        ))}
      </div>
    </section>
  )
}
