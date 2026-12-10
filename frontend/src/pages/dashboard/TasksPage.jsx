import { useCallback, useEffect, useMemo, useState } from 'react'
import { Link, useOutletContext } from 'react-router-dom'
import { api } from '../../services/api'
import '../../styles/workload.css'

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

const URGENCY_INFO = {
  OVERDUE: ['Terlambat', 'b-danger'],
  DUE_TODAY: ['Jatuh tempo hari ini', 'b-warn'],
  DUE_SOON: ['Segera jatuh tempo', 'b-info'],
  ON_TRACK: ['Sesuai jadwal', 'b-ok'],
  UNSCHEDULED: ['Belum ada target', ''],
}

function UrgencyBadge({ task }) {
  const [fallback, tone] = URGENCY_INFO[task.urgency] || ['Prioritas', '']

  return (
    <span className={`badge ${tone}`}>
      {task.urgency_label || fallback}
    </span>
  )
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
  const [workload, setWorkload] = useState(null)
  const [lastUpdated, setLastUpdated] = useState(null)
  const [loading, setLoading] = useState(true)
  const [busyId, setBusyId] = useState(null)
  const [qcFor, setQcFor] = useState(null)
  const [error, setError] = useState('')
  const [notice, setNotice] = useState('')

  const canQc = user?.role === 'admin' || user?.role === 'backoffice'
  const canManage = user?.role === 'admin' || user?.role === 'backoffice'

  const load = useCallback(async ({ silent = false } = {}) => {
    if (!silent) {
      setLoading(true)
      setError('')
    }

    try {
      const requests = [
        api('/api/my/tasks'),
        api('/api/tasks/queue'),
        api('/api/tasks/qc-queue'),
      ]

      if (canManage) {
        requests.push(api('/api/tasks/overview'))
      }

      const [mineResult, queueResult, qcResult, workloadResult] =
        await Promise.all(requests)

      setMine(mineResult)
      setQueue(queueResult)
      setQcQueue(qcResult)
      setWorkload(canManage ? workloadResult : null)
      setLastUpdated(new Date())
      setError('')
    } catch (err) {
      setError(err.message || 'Gagal memperbarui daftar tugas.')
    } finally {
      if (!silent) setLoading(false)
    }
  }, [canManage])

  // Memperbarui data setiap 15 detik tanpa spinner halaman.
  useEffect(() => {
    load()

    const timer = window.setInterval(() => {
      load({ silent: true })
    }, 15000)

    return () => window.clearInterval(timer)
  }, [load])
  async function act(task, request, message) {
    setBusyId(task.id)
    setError('')
    setNotice('')

    try {
      await request()
      setNotice(message)
      setQcFor(null)
      await load({ silent: true })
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
  const overview = workload?.summary || {}
  const staffList = workload?.staff || []
  const priorityQueue = workload?.queue || []

  const staffLoadMax = Math.max(
    1,
    ...staffList.map((staff) => Number(staff.active_tasks) || 0)
  )

  const lastUpdatedLabel = lastUpdated
    ? lastUpdated.toLocaleTimeString('id-ID', {
        timeZone: 'Asia/Makassar',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
      })
    : 'Belum diperbarui'

  const workloadMetrics = [
    {
      label: 'Tugas aktif',
      value: overview.active_tasks || 0,
      note: 'Menunggu, dikerjakan, dan QC',
      tone: 'brand',
    },
    {
      label: 'Belum bertuan',
      value: overview.unassigned_tasks || 0,
      note: 'Belum memiliki penanggung jawab',
      tone: 'warn',
    },
    {
      label: 'Sedang dikerjakan',
      value: overview.in_progress_tasks || 0,
      note: 'Dalam proses pengerjaan',
      tone: 'info',
    },
    {
      label: 'Menunggu QC',
      value: overview.waiting_qc_tasks || 0,
      note: 'Menunggu pemeriksaan',
      tone: 'info',
    },
    {
      label: 'Terlambat',
      value: overview.overdue_tasks || 0,
      note: 'Melewati tanggal target',
      tone: 'danger',
    },
    {
      label: 'Jatuh tempo hari ini',
      value: overview.due_today_tasks || 0,
      note: 'Perlu dipantau hari ini',
      tone: 'warn',
    },
  ]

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

      {canManage && workload && (
        <section className="workload-panel card">
          <div className="workload-panel-head">
            <div>
              <h3>Monitoring operasional</h3>
              <p className="small muted">
                Ringkasan antrean dan distribusi tugas staf produksi. Data diperbarui otomatis setiap 15 detik · Terakhir {lastUpdatedLabel}.
              </p>
            </div>

            <span className="badge b-brand">Admin / Back Office</span>
          </div>

          <div className="workload-metrics">
            {workloadMetrics.map((metric) => (
              <article
                className={`workload-metric workload-${metric.tone}`}
                key={metric.label}
              >
                <span className="workload-metric-label">{metric.label}</span>
                <strong>{Number(metric.value).toLocaleString('id-ID')}</strong>
                <span className="workload-metric-note">{metric.note}</span>
              </article>
            ))}
          </div>

          <div className="workload-details">
            <section className="workload-subpanel">
              <div className="workload-subpanel-head">
                <div>
                  <h4>Distribusi beban kerja staf</h4>
                  <p className="small muted">
                    Jumlah tugas aktif yang menjadi tanggung jawab setiap staf.
                  </p>
                </div>

                <span className="badge plain">
                  {staffList.length} staf aktif
                </span>
              </div>

              {staffList.length === 0 ? (
                <div className="empty">
                  <p>Belum ada staf produksi aktif.</p>
                </div>
              ) : (
                <div className="table-wrap">
                  <table className="workload-table">
                    <thead>
                      <tr>
                        <th>Staf</th>
                        <th>Tugas aktif</th>
                        <th>Menunggu</th>
                        <th>Dikerjakan</th>
                        <th>QC</th>
                        <th>Terlambat</th>
                      </tr>
                    </thead>

                    <tbody>
                      {staffList.map((staff) => {
                        const activeTasks = Number(staff.active_tasks) || 0
                        const loadWidth = Math.round(
                          (activeTasks / staffLoadMax) * 100
                        )

                        return (
                          <tr key={staff.id}>
                            <td>
                              <strong>{staff.name}</strong>
                              <div className="small muted">
                                {staff.role === 'backoffice'
                                  ? 'Back Office'
                                  : 'Front Office'}
                              </div>
                            </td>

                            <td>
                              <strong>{activeTasks}</strong>
                              <div className="workload-load">
                                <span style={{ width: `${loadWidth}%` }} />
                              </div>
                            </td>

                            <td>{staff.pending_tasks || 0}</td>
                            <td>{staff.in_progress_tasks || 0}</td>
                            <td>{staff.waiting_qc_tasks || 0}</td>

                            <td>
                              {Number(staff.overdue_tasks) > 0 ? (
                                <span className="badge b-danger">
                                  {staff.overdue_tasks}
                                </span>
                              ) : (
                                <span className="muted">0</span>
                              )}
                            </td>
                          </tr>
                        )
                      })}
                    </tbody>
                  </table>
                </div>
              )}

              <p className="workload-footnote">
                Satu barang dapat memiliki beberapa tugas layanan. Angka
                dihitung per tugas aktif, bukan per pesanan atau pasang sepatu.
              </p>
            </section>

            <aside className="workload-side">
              <div className="workload-subpanel-head">
                <div>
                  <h4>Prioritas antrean kerja</h4>
                  <p className="small muted">
                    Tugas tanpa penanggung jawab.
                  </p>
                </div>

                <span className="badge">
                  {overview.unassigned_tasks || 0} tugas
                </span>
              </div>

              {priorityQueue.length === 0 ? (
                <div className="empty workload-empty">
                  <p>Belum ada tugas tanpa penanggung jawab.</p>
                </div>
              ) : (
                <ul className="workload-priority-list">
                  {priorityQueue.slice(0, 6).map((task) => (
                    <li key={task.id}>
                      <div className="workload-priority-top">
                        <div>
                          <strong className="mono">{task.unit_code}</strong>
                          <div className="small muted">{task.unit_label}</div>
                        </div>

                        <UrgencyBadge task={task} />
                      </div>

                      <div className="workload-priority-bottom">
                        <span>{task.service_name}</span>
                        <span>{formatDate(task.due_date)}</span>
                      </div>

                      <Link
                        to={`/app/order/${task.order_id}`}
                        className="small mono"
                      >
                        {task.order_code}
                      </Link>
                    </li>
                  ))}
                </ul>
              )}

              <div className="workload-qc-summary">
                <span className="small muted">Pekerjaan menunggu QC</span>
                <strong>
                  {Number(overview.waiting_qc_tasks || 0).toLocaleString('id-ID')}
                </strong>
                <span className="small muted">
                  Perlu diperiksa sebelum dinyatakan selesai.
                </span>
              </div>
            </aside>
          </div>
        </section>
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
