import { useCallback, useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { useSearchParams } from 'react-router-dom'
import { api } from '../../services/api'
import { getBusinessName } from '../../utils/brand'

// Panel progress tracking pada detail order.
//
// Unit kerja adalah barang fisik: tiap sepatu punya kode unik yang dicetak dan
// ditempel supaya tidak tertukar antar pelanggan. Satu barang bisa memiliki
// beberapa tugas layanan yang dikerjakan staf berbeda. Pekerja menandai
// pekerjaannya selesai, lalu QC memeriksa tiap layanan lewat form catatan.

const STATUS_INFO = {
  PENDING: ['Menunggu', 'b-warn'],
  IN_PROGRESS: ['Sedang dikerjakan', 'b-brand'],
  WAITING_QC: ['Menunggu QC', 'b-info'],
  COMPLETED: ['Lolos QC', 'b-ok'],
  CANCELLED: ['Dibatalkan', ''],
}

const NEXT_STATUS_LABEL = {
  QC: 'Quality control',
  READY: 'Siap diambil / diantar',
}

function formatDateTime(value) {
  if (!value) return ''

  const date = new Date(String(value).replace(' ', 'T'))

  if (Number.isNaN(date.getTime())) return String(value)

  return date.toLocaleString('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  })
}

// Form pemeriksaan QC. Sengaja berupa form di halaman, bukan jendela popup,
// agar pemeriksa bisa membaca ulang catatannya sebelum menyimpan.
function QcForm({ task, busy, onSubmit, onCancel }) {
  const [result, setResult] = useState('PASS')
  const [note, setNote] = useState('')

  const needNote = result === 'FAIL'

  return (
    <form
      className="qc-form"
      onSubmit={(event) => {
        event.preventDefault()
        onSubmit(result, note)
      }}
    >
      <div className="small muted">
        Pemeriksaan QC — {task.service_name} · {task.unit_label} ({task.unit_code})
      </div>

      <div className="qc-form-row">
        <label>
          <input
            type="radio"
            name={`qc-${task.id}`}
            value="PASS"
            checked={result === 'PASS'}
            onChange={() => setResult('PASS')}
          />{' '}
          Lolos
        </label>

        <label>
          <input
            type="radio"
            name={`qc-${task.id}`}
            value="FAIL"
            checked={result === 'FAIL'}
            onChange={() => setResult('FAIL')}
          />{' '}
          Harus diulang
        </label>
      </div>

      <label className="field">
        <span>
          Catatan pemeriksa {needNote ? '(wajib)' : '(opsional)'}
        </span>

        <textarea
          rows={3}
          maxLength={500}
          value={note}
          required={needNote}
          placeholder={
            needNote
              ? 'Jelaskan bagian mana yang harus diulang'
              : 'Catatan hasil pemeriksaan'
          }
          onChange={(event) => setNote(event.target.value)}
        />
      </label>

      <div className="actions">
        <button type="submit" className="btn btn-primary btn-sm" disabled={busy}>
          {busy ? 'Menyimpan...' : 'Simpan hasil QC'}
        </button>

        <button type="button" className="btn btn-ghost btn-sm" disabled={busy} onClick={onCancel}>
          Batal
        </button>
      </div>
    </form>
  )
}

export default function OrderTasksPanel({ order, user, info, onChanged }) {
  const [searchParams] = useSearchParams()
  const highlighted = searchParams.get('barang')

  const [tasks, setTasks] = useState(order?.tasks || [])
  const [units, setUnits] = useState(order?.units || [])
  const [progress, setProgress] = useState(order?.progress || null)
  const [staff, setStaff] = useState([])
  const [busyId, setBusyId] = useState(null)
  const [qcFor, setQcFor] = useState(null)
  const [historyFor, setHistoryFor] = useState(null)
  const [history, setHistory] = useState([])
  const [printUnit, setPrintUnit] = useState(null)
  const [error, setError] = useState('')

  const isAdmin = user?.role === 'admin'
  const canQc = isAdmin || user?.role === 'backoffice'

  useEffect(() => {
    setTasks(order?.tasks || [])
    setUnits(order?.units || [])
    setProgress(order?.progress || null)
  }, [order])

  // Daftar staf hanya diperlukan admin untuk memilih penanggung jawab.
  useEffect(() => {
    let active = true

    if (!isAdmin) return undefined

    api('/api/users')
      .then((rows) => {
        if (active) setStaff(rows.filter((u) => u.active && u.role !== 'kurir'))
      })
      .catch(() => {
        // Daftar staf gagal dimuat; penugasan tetap bisa dilakukan staf sendiri.
      })

    return () => {
      active = false
    }
  }, [isAdmin])

  const apply = useCallback(
    async (taskId, request) => {
      setBusyId(taskId)
      setError('')

      try {
        const result = await request()

        setTasks(result.tasks)
        setUnits(result.units)
        setProgress(result.progress)
        setQcFor(null)

        if (onChanged) await onChanged()
      } catch (err) {
        setError(err.message || 'Gagal memperbarui tugas.')
      } finally {
        setBusyId(null)
      }
    },
    [onChanged]
  )

  const assign = (task, userId) =>
    apply(task.id, () =>
      api(`/api/tasks/${task.id}/assign`, {
        method: 'POST',
        body: { user_id: userId === '' ? null : Number(userId) },
      })
    )

  const changeStatus = (task, status) =>
    apply(task.id, () =>
      api(`/api/tasks/${task.id}/status`, { method: 'POST', body: { status } })
    )

  const submitQc = (task, result, note) =>
    apply(task.id, () =>
      api(`/api/tasks/${task.id}/review`, { method: 'POST', body: { result, note } })
    )

  async function toggleHistory(task) {
    if (historyFor === task.id) {
      setHistoryFor(null)
      return
    }

    setHistoryFor(task.id)
    setHistory([])

    try {
      setHistory(await api(`/api/tasks/${task.id}/reviews`))
    } catch (err) {
      setError(err.message || 'Gagal memuat riwayat QC.')
    }
  }

  // Label dicetak lewat area cetak tersembunyi, pola yang sama dengan nota.
  // Nomor rak disimpan saat input kehilangan fokus atau staf menekan Enter.
  // Nilai yang tidak berubah tidak dikirim, supaya riwayat order tidak penuh
  // catatan rak yang sama berulang kali.
  function saveRack(group, rack) {
    const value = String(rack || '').trim()

    if (value === String(group.rack || '')) return

    // Kunci sibuk dibuat bukan angka agar tidak bertabrakan dengan id tugas,
    // yang dipakai untuk menandai baris mana yang sedang diproses.
    apply(`unit-${group.id}`, () =>
      api(`/api/units/${group.id}/rack`, {
        method: 'POST',
        body: { rack_location: value },
      }))
  }

  function printLabel(unit) {
    setPrintUnit(unit)

    window.requestAnimationFrame(() => {
      document.body.classList.add('printing-label')

      const cleanup = () => {
        document.body.classList.remove('printing-label')
        window.removeEventListener('afterprint', cleanup)
        setPrintUnit(null)
      }

      window.addEventListener('afterprint', cleanup)
      window.print()
    })
  }

  // Tugas dikelompokkan per barang fisik agar terlihat bahwa satu sepatu
  // bisa ditangani lebih dari satu orang.
  const groups = useMemo(() => {
    const byUnit = new Map(units.map((u) => [u.id, u]))
    const map = new Map()

    for (const task of tasks) {
      if (!map.has(task.unit_id)) {
        const unit = byUnit.get(task.unit_id) || {}

        map.set(task.unit_id, {
          id: task.unit_id,
          code: task.unit_code || unit.code,
          label: task.unit_label,
          rack: task.rack_location,
          unit,
          tasks: [],
        })
      }

      map.get(task.unit_id).tasks.push(task)
    }

    return [...map.values()]
  }, [tasks, units])

  if (!tasks.length) {
    return (
      <section className="card">
        <div className="card-head">
          <h3>Barang & tugas pengerjaan</h3>
        </div>

        <div className="card-body">
          <p className="muted small">
            Belum ada barang. Barang dan tugasnya terbentuk otomatis setelah item
            layanan diisi.
          </p>
        </div>
      </section>
    )
  }

  const busy = busyId !== null
  const finished = ['DELIVERED', 'PICKED_UP', 'CANCELLED'].includes(order.status)

  return (
    <section className="card">
      <div className="card-head">
        <div>
          <h3>Barang & tugas pengerjaan</h3>

          {progress && (
            <div className="small muted">
              {progress.done} dari {progress.total - progress.cancelled} tugas lolos QC
              {progress.working > 0 && ` · ${progress.working} dikerjakan`}
              {progress.waiting_qc > 0 && ` · ${progress.waiting_qc} menunggu QC`}
            </div>
          )}
        </div>

        {progress && (
          <span className={`badge ${progress.all_done ? 'b-ok' : 'b-brand'}`}>
            {progress.percent}%
          </span>
        )}
      </div>

      <div className="card-body">
        {error && (
          <div className="alert-box warn" role="alert">
            {error}
          </div>
        )}

        {progress?.suggested_status && (
          <div className="alert-box info" role="status">
            Semua tugas sudah lolos QC. Order siap dinaikkan ke status{' '}
            <strong>
              {NEXT_STATUS_LABEL[progress.suggested_status] || progress.suggested_status}
            </strong>{' '}
            melalui tombol status order di atas.
          </div>
        )}

        {groups.map((group) => (
          <div
            key={group.id}
            className={`task-unit${highlighted && highlighted === group.code ? ' task-unit-active' : ''}`}
          >
            <div className="task-unit-head">
              <div>
                <span className="mono task-unit-code">{group.code}</span>{' '}
                <strong>{group.label}</strong>

              </div>

              <div className="task-unit-tools">
                <label className="rack-field">
                  <span className="small muted">Rak</span>

                  <input
                    type="text"
                    className="rack-input"
                    maxLength={30}
                    placeholder="mis. R-02-15"
                    aria-label={`Nomor rak ${group.code || group.label}`}
                    defaultValue={group.rack || ''}
                    onBlur={(event) => saveRack(group, event.target.value)}
                    onKeyDown={(event) => {
                      if (event.key === 'Enter') {
                        event.preventDefault()
                        event.target.blur()
                      }
                    }}
                  />
                </label>

                <button
                  type="button"
                  className="btn btn-ghost btn-sm"
                  onClick={() => printLabel(group)}
                >
                  Cetak label
                </button>
              </div>
            </div>

            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Layanan</th>
                    <th>Penanggung jawab</th>
                    <th>Status</th>
                    <th>Aksi</th>
                  </tr>
                </thead>

                <tbody>
                  {group.tasks.map((task) => {
                    const [label, tone] = STATUS_INFO[task.status] || [task.status, '']
                    const mine = task.assigned_to === user?.id
                    const canWork = !finished && (isAdmin || mine || !task.assigned_to)

                    return (
                      <tr key={task.id}>
                        <td>
                          {task.service_name}

                          {task.qc_result && (
                            <div className="small muted">
                              QC {task.qc_result === 'PASS' ? 'lolos' : 'minta diulang'} ·{' '}
                              {task.qc_by} · {formatDateTime(task.qc_at)}
                              {task.qc_note && <> — “{task.qc_note}”</>}
                            </div>
                          )}
                        </td>

                        <td>
                          {isAdmin ? (
                            <select
                              value={task.assigned_to ?? ''}
                              disabled={busy || finished}
                              onChange={(event) => assign(task, event.target.value)}
                            >
                              <option value="">— belum ditugaskan —</option>

                              {staff.map((person) => (
                                <option key={person.id} value={person.id}>
                                  {person.name}
                                </option>
                              ))}
                            </select>
                          ) : (
                            <>
                              {task.staff_name || <span className="muted">Belum ditugaskan</span>}
                              {mine && <div className="small muted">Tugas Anda</div>}
                            </>
                          )}
                        </td>

                        <td>
                          <span className={`badge ${tone}`}>{label}</span>
                        </td>

                        <td>
                          <div className="actions">
                            {!isAdmin && !task.assigned_to && !finished && (
                              <button
                                type="button"
                                className="btn btn-ghost btn-sm"
                                disabled={busy}
                                onClick={() => assign(task, user.id)}
                              >
                                Ambil
                              </button>
                            )}

                            {canWork && task.status === 'PENDING' && (
                              <button
                                type="button"
                                className="btn btn-primary btn-sm"
                                disabled={busy}
                                onClick={() => changeStatus(task, 'IN_PROGRESS')}
                              >
                                {busyId === task.id ? '...' : 'Mulai'}
                              </button>
                            )}

                            {canWork && task.status === 'IN_PROGRESS' && (
                              <button
                                type="button"
                                className="btn btn-primary btn-sm"
                                disabled={busy}
                                onClick={() => changeStatus(task, 'WAITING_QC')}
                              >
                                {busyId === task.id ? '...' : 'Selesai, kirim ke QC'}
                              </button>
                            )}

                            {canQc && task.status === 'WAITING_QC' && !finished && (
                              <button
                                type="button"
                                className="btn btn-primary btn-sm"
                                disabled={busy}
                                onClick={() => setQcFor(qcFor === task.id ? null : task.id)}
                              >
                                Periksa QC
                              </button>
                            )}

                            {task.qc_count > 0 && (
                              <button
                                type="button"
                                className="btn btn-ghost btn-sm"
                                onClick={() => toggleHistory(task)}
                              >
                                Riwayat QC ({task.qc_count})
                              </button>
                            )}
                          </div>

                          {qcFor === task.id && (
                            <QcForm
                              task={task}
                              busy={busyId === task.id}
                              onSubmit={(result, note) => submitQc(task, result, note)}
                              onCancel={() => setQcFor(null)}
                            />
                          )}

                          {historyFor === task.id && (
                            <ul className="qc-history small">
                              {history.length === 0 ? (
                                <li className="muted">Memuat riwayat...</li>
                              ) : (
                                history.map((review) => (
                                  <li key={review.id}>
                                    <span
                                      className={`badge ${review.result === 'PASS' ? 'b-ok' : 'b-danger'}`}
                                    >
                                      {review.result_label}
                                    </span>{' '}
                                    {review.checked_by_name} ·{' '}
                                    {formatDateTime(review.created_at)}
                                    {review.note && <div className="muted">{review.note}</div>}
                                  </li>
                                ))
                              )}
                            </ul>
                          )}
                        </td>
                      </tr>
                    )
                  })}
                </tbody>
              </table>
            </div>
          </div>
        ))}
      </div>

      {printUnit &&
        createPortal(
          <div id="label-print-area">
            <div className="shoe-label">
              <div className="shoe-label-shop">
                {getBusinessName(info)}
              </div>

              <div className="shoe-label-code mono">{printUnit.code}</div>

              <div className="shoe-label-name">{printUnit.label}</div>

              <div className="shoe-label-meta">
                {order.customer_name}
                <br />
                Order {order.code}
              </div>

              {printUnit.unit?.label_qr_svg && (
                <div
                  className="shoe-label-qr"
                  dangerouslySetInnerHTML={{ __html: printUnit.unit.label_qr_svg }}
                />
              )}
            </div>
          </div>,
          document.body
        )}
    </section>
  )
}
