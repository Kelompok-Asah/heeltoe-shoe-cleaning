import { useCallback, useEffect, useState } from 'react'

import { api } from '../../services/api'
import '../../styles/reviews.css'

const ANALYSIS_LABEL = {
  PENDING: 'Menunggu analisis',
  COMPLETED: 'Selesai dianalisis',
  FAILED: 'Analisis gagal',
}

function formatReviewDate(value) {
  if (!value) return '-'

  const date = new Date(String(value).replace(' ', 'T'))

  if (Number.isNaN(date.getTime())) return String(value)

  return new Intl.DateTimeFormat('id-ID', {
    day: '2-digit',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date)
}

function formatCount(value) {
  return Number(value || 0).toLocaleString('id-ID')
}

export default function ReviewsPage() {
  const [summary, setSummary] = useState(null)
  const [reviews, setReviews] = useState([])
  const [filters, setFilters] = useState({
    sentiment: 'all',
    rating: 'all',
    analysis_status: 'all',
  })
  const [loading, setLoading] = useState(true)
  const [error, setError] = useState('')

  const loadReviews = useCallback(async () => {
    setLoading(true)
    setError('')

    try {
      const params = new URLSearchParams({ limit: '100' })

      if (filters.sentiment !== 'all') {
        params.set('sentiment', filters.sentiment)
      }

      if (filters.rating !== 'all') {
        params.set('rating', filters.rating)
      }

      if (filters.analysis_status !== 'all') {
        params.set('analysis_status', filters.analysis_status)
      }

      const [summaryResult, listResult] = await Promise.all([
        api('/api/reviews/summary'),
        api('/api/reviews?' + params.toString()),
      ])

      setSummary(summaryResult)
      setReviews(Array.isArray(listResult.reviews) ? listResult.reviews : [])
    } catch (err) {
      setError(err.message || 'Gagal memuat analisis ulasan.')
    } finally {
      setLoading(false)
    }
  }, [filters])

  useEffect(() => {
    loadReviews()
  }, [loadReviews])

  const total = Number(summary?.total) || 0
  const average = Number(summary?.average_rating) || 0

  const sentiments = Array.isArray(summary?.sentiments)
    ? summary.sentiments
    : []

  const ratings = Array.isArray(summary?.ratings)
    ? summary.ratings
    : []

  const maxRatingCount = Math.max(
    1,
    ...ratings.map((item) => Number(item.count) || 0)
  )

  return (
    <div className="review-page">
      <div className="page-head review-page-header">
        <div>
          <h1>Ulasan pelanggan</h1>
          <p className="muted">
            Pantau rating, komentar pelanggan, dan hasil analisis sentimen AI.
          </p>
        </div>

        <button
          type="button"
          className="btn btn-ghost"
          onClick={loadReviews}
          disabled={loading}
        >
          {loading ? 'Memuat...' : 'Muat ulang'}
        </button>
      </div>

      {error && (
        <div className="alert-box danger review-alert" role="alert">
          {error}
        </div>
      )}

      {loading && !summary && (
        <div className="card card-pad review-empty" role="status">
          Memuat data ulasan pelanggan...
        </div>
      )}

      {summary && (
        <>
          <div className="kpis review-kpis">
            <div className="kpi">
              <div className="label">Total ulasan</div>
              <div className="value">{formatCount(total)}</div>
              <div className="sub">Ulasan dari pesanan selesai</div>
            </div>

            <div className="kpi">
              <div className="label">Rata-rata rating</div>
              <div className="value">
                {average.toFixed(2)}
                <span className="review-kpi-star" aria-hidden="true">★</span>
              </div>
              <div className="sub">Skala penilaian 1 sampai 5</div>
            </div>

            <div className="kpi">
              <div className="label">Menunggu analisis</div>
              <div className="value">{formatCount(summary.pending_analysis)}</div>
              <div className="sub">Komentar belum dianalisis</div>
            </div>

            <div className="kpi">
              <div className="label">Analisis gagal</div>
              <div className="value">{formatCount(summary.failed_analysis)}</div>
              <div className="sub">Perlu pemeriksaan layanan AI</div>
            </div>
          </div>

          <div className="review-overview-grid">
            <section className="card review-panel">
              <div className="card-head">
                <h3>Distribusi sentimen</h3>
              </div>
              <div className="card-body">
                {sentiments.length ? (
                  <div className="review-sentiment-list">
                    {sentiments.map((item) => {
                      const percentage = total
                        ? Math.round((Number(item.count) / total) * 100)
                        : 0

                      return (
                        <div className="review-sentiment-row" key={item.sentiment}>
                          <div className="review-sentiment-label">
                            <strong>{item.sentiment || 'Belum dianalisis'}</strong>
                            <span className="muted small">
                              {formatCount(item.count)} ({percentage}%)
                            </span>
                          </div>
                          <div
                            className="review-meter"
                            role="img"
                            aria-label={item.sentiment + ': ' + percentage + '%'}
                          >
                            <div
                              className="review-meter-fill"
                              style={{ width: percentage + '%' }}
                            />
                          </div>
                        </div>
                      )
                    })}
                  </div>
                ) : (
                  <p className="muted small">Belum ada data sentimen.</p>
                )}
              </div>
            </section>

            <section className="card review-panel">
              <div className="card-head">
                <h3>Distribusi rating</h3>
              </div>
              <div className="card-body">
                <div className="review-rating-list">
                  {[5, 4, 3, 2, 1].map((rating) => {
                    const item = ratings.find(
                      (entry) => Number(entry.rating) === rating
                    )

                    const count = Number(item?.count) || 0
                    const percentage = total
                      ? Math.round((count / total) * 100)
                      : 0

                    return (
                      <div className="review-rating-row" key={rating}>
                        <strong>{rating} <span aria-hidden="true">★</span></strong>
                        <div className="review-meter">
                          <div
                            className="review-meter-fill"
                            style={{
                              width: Math.min(
                                100,
                                (count / maxRatingCount) * 100
                              ) + '%',
                            }}
                          />
                        </div>
                        <span className="muted small">
                          {formatCount(count)} ({percentage}%)
                        </span>
                      </div>
                    )
                  })}
                </div>
              </div>
            </section>
          </div>

          <section className="card review-list-panel">
            <div className="card-head review-list-heading">
              <div>
                <h3>Daftar ulasan</h3>
                <p className="muted small">
                  Menampilkan maksimal 100 ulasan terbaru.
                </p>
              </div>

              <div className="review-filters">
                <label>
                  <span>Sentimen</span>
                  <select
                    value={filters.sentiment}
                    onChange={(event) =>
                      setFilters((current) => ({
                        ...current,
                        sentiment: event.target.value,
                      }))
                    }
                  >
                    <option value="all">Semua sentimen</option>
                    {sentiments.map((item) => (
                      <option
                        key={item.sentiment}
                        value={
                          item.sentiment === 'Belum dianalisis'
                            ? '__pending__'
                            : item.sentiment
                        }
                      >
                        {item.sentiment}
                      </option>
                    ))}
                  </select>
                </label>

                <label>
                  <span>Rating</span>
                  <select
                    value={filters.rating}
                    onChange={(event) =>
                      setFilters((current) => ({
                        ...current,
                        rating: event.target.value,
                      }))
                    }
                  >
                    <option value="all">Semua rating</option>
                    <option value="5">5 bintang</option>
                    <option value="4">4 bintang</option>
                    <option value="3">3 bintang</option>
                    <option value="2">2 bintang</option>
                    <option value="1">1 bintang</option>
                  </select>
                </label>

                <label>
                  <span>Status analisis</span>
                  <select
                    value={filters.analysis_status}
                    onChange={(event) =>
                      setFilters((current) => ({
                        ...current,
                        analysis_status: event.target.value,
                      }))
                    }
                  >
                    <option value="all">Semua status</option>
                    <option value="COMPLETED">Selesai</option>
                    <option value="PENDING">Menunggu</option>
                    <option value="FAILED">Gagal</option>
                  </select>
                </label>
              </div>
            </div>

            <div className="review-list-body">
              {reviews.length ? (
                <div className="review-entries">
                  {reviews.map((review) => (
                    <article className="review-entry" key={review.id}>
                      <div className="review-entry-top">
                        <div>
                          <strong>{review.customer_name}</strong>
                          <span className="muted small">
                            {' · '}Order {review.order_code}
                          </span>
                        </div>
                        <span className="small muted">
                          {formatReviewDate(review.created_at)}
                        </span>
                      </div>

                      <div className="review-entry-rating">
                        <span className="review-stars">
                          {'★'.repeat(Number(review.rating) || 0)}
                        </span>
                        <strong>{review.rating}/5</strong>
                      </div>

                      <p className="review-entry-comment">
                        {review.comment}
                      </p>

                      <div className="review-entry-meta">
                        <span className="badge b-info">
                          {review.sentiment || 'Belum dianalisis'}
                        </span>
                        <span className="badge">
                          {ANALYSIS_LABEL[review.analysis_status] ||
                            review.analysis_status}
                        </span>

                        {review.confidence !== null &&
                          review.confidence !== undefined && (
                            <span className="small muted">
                              Confidence: {(
                                Number(review.confidence) * 100
                              ).toFixed(1)}%
                            </span>
                          )}
                      </div>
                    </article>
                  ))}
                </div>
              ) : (
                <div className="review-empty">
                  <strong>Belum ada ulasan yang cocok.</strong>
                  <p className="muted small">
                    Ulasan akan muncul setelah pelanggan menyelesaikan pesanan dan mengirimkan penilaian.
                  </p>
                </div>
              )}
            </div>
          </section>
        </>
      )}
    </div>
  )
}
