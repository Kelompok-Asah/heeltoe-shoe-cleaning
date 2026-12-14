const BADGE_CONFIG = {
  good: { icon: '✓', label: 'Bagus', cls: 'good' },
  watch: { icon: '!', label: 'Perlu diperhatikan', cls: 'watch' },
  bad: { icon: '✕', label: 'Bermasalah', cls: 'bad' },
}

export function StatusBadge({ status = 'watch', label }) {
  const cfg = BADGE_CONFIG[status] || BADGE_CONFIG.watch
  return (
    <span className={`story-status-badge ${cfg.cls}`}>
      <span aria-hidden="true">{cfg.icon}</span>
      <span>{label || cfg.label}</span>
    </span>
  )
}

export function ExplainTip({ text, title = 'Penjelasan' }) {
  if (!text) return null
  return (
    <span className="story-tip-wrap">
      <button
        type="button"
        className="story-tip-btn"
        title={text}
        aria-label={`${title}: ${text}`}
      >
        ?
      </button>
    </span>
  )
}
