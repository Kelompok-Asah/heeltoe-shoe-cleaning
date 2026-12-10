import { useEffect, useState } from 'react'
import { Link } from 'react-router-dom'
import { api, formatRupiah } from '../services/api'
import { getBusinessName } from '../utils/brand'

const WORKFLOW_STEPS = [
  {
    title: 'Booking online',
    desc: 'Isi data diri, daftar sepatu, dan pilih jadwal penjemputan dari rumah.',
  },
  {
    title: 'Dijemput kurir',
    desc: 'Kurir HeelToe menjemput sepatu ke lokasi Anda dan mencatat kondisi awal.',
  },
  {
    title: 'Dicuci dan QC',
    desc: 'Dibersihkan teknisi sesuai bahan sepatu, lalu lolos pengecekan kualitas.',
  },
  {
    title: 'Diantar kembali',
    desc: 'Sepatu bersih dan wangi diantar pulang atau siap diambil di toko.',
  },
]



function getWhatsappLink(raw) {
  let digits = String(raw || '').replace(/\D/g, '')
  if (digits.startsWith('0')) digits = '62' + digits.slice(1)
  else if (digits.startsWith('8')) digits = '62' + digits
  return digits ? `https://wa.me/${digits}` : '#booking'
}

export default function HomePage() {
  const [info, setInfo] = useState({})
  const [services, setServices] = useState([])
  const [loading, setLoading] = useState(true)
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false)

  const [form, setForm] = useState({
    name: '',
    phone: '',
    address: '',
    schedule: '',
    return_method: 'DELIVERY',
    notes: '',
  })

  const [shoeItems, setShoeItems] = useState([
    {
      id: Date.now(),
      brandType: '',
      colorMaterial: '',
      service_id: '',
    },
  ])

  const [booking, setBooking] = useState(null)
  const [error, setError] = useState('')
  const [submitting, setSubmitting] = useState(false)

  useEffect(() => {
    Promise.all([
      api('/api/public/info'),
      api('/api/public/services'),
    ])
      .then(([businessInfo, serviceList]) => {
        setInfo(businessInfo)
        setServices(serviceList)
      })
      .catch((err) => setError(err.message))
      .finally(() => setLoading(false))
  }, [])

  const brandName = getBusinessName(info)
  function updateForm(event) {
    const { name, value } = event.target
    setForm((previous) => ({
      ...previous,
      [name]: value,
    }))
  }

  function addShoeItem() {
    if (shoeItems.length >= 20) return
    setShoeItems((prev) => [
      ...prev,
      {
        id: Date.now() + Math.random(),
        brandType: '',
        colorMaterial: '',
        service_id: '',
      },
    ])
  }

  function removeShoeItem(id) {
    if (shoeItems.length <= 1) return
    setShoeItems((prev) => prev.filter((item) => item.id !== id))
  }

  function updateShoeItem(id, field, value) {
    setShoeItems((prev) =>
      prev.map((item) => (item.id === id ? { ...item, [field]: value } : item))
    )
  }

  function selectServiceForBooking(serviceId) {
    setShoeItems((prev) =>
      prev.map((item, idx) =>
        idx === 0 ? { ...item, service_id: String(serviceId) } : item
      )
    )
    const bookingEl = document.getElementById('booking')
    if (bookingEl) {
      bookingEl.scrollIntoView({ behavior: 'smooth' })
    }
  }

  async function submitBooking(event) {
    event.preventDefault()
    setError('')
    setSubmitting(true)

    try {
      const itemsSummary = shoeItems
        .map((item, idx) => {
          const matchedService = services.find(
            (s) => String(s.id) === String(item.service_id)
          )
          const serviceLabel = matchedService
            ? `${matchedService.name} (${formatRupiah(matchedService.price)})`
            : 'Belum tahu, minta saran'
          const detail = [item.brandType || 'Sepatu', item.colorMaterial]
            .filter(Boolean)
            .join(' - ')
          return `${idx + 1}. ${detail} [${serviceLabel}]`
        })
        .join(' | ')

      const combinedNotes = [
        form.notes.trim(),
        `Item (${shoeItems.length} psg): ${itemsSummary}`,
      ]
        .filter(Boolean)
        .join(' — ')

      const firstServiceId = shoeItems[0]?.service_id || ''

      const result = await api('/api/public/booking', {
        method: 'POST',
        body: {
          ...form,
          service_id: firstServiceId,
          pairs: shoeItems.length,
          items: shoeItems,
          notes: combinedNotes.slice(0, 300),
        },
      })

      setBooking(result)
    } catch (err) {
      setError(err.message)
    } finally {
      setSubmitting(false)
    }
  }

  return (
    <>
      <header id="site-nav" className="nav">
        <div className="wrap nav-in">
          <Link to="/" className="logo">
            <img src="/favicon.svg" alt="HeelToe" />
            <span>{brandName}</span>
          </Link>

          <button
            type="button"
            className="menu-btn"
            aria-label={mobileMenuOpen ? 'Tutup navigasi' : 'Buka navigasi'}
            aria-expanded={mobileMenuOpen}
            aria-controls="site-public-navigation"
            onClick={() => setMobileMenuOpen((open) => !open)}
          >
            <span aria-hidden="true">{mobileMenuOpen ? '×' : '☰'}</span>
          </button>

          <nav
            id="site-public-navigation"
            className={`nav-links${mobileMenuOpen ? ' open' : ''}`}
            onClick={() => setMobileMenuOpen(false)}
          >
            <a href="#layanan">Layanan</a>
            <a href="#cara-kerja">Cara kerja</a>
            <Link to="/profil">Profil</Link>
            <Link to="/lacak">Lacak order</Link>
            <Link to="/login">Staf</Link>
            <a href="#booking" className="btn btn-primary btn-sm">
              Jemput sekarang
            </a>
          </nav>
        </div>
      </header>

      <main>
        <section className="hero">
          <div className="wrap hero-grid">
            <div>
              <span className="eyebrow">
                {info.tagline || 'Cuci sepatu profesional — Jemput, cuci, antar.'}
              </span>

              <h1>
                Sepatu kotor?
                <br />
                Kami bikin <span className="hl">kinclong</span> lagi.
              </h1>

              <p className="lead">
                Sepatu kesayangan Anda dirawat oleh teknisi profesional,
                diperiksa sebelum dikembalikan, dan dapat dilacak secara online.
              </p>

              <div className="hero-cta">
                <a href="#booking" className="btn btn-primary btn-lg">
                  Jemput sepatu saya
                </a>

                <a href="#layanan" className="btn btn-ghost btn-lg">
                  Lihat harga
                </a>
              </div>

              <div className="chips">
                <span className="chip">Jemput dan antar</span>
                <span className="chip">QRIS dan tunai</span>
                <span className="chip">Garansi cuci ulang</span>
              </div>
            </div>

            <div className="hero-art">
              <div
                className="card"
                style={{
                  padding: '28px 26px',
                  textAlign: 'left',
                  borderRadius: 20,
                  boxShadow: '0 20px 40px -15px rgba(15, 23, 42, 0.12)',
                }}
              >
                <div
                  style={{
                    display: 'flex',
                    justifyContent: 'space-between',
                    alignItems: 'center',
                    marginBottom: 16,
                  }}
                >
                  <div>
                    <span
                      style={{
                        fontSize: 11,
                        fontWeight: 700,
                        letterSpacing: '0.08em',
                        textTransform: 'uppercase',
                        color: '#0f766e',
                        background: '#ccfbf1',
                        padding: '4px 10px',
                        borderRadius: 999,
                      }}
                    >
                      Standar HeelToe
                    </span>
                    <h2 style={{ margin: '8px 0 2px', fontSize: 22 }}>{brandName}</h2>
                    <p className="muted" style={{ margin: 0, fontSize: 13 }}>
                      Jemput. Cuci. Antar.
                    </p>
                  </div>

                  <div
                    style={{
                      width: 48,
                      height: 48,
                      borderRadius: 14,
                      background: '#0f766e',
                      color: '#fff',
                      display: 'grid',
                      placeItems: 'center',
                      flexShrink: 0,
                    }}
                  >
                    <svg
                      width="24"
                      height="24"
                      viewBox="0 0 24 24"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="2"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                    >
                      <path d="M12 2L15.09 8.26L22 9.27L17 14.14L18.18 21.02L12 17.77L5.82 21.02L7 14.14L2 9.27L8.91 8.26L12 2Z" />
                    </svg>
                  </div>
                </div>

                <div
                  style={{
                    display: 'grid',
                    gap: 10,
                    background: '#f8fafc',
                    padding: 14,
                    borderRadius: 14,
                    border: '1px solid #e2e8f0',
                    marginBottom: 14,
                  }}
                >
                  {[
                    {
                      label: 'Aman untuk semua material',
                      sub: 'Canvas, suede, nubuck, hingga kulit premium',
                    },
                    {
                      label: 'Pantau progres real-time',
                      sub: 'Cek status cuci & QC lewat kode order',
                    },
                    {
                      label: 'Garansi cuci ulang 24 jam',
                      sub: 'Kurang bersih? Kami tangani ulang tanpa biaya',
                    },
                  ].map((item) => (
                    <div
                      key={item.label}
                      style={{ display: 'flex', gap: 10, alignItems: 'flex-start' }}
                    >
                      <span
                        style={{
                          width: 20,
                          height: 20,
                          borderRadius: '50%',
                          background: '#0f766e',
                          color: '#fff',
                          fontSize: 12,
                          fontWeight: 700,
                          display: 'grid',
                          placeItems: 'center',
                          marginTop: 2,
                          flexShrink: 0,
                        }}
                      >
                        ✓
                      </span>
                      <div>
                        <div style={{ fontSize: 13.5, fontWeight: 700, color: '#0f172a' }}>
                          {item.label}
                        </div>
                        <div style={{ fontSize: 12, color: '#64748b' }}>
                          {item.sub}
                        </div>
                      </div>
                    </div>
                  ))}
                </div>

                <p className="muted" style={{ margin: 0, fontSize: 12.5 }}>
                  Perawatan sepatu profesional dengan proses yang transparan.
                </p>
              </div>
            </div>
          </div>
        </section>

        <section id="layanan">
          <div className="wrap">
            <span className="eyebrow">Layanan dan harga</span>
            <h2 className="section-title">
              Perawatan untuk setiap bahan sepatu
            </h2>

            <div className="services">
              {loading ? (
                <p>Memuat layanan...</p>
              ) : services.length ? (
                services.map((service) => {
                  const isPopular = service.name
                    .toLowerCase()
                    .includes('deep clean')

                  return (
                    <article
                      className="svc"
                      key={service.id}
                      style={{
                        display: 'flex',
                        flexDirection: 'column',
                        justifyContent: 'space-between',
                        border: isPopular ? '1.5px solid #0f766e' : undefined,
                        position: 'relative',
                      }}
                    >
                      <div>
                        <div
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            gap: 8,
                            marginBottom: 6,
                          }}
                        >
                          <h3 style={{ margin: 0 }}>{service.name}</h3>
                          {isPopular && (
                            <span
                              style={{
                                fontSize: 11,
                                fontWeight: 700,
                                background: '#ccfbf1',
                                color: '#0f766e',
                                padding: '2px 8px',
                                borderRadius: 999,
                                whiteSpace: 'nowrap',
                              }}
                            >
                              Populer
                            </span>
                          )}
                        </div>
                        <p>{service.description}</p>
                      </div>

                      <div style={{ marginTop: 14 }}>
                        <div className="price">
                          {formatRupiah(service.price)}
                        </div>
                        <div
                          style={{
                            display: 'flex',
                            justifyContent: 'space-between',
                            alignItems: 'center',
                            marginTop: 6,
                          }}
                        >
                          <small>Estimasi {service.duration_days} hari</small>
                          <button
                            type="button"
                            onClick={() => selectServiceForBooking(service.id)}
                            style={{
                              background: 'none',
                              border: 'none',
                              color: '#0f766e',
                              fontSize: 12.5,
                              fontWeight: 600,
                              cursor: 'pointer',
                              padding: 0,
                            }}
                          >
                            Pilih →
                          </button>
                        </div>
                      </div>
                    </article>
                  )
                })
              ) : (
                <p>Belum ada layanan tersedia.</p>
              )}
            </div>
          </div>
        </section>

        <section className="dark" id="cara-kerja">
          <div className="wrap">
            <span className="eyebrow">Cara kerja</span>
            <h2 className="section-title">
              Tinggal booking, kami yang jemput
            </h2>

            <div className="steps">
              {WORKFLOW_STEPS.map((step, index) => (
                <div className="step" key={step.title}>
                  <h3>
                    {index + 1}. {step.title}
                  </h3>
                  <p
                    style={{
                      margin: '8px 0 0',
                      fontSize: 13.5,
                      lineHeight: 1.5,
                      color: 'rgba(255, 255, 255, 0.72)',
                    }}
                  >
                    {step.desc}
                  </p>
                </div>
              ))}
            </div>
          </div>
        </section>

        <section id="booking">
          <div className="wrap booking">
            <div>
              <span className="eyebrow">Booking jemput</span>
              <h2 className="section-title">Mager ke toko? Kami jemput.</h2>
              <p className="lead">
                Isi data penjemputan. Kurir {brandName} akan menghubungi Anda
                melalui WhatsApp sebelum berangkat.
              </p>

