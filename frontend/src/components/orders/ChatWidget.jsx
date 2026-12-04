import React, { useState, useRef, useEffect } from 'react';

const SERVICES = [
  {
    id: 'fast',
    name: 'Fast Clean',
    price: 'Rp 30.000',
    eta: 'Estimasi 1 hari',
    desc: 'Pembersihan bagian luar (upper & midsole) untuk perawatan rutin.',
  },
  {
    id: 'deep',
    name: 'Deep Clean',
    price: 'Rp 55.000',
    eta: 'Estimasi 3 hari',
    desc: 'Cuci menyeluruh: upper, midsole, outsole, insole & tali.',
  },
  {
    id: 'premium',
    name: 'Premium Treatment',
    price: 'Rp 85.000',
    eta: 'Estimasi 4 hari',
    desc: 'Khusus bahan sensitif: suede, nubuck, kulit, dan sepatu premium.',
  },
  {
    id: 'unyellowing',
    name: 'Unyellowing',
    price: 'Rp 65.000',
    eta: 'Estimasi 4 hari',
    desc: 'Menghilangkan warna kuning oksidasi pada midsole & sol karet.',
  },
];

export default function ChatWidget() {
  const [isOpen, setIsOpen] = useState(false);
  const [input, setInput] = useState('');
  const [messages, setMessages] = useState([
    {
      id: 1,
      sender: 'bot',
      text: 'Halo! Saya Asisten Heeltoe. Ada yang bisa dibantu seputar perawatan atau estimasi biaya cuci sepatu Anda?',
      showServices: false,
    },
  ]);
  const endRef = useRef(null);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [messages, isOpen]);

  const handleSend = (customText) => {
    const text = (customText ?? input).trim();
    if (!text) return;

    const userMsg = { id: Date.now(), sender: 'user', text };
    setMessages((prev) => [...prev, userMsg]);
    if (!customText) setInput('');

    setTimeout(() => {
      const lower = text.toLowerCase();
      let reply =
        'Untuk noda harian pada sneakers kanvas/mesh, kami sarankan Deep Clean (Rp 55.000). Jika bahan suede atau kulit, pilih Premium Treatment (Rp 85.000).';
      let showServices = false;

      if (lower.includes('harga') || lower.includes('layanan') || lower.includes('daftar')) {
        reply = 'Berikut pilihan layanan perawatan sepatu di Heeltoe:';
        showServices = true;
      } else if (lower.includes('suede') || lower.includes('kulit')) {
        reply =
          'Bahan suede dan kulit membutuhkan cairan khusus tanpa perendaman air berlebih. Gunakan layanan Premium Treatment (Rp 85.000, estimasi 4 hari).';
      } else if (lower.includes('jemput') || lower.includes('antar')) {
        reply =
          'Kami menyediakan layanan jemput & antar langsung ke alamat Anda! Klik tombol "Jemput sekarang" di bagian atas halaman untuk membuat jadwal.';
      }

      setMessages((prev) => [
        ...prev,
        { id: Date.now() + 1, sender: 'bot', text: reply, showServices },
      ]);
    }, 350);
  };

  return (
    <div style={{ position: 'fixed', bottom: '24px', right: '24px', zIndex: 9999, fontFamily: 'inherit' }}>
      {isOpen && (
        <div
          style={{
            width: '360px',
            maxWidth: 'calc(100vw - 32px)',
            height: '480px',
            backgroundColor: '#FFFFFF',
            borderRadius: '18px',
            boxShadow: '0 16px 40px rgba(15, 23, 42, 0.16)',
            border: '1px solid #E2E8F0',
            display: 'flex',
            flexDirection: 'column',
            overflow: 'hidden',
            marginBottom: '14px',
          }}
        >
          {/* Header */}
          <div
            style={{
              backgroundColor: '#0F766E',
              color: '#FFFFFF',
              padding: '14px 16px',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'space-between',
            }}
          >
            <div>
              <div style={{ fontWeight: 700, fontSize: '15px' }}>Asisten Heeltoe</div>
              <div style={{ fontSize: '12px', opacity: 0.85 }}>Online • Konsultasi Cuci Sepatu</div>
            </div>
            <button
              onClick={() => setIsOpen(false)}
              style={{
                background: 'rgba(255,255,255,0.15)',
                border: 'none',
                color: '#FFFFFF',
                width: '28px',
                height: '28px',
                borderRadius: '8px',
                cursor: 'pointer',
                fontWeight: 'bold',
              }}
            >
              ✕
            </button>
          </div>

          {/* Area Pesan */}
          <div
            style={{
              flex: 1,
              padding: '14px',
              overflowY: 'auto',
              backgroundColor: '#FAF9F6',
              display: 'flex',
              flexDirection: 'column',
              gap: '10px',
            }}
          >
            {messages.map((m) => (
              <div
                key={m.id}
                style={{
                  alignSelf: m.sender === 'user' ? 'flex-end' : 'flex-start',
                  maxWidth: '85%',
                }}
              >
                <div
                  style={{
                    backgroundColor: m.sender === 'user' ? '#0F766E' : '#FFFFFF',
                    color: m.sender === 'user' ? '#FFFFFF' : '#0F172A',
                    padding: '10px 13px',
                    borderRadius: '14px',
                    fontSize: '13.5px',
                    lineHeight: '1.45',
                    border: m.sender === 'bot' ? '1px solid #E2E8F0' : 'none',
                  }}
                >
                  {m.text}
                </div>

                {m.showServices && (
                  <div style={{ display: 'flex', flexDirection: 'column', gap: '6px', marginTop: '8px' }}>
                    {SERVICES.map((srv) => (
                      <div
                        key={srv.id}
                        style={{
                          backgroundColor: '#FFFFFF',
                          border: '1px solid #CBD5E1',
                          borderRadius: '10px',
                          padding: '8px 10px',
                          fontSize: '12.5px',
                        }}
                      >
                        <div style={{ display: 'flex', justifyContent: 'space-between', fontWeight: 700 }}>
                          <span>{srv.name}</span>
                          <span style={{ color: '#0F766E' }}>{srv.price}</span>
                        </div>
                        <div style={{ color: '#64748B', fontSize: '11.5px', marginTop: '2px' }}>{srv.desc}</div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            ))}
            <div ref={endRef} />
          </div>

          {/* Quick Replies */}
          <div
            style={{
              padding: '8px 12px',
              backgroundColor: '#FFFFFF',
              borderTop: '1px solid #F1F5F9',
              display: 'flex',
              gap: '6px',
              overflowX: 'auto',
            }}
          >
            {['Daftar harga', 'Cuci suede', 'Info jemput'].map((q) => (
              <button
                key={q}
                onClick={() => handleSend(q)}
                style={{
                  whiteSpace: 'nowrap',
                  fontSize: '12px',
                  padding: '5px 10px',
                  borderRadius: '999px',
                  border: '1px solid #0F766E',
                  backgroundColor: '#F0FDFA',
                  color: '#0F766E',
                  cursor: 'pointer',
                }}
              >
                {q}
              </button>
            ))}
          </div>

          {/* Input */}
          <form
            onSubmit={(e) => {
              e.preventDefault();
              handleSend();
            }}
            style={{
              display: 'flex',
              padding: '10px',
              borderTop: '1px solid #E2E8F0',
              backgroundColor: '#FFFFFF',
              gap: '8px',
            }}
          >
            <input
              type="text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Tulis pertanyaan..."
              style={{
                flex: 1,
                border: '1px solid #CBD5E1',
                borderRadius: '10px',
                padding: '8px 12px',
                fontSize: '13.5px',
                outline: 'none',
              }}
            />
            <button
              type="submit"
              style={{
                backgroundColor: '#0F766E',
                color: '#FFFFFF',
                border: 'none',
                borderRadius: '10px',
                padding: '0 14px',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              Kirim
            </button>
          </form>
        </div>
      )}

      {/* Tombol Mengambang */}
      <button
        onClick={() => setIsOpen(!isOpen)}
        style={{
          backgroundColor: '#0F766E',
          color: '#FFFFFF',
          border: 'none',
          borderRadius: '999px',
          padding: '13px 20px',
          fontSize: '14px',
          fontWeight: 700,
          boxShadow: '0 10px 25px rgba(15, 118, 110, 0.35)',
          cursor: 'pointer',
          display: 'flex',
          alignItems: 'center',
          gap: '8px',
          marginLeft: 'auto',
        }}
      >
        <span>💬</span>
        <span>{isOpen ? 'Tutup Chat' : 'Tanya Heeltoe'}</span>
      </button>
    </div>
  );
}