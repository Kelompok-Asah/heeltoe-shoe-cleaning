import { useState } from 'react'

import { api } from '../../services/api'
import '../../styles/reviews.css'

const RATING_LABELS = {
  1: 'Sangat kecewa',
  2: 'Kurang puas',
  3: 'Cukup puas',
  4: 'Puas',
  5: 'Sangat puas',
}

function formatDate(value) {
  if (!value) return '-'

  const normalized = String(value).includes('T')
    ? String(value)
    : String(value).replace(' ', 'T')

  const date = new Date(normalized)

  if (Number.isNaN(date.getTime())) return String(value)

  return new Intl.DateTimeFormat('id-ID', {
    day: 'numeric',
    month: 'long',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  }).format(date)
}

export default function CustomerReviewForm({
  order,
  credentials,
  onRefresh,
}) {
  const [rating, setRating] = useState(5)
  const [comment, setComment] = useState('')
  const [submitting, setSubmitting] = useState(false)
  const [notice, setNotice] = useState('')
  const [error, setError] = useState('')

  if (!order || !['DELIVERED', 'PICKED_UP'].includes(order.status)) {
    return null
  }

  const review = order.review
  const cleanComment = comment.trim()
  const remainingCharacters = Math.max(0, 10 - cleanComment.length)

  async function handleSubmit(event) {
    event.preventDefault()

    if (!credentials || submitting) return

    if (cleanComment.length < 10) {
      setError('Komentar harus terdiri dari minimal 10 karakter.')
      return
    }

    setSubmitting(true)
    setError('')
    setNotice('')

    try {
      const result = await api('/api/public/reviews', {
        method: 'POST',
        body: {
          ...credentials,
          rating,
          comment: cleanComment,
        },
      })

      await onRefresh?.()

      setComment('')
      setNotice(
        result.message || 'Ulasan berhasil dikirim. Terima kasih!'
      )
    } catch (err) {
      setError(err.message || 'Ulasan gagal dikirim. Silakan coba lagi.')
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <section className="card card-pad review-customer-card">
      <div className="review-card-heading">
        <div className="review-heading-copy">
          <span className="review-eyebrow">
            {review ? 'FEEDBACK TERSIMPAN' : 'PENILAIAN PELANGGAN'}
          </span>

          <h3>
            {review
              ? 'Terima kasih atas ulasan Anda!'
              : 'Bagaimana pengalaman Anda?'}
          </h3>

          <p>
            {review
              ? 'Pendapat Anda membantu kami meningkatkan kualitas layanan.'
              : 'Kami senang mendengar pengalaman Anda menggunakan layanan HeelToe.'}
          </p>
        </div>

        <span className="review-heading-icon" aria-hidden="true">
          {'\u2605'}
        </span>
      </div>

      {review ? (
        <div className="review-submitted">
          <div className="review-submitted-rating">
            <div className="review-stars">
              {'\u2605'.repeat(Number(review.rating) || 0)}
            </div>
            <strong>{review.rating}/5</strong>
            <span>{RATING_LABELS[Number(review.rating)] || 'Rating pelanggan'}</span>
          </div>

          <blockquote className="review-comment">
            {review.comment}
          </blockquote>

          <div className="review-result-meta">
            <span className="review-status-pill success">
              Ulasan terkirim
            </span>

            <span className="review-status-pill neutral">
              {review.sentiment ||
                (review.analysis_status === 'FAILED'
                  ? 'Analisis belum berhasil'
                  : 'Menunggu analisis')}
            </span>

            {review.confidence !== null &&
              review.confidence !== undefined && (
                <span className="review-confidence">
                  Confidence {(Number(review.confidence) * 100).toFixed(1)}%
                </span>
              )}
          </div>

          <p className="review-date">
            Dikirim pada {formatDate(review.created_at)}
          </p>
        </div>
      ) : (
        <form className="review-customer-form" onSubmit={handleSubmit}>
          <div className="review-rating-section">
            <div className="review-field-heading">
              <label>Rating layanan</label>
              <span>Pilih 1 sampai 5 bintang</span>
            </div>

            <div
              className="review-star-picker"
              role="group"
              aria-label="Pilih rating layanan"
            >
              {[1, 2, 3, 4, 5].map((value) => (
                <button
                  key={value}
                  type="button"
                  className={
                    'review-star-button' +
                    (rating >= value ? ' is-active' : '')
                  }
                  aria-label={'Rating ' + value + ' dari 5'}
                  aria-pressed={rating === value}
                  title={'Rating ' + value}
                  onClick={() => setRating(value)}
                >
                  <span aria-hidden="true">{'\u2605'}</span>
                </button>
              ))}
            </div>

            <div className="review-rating-caption">
              <strong>{RATING_LABELS[rating]}</strong>
              <span>{rating} dari 5 bintang</span>
            </div>
          </div>

          <div className="review-comment-section">
            <div className="review-field-heading">
              <label htmlFor="customer-review-comment">
                Ceritakan pengalaman Anda
              </label>
              <span>Bagikan pendapat secara jujur</span>
            </div>

            <textarea
              id="customer-review-comment"
              className="review-comment-input"
              value={comment}
              onChange={(event) => {
                setComment(event.target.value)
                if (error) setError('')
              }}
              required
              minLength={10}
              maxLength={1000}
              rows={4}
              placeholder="Bagaimana hasil pencucian sepatu Anda? Ceritakan pengalaman menggunakan layanan kami..."
            />

            <div className="review-input-footer">
              <span className="review-minimum-hint">
                Minimal 10 karakter
              </span>

              <span
                className={
                  'review-character-count' +
                  (cleanComment.length >= 10 ? ' is-valid' : '')
                }
              >
                {comment.length}/1.000
              </span>
            </div>
          </div>

          {error && (
            <div className="review-feedback error" role="alert">
              <strong>Ulasan belum terkirim</strong>
              <span>{error}</span>
            </div>
          )}

          <div className="review-submit-row">
            <p>
              Terima kasih telah membantu kami menjadi lebih baik.
            </p>

            <button
              className="review-submit-btn"
              type="submit"
              disabled={submitting || cleanComment.length < 10}
            >
              {submitting ? (
                <>
                  <span className="review-spinner" aria-hidden="true" />
                  Mengirim...
                </>
              ) : (
                <>
                  Kirim ulasan
                  <span aria-hidden="true">&rarr;</span>
                </>
              )}
            </button>
          </div>
        </form>
      )}

      {notice && (
        <div className="review-feedback success" role="status">
          {notice}
        </div>
      )}
    </section>
  )
}
