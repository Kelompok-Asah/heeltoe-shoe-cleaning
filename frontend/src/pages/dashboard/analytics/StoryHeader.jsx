const PERIOD_CHIPS = [
  ['7d', '7 hari'],
  ['30d', '30 hari'],
  ['month', 'Bulan ini'],
  ['year', 'Tahun ini'],
]

export default function StoryHeader({
  mode,
  onModeChange,
  isBackoffice,
  isDemo,
  period,
  activeChip,
  onSelectChip,
  showAdvanced,
  onToggleAdvanced,
  filters,
  meta,
  onFilterChange,
  onSourceChange,
}) {
  return (
    <header className="story-header">
      <div className="story-header-top">
        <div>
          <h1>{mode === 'story' ? 'Cerita Bisnis HeelToe' : 'Analitik bisnis — Detail lengkap'}</h1>
          <p className="story-subtitle">
            {period?.from && period?.to
              ? `Periode: ${period.from} sampai ${period.to}`
              : 'Ringkasan kondisi usaha dan hal yang perlu dikerjakan hari ini.'}
          </p>
        </div>

        <div className="story-mode-tabs" role="tablist" aria-label="Mode tampilan analitik">
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'story'}
            className={`story-chip ${mode === 'story' ? 'active' : ''}`}
            onClick={() => onModeChange('story')}
          >
            Cerita
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={mode === 'detail'}
            className={`story-chip ${mode === 'detail' ? 'active' : ''}`}
            onClick={() => onModeChange('detail')}
          >
            Detail lengkap
          </button>
          {isBackoffice && (
            <button
              type="button"
              role="tab"
              aria-selected={mode === 'update'}
              className={`story-chip ${mode === 'update' ? 'active' : ''}`}
              onClick={() => onModeChange('update')}
            >
              Perbarui data
            </button>
          )}
        </div>
      </div>

      {isDemo && (
        <div className="analytics-demo-banner" role="status">
          <span>Data demo — bukan data asli UMKM</span>
          {period?.from && period?.to && (
            <span>Periode acuan: {period.from} s.d. {period.to}</span>
          )}
        </div>
      )}

      {mode !== 'update' && (
        <div className="story-controls">
          <div className="story-period-row">
            <div className="story-period-chips" role="group" aria-label="Pilih periode">
              {PERIOD_CHIPS.map(([key, label]) => (
                <button
                  key={key}
                  type="button"
                  className={`story-chip ${activeChip === key ? 'active' : ''}`}
                  onClick={() => onSelectChip(key)}
                >
                  {label}
                </button>
              ))}
            </div>

            <button
              type="button"
              className="story-adv-btn"
              aria-expanded={showAdvanced}
              onClick={onToggleAdvanced}
            >
              {showAdvanced ? 'Tutup filter lanjutan' : 'Filter lanjutan'}
            </button>
          </div>

          {showAdvanced && (
            <div className="analytics-filter-grid story-adv-grid">
              {isBackoffice && (
                <label className="analytics-field">
                  Sumber data
                  <select
                    value={filters.source || meta?.active_source || 'dummy'}
                    onChange={(e) => onSourceChange(e.target.value)}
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
                Layanan
                <select
                  value={filters.service}
                  onChange={(e) => onFilterChange({ service: e.target.value })}
                >
                  <option value="">Semua layanan</option>
                  {(meta?.filters?.services || []).map((svc) => (
                    <option key={svc} value={svc}>{svc}</option>
                  ))}
                </select>
              </label>

              <label className="analytics-field">
                Cara pesan
                <select
                  value={filters.channel}
                  onChange={(e) => onFilterChange({ channel: e.target.value })}
                >
                  <option value="">Semua cara pesan</option>
                  <option value="COUNTER">Datang langsung</option>
                  <option value="WEB">Pesan online</option>
                </select>
              </label>

              <label className="analytics-field">
                Staf
                <select
                  value={filters.staff}
                  onChange={(e) => onFilterChange({ staff: e.target.value })}
                >
                  <option value="">Semua staf</option>
                  {(meta?.filters?.staffs || []).map((st) => (
                    <option key={st} value={st}>{st}</option>
                  ))}
                </select>
              </label>
            </div>
          )}
        </div>
      )}
    </header>
  )
}
