import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useOutletContext } from 'react-router-dom'
import { api } from '../../services/api'

// Halaman kerja harian staf produksi dan QC.
//
// Alur satu tugas: Menunggu -> Sedang dikerjakan -> Menunggu QC -> Lolos QC.
// Pekerja menandai pekerjaannya selesai, lalu petugas QC memeriksa tiap
// layanan dan mengisi form catatan pemeriksaan.

const STATUS_INFO = {
  PENDING: ['Menunggu', 'b-warn'],
  IN_PROGRESS: ['Sedang dikerjakan', 'b-brand'],
  WAITING_QC: ['Menunggu QC', 'b-info'],
  COMPLETED: ['Lolos QC', 'b-ok'],
  CANCELLED: ['Dibatalkan', ''],
}

function formatDate(value) {
  if (!value) return 'Tanpa target'

  const date = new Date(String(value).replace(' ', 'T'))

  if (Number.isNaN(date.getTime())) return String(value)

  return date.toLocaleDateString('id-ID', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  })
}

// Menandai tugas yang target penyelesaiannya hari ini atau sudah terlewat,
// supaya staf tahu mana yang perlu didahulukan.
function dueTone(dueDate) {
  if (!dueDate) return ''

  const today = new Date().toISOString().slice(0, 10)

  if (dueDate < today) return 'b-danger'
  if (dueDate === today) return 'b-warn'

  return ''
}

function StatusBadge({ status }) {
  const [label, tone] = STATUS_INFO[status] || [status, '']

  return <span className={`badge ${tone}`}>{label}</span>
}

function TaskIdentity({ task }) {
  return (
    <>
      <span className="mono task-unit-code">{task.unit_code}</span>{' '}
      <strong>{task.unit_label}</strong>

      <div className="small muted">{task.customer_name}</div>
    </>
  )
}

// Form pemeriksaan QC, ditampilkan di halaman dan bukan sebagai jendela popup,
// agar pemeriksa dapat membaca ulang catatannya sebelum menyimpan.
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
      <div className="qc-form-row">
        <label>
          <input
            type="radio"
            name={`qc-${task.id}`}
            checked={result === 'PASS'}
            onChange={() => setResult('PASS')}
          />{' '}
          Lolos
        </label>

        <label>
          <input
            type="radio"
            name={`qc-${task.id}`}
            checked={result === 'FAIL'}
            onChange={() => setResult('FAIL')}
          />{' '}
          Harus diulang
        </label>
      </div>

      <label className="field">
        <span>Catatan pemeriksa {needNote ? '(wajib)' : '(opsional)'}</span>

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