<div
                style={{
                  marginTop: 20,
                  padding: 18,
                  borderRadius: 14,
                  background: '#ffffff',
                  border: '1px solid #e2e8f0',
                  display: 'grid',
                  gap: 14,
                }}
              >
                {/* Jam Operasional */}
                {info.open_hours && (
                  <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
                    <div
                      style={{
                        width: 36,
                        height: 36,
                        borderRadius: 10,
                        background: '#f1f5f9',
                        color: '#0f766e',
                        display: 'grid',
                        placeItems: 'center',
                        flexShrink: 0,
                      }}
                    >
                      <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                        <circle cx="12" cy="12" r="10" />
                        <polyline points="12 6 12 12 16 14" />
                      </svg>
                    </div>
                    <div style={{ fontSize: 14 }}>
                      <div className="muted" style={{ fontSize: 12 }}>
                        Jam operasional
                      </div>
                      <strong>{info.open_hours}</strong>
                    </div>
                  </div>
                )}

                {/* Nomor Telepon / WhatsApp */}
                <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
                  <div
                    style={{
                      width: 36,
                      height: 36,
                      borderRadius: 10,
                      background: '#ccfbf1',
                      color: '#0f766e',
                      display: 'grid',
                      placeItems: 'center',
                      flexShrink: 0,
                    }}
                  >
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z" />
                    </svg>
                  </div>
                  <div style={{ fontSize: 14 }}>
                    <div className="muted" style={{ fontSize: 12 }}>
                      Telepon / WhatsApp
                    </div>
                    <a
                      href={getWhatsappLink('6285722437777')}
                      target="_blank"
                      rel="noopener noreferrer"
                      style={{
                        color: '#0f766e',
                        fontWeight: 700,
                        textDecoration: 'none',
                      }}
                    >
                      +62 857-2243-7777 ↗
                    </a>
                  </div>
                </div>

                {/* Instagram */}
                <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
                  <div
                    style={{
                      width: 36,
                      height: 36,
                      borderRadius: 10,
                      background: '#fce7f3',
                      color: '#db2777',
                      display: 'grid',
                      placeItems: 'center',
                      flexShrink: 0,
                    }}
                  >
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <rect x="2" y="2" width="20" height="20" rx="5" ry="5" />
                      <path d="M16 11.37A4 4 0 1 1 12.63 8 4 4 0 0 1 16 11.37z" />
                      <line x1="17.5" y1="6.5" x2="17.51" y2="6.5" />
                    </svg>
                  </div>
                  <div style={{ fontSize: 14 }}>
                    <div className="muted" style={{ fontSize: 12 }}>
                      Instagram
                    </div>
                    <a
                      href="https://instagram.com/heeltoeshoecleaning"
                      target="_blank"
                      rel="noopener noreferrer"
                      style={{
                        color: '#0f172a',
                        fontWeight: 700,
                        textDecoration: 'none',
                      }}
                    >
                      @heeltoeshoecleaning ↗
                    </a>
                  </div>
                </div>

                {/* Lokasi Toko Offline */}
                <div style={{ display: 'flex', gap: 12, alignItems: 'flex-start' }}>
                  <div
                    style={{
                      width: 36,
                      height: 36,
                      borderRadius: 10,
                      background: '#fef3c7',
                      color: '#d97706',
                      display: 'grid',
                      placeItems: 'center',
                      flexShrink: 0,
                    }}
                  >
                    <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round">
                      <path d="M21 10c0 7-9 13-9 13s-9-6-9-13a9 9 0 0 1 18 0z" />
                      <circle cx="12" cy="10" r="3" />
                    </svg>
                  </div>
                  <div style={{ fontSize: 14 }}>
                    <div className="muted" style={{ fontSize: 12 }}>
                      Lokasi toko offline
                    </div>
                    <div style={{ fontWeight: 600, color: '#0f172a', lineHeight: 1.4 }}>
                      Jl. Rinjani, Cilacap
                    </div>
                    <a
                      href="https://www.google.com/maps/search/?api=1&query=Heeltoe+Shoe+Cleaning+Jl.+Rinjani+Cilacap"
                      target="_blank"
                      rel="noopener noreferrer"
                      style={{
                        display: 'inline-block',
                        marginTop: 2,
                        fontSize: 12.5,
                        color: '#0f766e',
                        fontWeight: 600,
                        textDecoration: 'none',
                      }}
                    >
                      Buka di Google Maps ↗
                    </a>
                  </div>
                </div>
              </div>
            </div>

            <div className="card" id="booking-card">
              {booking ? (
                <div className="success-box">
                  <h3>Booking berhasil!</h3>
                  <p>{booking.message}</p>
                  <h2>{booking.code}</h2>
                  <Link
                    className="btn btn-primary"
                    to={`/lacak?kode=${encodeURIComponent(booking.code)}&hp=${encodeURIComponent(form.phone)}`}
                  >
                    Lacak order
                  </Link>
                </div>
              ) : (
                <form onSubmit={submitBooking}>
                  <div className="field">
                    <label>Nama</label>
                    <input
                      name="name"
                      value={form.name}
                      onChange={updateForm}
                      placeholder="Masukkan nama lengkap"
                      required
                      maxLength={80}
                    />
                  </div>

                  <div className="field">
                    <label>Nomor WhatsApp</label>
                    <input
                      name="phone"
                      value={form.phone}
                      onChange={updateForm}
                      required
                      placeholder="0812xxxxxxx"
                    />
                  </div>

                  <div className="field">
                    <label>Alamat penjemputan</label>
                    <textarea
                      name="address"
                      value={form.address}
                      onChange={updateForm}
                      placeholder="Nama jalan, nomor rumah, RT/RW, atau patokan lokasi"
                      required
                      maxLength={300}
                    />
                  </div>

                  {/* Daftar Item Sepatu */}
                  <div className="field">
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        marginBottom: 8,
                      }}
                    >
                      <label style={{ margin: 0 }}>
                        Daftar item sepatu ({shoeItems.length} pasang)
                      </label>
                      <button
                        type="button"
                        onClick={addShoeItem}
                        className="btn btn-ghost btn-sm"
                        style={{ padding: '4px 10px', fontSize: 13 }}
                      >
                        + Tambah sepatu
                      </button>
                    </div>

                    <div style={{ display: 'flex', flexDirection: 'column', gap: 10 }}>
                      {shoeItems.map((item, index) => (
                        <div
                          key={item.id}
                          style={{
                            border: '1px solid #e2e8f0',
                            borderRadius: 12,
                            padding: 12,
                            background: '#faf9f6',
                          }}
                        >
                          <div
                            style={{
                              display: 'flex',
                              justifyContent: 'space-between',
                              alignItems: 'center',
                              marginBottom: 8,
                            }}
                          >
                            <strong style={{ fontSize: 13, color: '#0f766e' }}>
                              Sepatu #{index + 1}
                            </strong>
                            {shoeItems.length > 1 && (
                              <button
                                type="button"
                                onClick={() => removeShoeItem(item.id)}
                                style={{
                                  background: 'none',
                                  border: 'none',
                                  color: '#c0392b',
                                  fontSize: 12,
                                  cursor: 'pointer',
                                  fontWeight: 600,
                                }}
                              >
                                Hapus
                              </button>
                            )}
                          </div>

                          <div
                            style={{
                              display: 'grid',
                              gap: 8,
                              marginBottom: 8,
                            }}
                          >
                            <input
                              type="text"
                              required
                              placeholder="Merek / Jenis (mis. Converse)"
                              value={item.brandType}
                              onChange={(e) =>
                                updateShoeItem(item.id, 'brandType', e.target.value)
                              }
                            />
                            <input
                              type="text"
                              placeholder="Warna & Bahan (mis. Putih / Suede)"
                              value={item.colorMaterial}
                              onChange={(e) =>
                                updateShoeItem(item.id, 'colorMaterial', e.target.value)
                              }
                            />
                          </div>

                          <select
                            aria-label={`Layanan untuk sepatu ${index + 1}`}
                            value={item.service_id}
                            onChange={(e) =>
                              updateShoeItem(item.id, 'service_id', e.target.value)
                            }
                          >
                            <option value="">Belum tahu, minta saran</option>
                            {services.map((service) => (
                              <option key={service.id} value={service.id}>
                                {service.name} - {formatRupiah(service.price)}
                              </option>
                            ))}
                          </select>
                        </div>
                      ))}
                    </div>
                  </div>

                  <div className="field">
                    <label>Jadwal jemput</label>
                    <input
                      type="datetime-local"
                      name="schedule"
                      value={form.schedule}
                      onChange={updateForm}
                    />
                  </div>

                  <div className="field">
                    <label>Metode pengembalian</label>
                    <select
                      name="return_method"
                      value={form.return_method}
                      onChange={updateForm}
                    >
                      <option value="DELIVERY">Antar ke alamat</option>
                      <option value="STORE">Ambil di toko</option>
                    </select>
                  </div>

                  <div className="field">
                    <label>Catatan tambahan</label>
                    <input
                      name="notes"
                      value={form.notes}
                      onChange={updateForm}
                      maxLength={150}
                      placeholder="Mis. Noda tinta di bagian depan"
                    />
                  </div>

                  {error && (
                    <p style={{ color: '#c0392b' }} role="alert">
                      {error}
                    </p>
                  )}

                  <button
                    className="btn btn-primary btn-lg btn-block"
                    disabled={submitting}
                  >
                    {submitting ? 'Mengirim...' : 'Kirim booking'}
                  </button>
                </form>
              )}
            </div>
          </div>
        </section>
      </main>

      <footer id="site-foot">
        <div className="wrap">
          <div className="copy">
            © {new Date().getFullYear()} {brandName}. All rights reserved.
          </div>
        </div>
      </footer>
    </>
  )
}