export default function TasksPage() {
  const { user } = useOutletContext()

  const [mine, setMine] = useState([])
  const [queue, setQueue] = useState([])
  const [qcQueue, setQcQueue] = useState([])
  const [loading, setLoading] = useState(true)
  const [busyId, setBusyId] = useState(null)
  const [qcFor, setQcFor] = useState(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const canQc = user?.role === 'admin' || user?.role === 'backoffice'

  const load = useCallback(async () => {
    setLoading(true)
    setError('')

    try {
      const [mineResult, queueResult, qcResult] = await Promise.all([
        api('/api/my/tasks'),
        api('/api/tasks/queue'),
        api('/api/tasks/qc-queue'),
      ])

      setMine(mineResult)
      setQueue(queueResult)
      setQcQueue(qcResult)
    } catch (err) {
      setError(err.message || 'Gagal memuat daftar tugas.')
    } finally {
      setLoading(false)
    }
  }, [])

  useEffect(() => {
    load()
  }, [load])

  async function act(task, request, message) {
    setBusyId(task.id)
    setError('')
    setNotice('')

    try {
      await request()
      setNotice(message)
      setQcFor(null)
      await load()
    } catch (err) {
      setError(err.message || 'Gagal memperbarui tugas.')
    } finally {
      setBusyId(null)
    }
  }

  const claim = (task) =>
    act(
      task,
      () => api(`/api/tasks/${task.id}/assign`, { method: 'POST', body: { user_id: user.id } }),
      `Tugas ${task.service_name} (${task.unit_code}) kini menjadi tanggung jawab Anda.`
    )

  const release = (task) =>
    act(
      task,
      () => api(`/api/tasks/${task.id}/assign`, { method: 'POST', body: { user_id: null } }),
      `Tugas ${task.service_name} dikembalikan ke antrian.`
    )

  const changeStatus = (task, status) =>
    act(
      task,
      () => api(`/api/tasks/${task.id}/status`, { method: 'POST', body: { status } }),
      status === 'WAITING_QC'
        ? `Tugas ${task.service_name} (${task.unit_code}) dikirim ke QC.`
        : `Tugas ${task.service_name} (${task.unit_code}) dimulai.`
    )

  const submitQc = (task, result, note) =>
    act(
      task,
      () => api(`/api/tasks/${task.id}/review`, { method: 'POST', body: { result, note } }),
      result === 'PASS'
        ? `Tugas ${task.service_name} (${task.unit_code}) dinyatakan lolos QC.`
        : `Tugas ${task.service_name} (${task.unit_code}) dikembalikan untuk dikerjakan ulang.`
    )

  const working = useMemo(() => mine.filter((t) => t.status === 'IN_PROGRESS'), [mine])
  const pending = useMemo(() => mine.filter((t) => t.status === 'PENDING'), [mine])

  const busy = busyId !== null

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Tugas pengerjaan</h1>
          <p className="muted small">
            Halo {user?.name}. Satu barang bisa memiliki beberapa tugas layanan
            yang dikerjakan orang berbeda. Tandai pekerjaan Anda selesai agar
            masuk ke pemeriksaan QC.
          </p>
        </div>

        <button type="button" className="btn btn-ghost" onClick={load} disabled={loading || busy}>
          {loading ? 'Memuat...' : 'Muat ulang'}
        </button>
      </div>

      {error && (
        <div className="alert-box warn" role="alert">
          <div style={{ whiteSpace: 'pre-line' }}>{error}</div>
        </div>
      )}

      {notice && (
        <div className="alert-box info" role="status">
          {notice}
        </div>
      )}

      <div className="grid production-summary">
        <section className="card card-pad">
          <div className="small muted">Sedang Anda kerjakan</div>
          <div className="production-count">{working.length}</div>
          <span className="badge b-brand">Sedang dikerjakan</span>
        </section>

        <section className="card card-pad">
          <div className="small muted">Menunggu dikerjakan</div>
          <div className="production-count">{pending.length}</div>
          <span className="badge b-warn">Menunggu</span>
        </section>

        <section className="card card-pad">
          <div className="small muted">Menunggu diperiksa QC</div>
          <div className="production-count">{qcQueue.length}</div>
          <span className="badge b-info">Antrian QC</span>
        </section>

        <section className="card card-pad">
          <div className="small muted">Belum ada penanggung jawab</div>
          <div className="production-count">{queue.length}</div>
          <span className="badge">Antrian kerja</span>
        </section>
      </div>

      <section className="card">
        <div className="card-head">
          <div>
            <h3>Tugas saya</h3>
            <div className="small muted">{mine.length} tugas ditugaskan kepada Anda</div>
          </div>
        </div>

        <div className="card-body">
          {loading ? (
            <div className="empty">
              <span className="spinner" />
              <p>Memuat tugas...</p>
            </div>
          ) : mine.length === 0 ? (
            <div className="empty">
              <h3>Belum ada tugas untuk Anda</h3>
              <p className="muted small">
                Ambil pekerjaan dari daftar antrian di bawah untuk mulai bekerja.
              </p>
            </div>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Barang</th>
                    <th>Layanan</th>
                    <th>Order</th>
                    <th>Target selesai</th>
                    <th>Status</th>
                    <th>Aksi</th>
                  </tr>
                </thead>

                <tbody>
                  {mine.map((task) => (
                    <tr key={task.id}>
                      <td>
                        <TaskIdentity task={task} />
                      </td>

                      <td>
                        {task.service_name}

                        {task.qc_result === 'FAIL' && (
                          <div className="small muted">
                            Diminta diulang oleh {task.qc_by}
                            {task.qc_note && <> — “{task.qc_note}”</>}
                          </div>
                        )}
                      </td>

                      <td>
                        <Link to={`/app/order/${task.order_id}`} className="mono">
                          {task.order_code}
                        </Link>
                      </td>

                      <td className="small">
                        <span className={`badge ${dueTone(task.due_date)}`}>
                          {formatDate(task.due_date)}
                        </span>
                      </td>

                      <td>
                        <StatusBadge status={task.status} />
                      </td>

                      <td>
                        <div className="actions">
                          {task.status === 'PENDING' && (
                            <>
                              <button
                                type="button"
                                className="btn btn-primary btn-sm"
                                disabled={busy}
                                onClick={() => changeStatus(task, 'IN_PROGRESS')}
                              >
                                {busyId === task.id ? 'Memproses...' : 'Mulai kerjakan'}
                              </button>

                              <button
                                type="button"
                                className="btn btn-ghost btn-sm"
                                disabled={busy}
                                onClick={() => release(task)}
                              >
                                Lepas
                              </button>
                            </>
                          )}

                          {task.status === 'IN_PROGRESS' && (
                            <button
                              type="button"
                              className="btn btn-primary btn-sm"
                              disabled={busy}
                              onClick={() => changeStatus(task, 'WAITING_QC')}
                            >
                              {busyId === task.id ? 'Memproses...' : 'Selesai, kirim ke QC'}
                            </button>
                          )}

                          {task.status === 'WAITING_QC' && (
                            <span className="small muted">Menunggu diperiksa QC</span>
                          )}

                          {task.status === 'COMPLETED' && (
                            <span className="small muted">
                              Lolos QC{task.qc_by ? ` · ${task.qc_by}` : ''}
                            </span>
                          )}
                        </div>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>

      <section className="card">
        <div className="card-head">
          <div>
            <h3>Antrian QC</h3>
            <div className="small muted">
              Pekerjaan yang sudah ditandai selesai dan menunggu diperiksa
            </div>
          </div>
        </div>

        <div className="card-body">
          {qcQueue.length === 0 ? (
            <div className="empty">
              <h3>Tidak ada yang menunggu QC</h3>
              <p className="muted small">
                Pekerjaan akan muncul di sini setelah pengerjanya menandai selesai.
              </p>
            </div>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Barang</th>
                    <th>Layanan</th>
                    <th>Dikerjakan oleh</th>
                    <th>Order</th>
                    <th>Aksi</th>
                  </tr>
                </thead>

                <tbody>
                  {qcQueue.map((task) => (
                    <tr key={task.id}>
                      <td>
                        <TaskIdentity task={task} />
                      </td>

                      <td>{task.service_name}</td>

                      <td>{task.staff_name || <span className="muted">—</span>}</td>

                      <td>
                        <Link to={`/app/order/${task.order_id}`} className="mono">
                          {task.order_code}
                        </Link>
                      </td>

                      <td>
                        {canQc ? (
                          <>
                            <button
                              type="button"
                              className="btn btn-primary btn-sm"
                              disabled={busy}
                              onClick={() => setQcFor(qcFor === task.id ? null : task.id)}
                            >
                              Periksa QC
                            </button>

                            {qcFor === task.id && (
                              <QcForm
                                task={task}
                                busy={busyId === task.id}
                                onSubmit={(result, note) => submitQc(task, result, note)}
                                onCancel={() => setQcFor(null)}
                              />
                            )}
                          </>
                        ) : (
                          <span className="small muted">QC oleh back office</span>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>

      <section className="card">
        <div className="card-head">
          <div>
            <h3>Antrian kerja</h3>
            <div className="small muted">
              Belum ada penanggung jawab, target penyelesaian terdekat lebih dulu
            </div>
          </div>
        </div>

        <div className="card-body">
          {queue.length === 0 ? (
            <div className="empty">
              <h3>Antrian kosong</h3>
              <p className="muted small">Semua tugas sudah memiliki penanggung jawab.</p>
            </div>
          ) : (
            <div className="table-wrap">
              <table>
                <thead>
                  <tr>
                    <th>Barang</th>
                    <th>Layanan</th>
                    <th>Order</th>
                    <th>Target selesai</th>
                    <th>Status</th>
                    <th>Aksi</th>
                  </tr>
                </thead>

                <tbody>
                  {queue.map((task) => (
                    <tr key={task.id}>
                      <td>
                        <TaskIdentity task={task} />
                      </td>

                      <td>{task.service_name}</td>

                      <td>
                        <Link to={`/app/order/${task.order_id}`} className="mono">
                          {task.order_code}
                        </Link>
                      </td>

                      <td className="small">
                        <span className={`badge ${dueTone(task.due_date)}`}>
                          {formatDate(task.due_date)}
                        </span>
                      </td>

                      <td>
                        <StatusBadge status={task.status} />
                      </td>

                      <td>
                        <button
                          type="button"
                          className="btn btn-primary btn-sm"
                          disabled={busy}
                          onClick={() => claim(task)}
                        >
                          {busyId === task.id ? 'Memproses...' : 'Ambil tugas'}
                        </button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </section>
    </>
  )
}
