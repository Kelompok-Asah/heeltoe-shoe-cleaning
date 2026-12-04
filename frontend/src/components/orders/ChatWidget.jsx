import { useEffect, useRef, useState } from 'react'
import { api } from '../../services/api'

const QUICK_REPLIES = ['Daftar harga', 'Cuci suede', 'Info jemput']

function createMessageId() {
  return `${Date.now()}-${Math.random().toString(36).slice(2)}`
}

function getFriendlyErrorMessage(error) {
  if (error?.status === 429) {
    return 'Pesan terlalu sering dikirim. Tunggu sebentar, lalu coba lagi.'
  }
  if (error?.status === 504) {
    return 'Asisten AI membutuhkan waktu lebih lama dari biasanya. Silakan coba lagi.'
  }
  if ([502, 503].includes(error?.status) || !error?.status) {
    return 'Asisten AI sedang tidak tersedia. Periksa koneksi layanan atau coba lagi beberapa saat.'
  }
  return 'Maaf, pertanyaan belum dapat diproses. Silakan coba lagi.'
}

export default function ChatWidget() {
  const [isOpen, setIsOpen] = useState(false)
  const [input, setInput] = useState('')
  const [isSending, setIsSending] = useState(false)
  const [messages, setMessages] = useState([
    {
      id: 'welcome',
      sender: 'bot',
      text: 'Halo! Saya Asisten AI HeelToe. Ada yang bisa dibantu seputar perawatan, harga, atau pemesanan cuci sepatu?',
      suggestedActions: [],
    },
  ])
  const endRef = useRef(null)

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: 'smooth' })
  }, [messages, isOpen, isSending])

  async function handleSend(customText, options = {}) {
    const text = (typeof customText === 'string' ? customText : input).trim()
    if (!text || isSending) return

    // Saat mengulang request yang gagal, kirim ulang pertanyaan terakhir tanpa
    // memasukkan pesan gagal itu sendiri sebagai konteks duplikat.
    const retryMessageIndex = options.retryMessageId
      ? messages.findIndex((message) => message.id === options.retryMessageId)
      : -1
    const sourceMessages = retryMessageIndex >= 0
      ? messages.slice(0, retryMessageIndex)
      : messages

    const historyMessages = sourceMessages.filter((message) => (
      message.id !== 'welcome' &&
      (message.sender === 'user' || message.sender === 'bot') &&
      message.responseStatus !== 'fallback'
    ))

    if (options.retryMessageId) {
      const lastMessage = historyMessages[historyMessages.length - 1]
      if (lastMessage?.sender === 'user' && lastMessage.text === text) historyMessages.pop()
      setMessages(sourceMessages)
    } else {
      setMessages((previous) => [
        ...previous,
        { id: createMessageId(), sender: 'user', text },
      ])
    }

    const history = historyMessages
      .map((message) => ({
        role: message.sender === 'user' ? 'user' : 'assistant',
        content: message.text,
      }))
      .slice(-6)

    setInput('')
    setIsSending(true)

    try {
      const response = await api('/api/public/chat', {
        method: 'POST',
        body: { message: text, history },
      })

      setMessages((previous) => [
        ...previous,
        {
          id: createMessageId(),
          sender: 'bot',
          text: response.reply,
          suggestedActions: response.suggested_actions || [],
          responseStatus: response.status,
        },
      ])
    } catch (error) {
      setMessages((previous) => [
        ...previous,
        {
          id: createMessageId(),
          sender: 'bot',
          text: getFriendlyErrorMessage(error),
          suggestedActions: [],
          responseStatus: 'fallback',
          retryText: text,
        },
      ])
    } finally {
      setIsSending(false)
    }
  }

  return (
    <div style={{ position: 'fixed', bottom: '24px', right: '24px', zIndex: 9999, fontFamily: 'inherit' }}>
      {isOpen && (
        <section
          aria-label="Asisten AI HeelToe"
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
              <div style={{ fontWeight: 700, fontSize: '15px' }}>Asisten AI HeelToe</div>
              <div style={{ fontSize: '12px', opacity: 0.85 }}>Konsultasi perawatan sepatu</div>
            </div>
            <button
              type="button"
              aria-label="Tutup chat"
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

          <div
            role="log"
            aria-live="polite"
            aria-relevant="additions"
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
            {messages.map((message) => (
              <div
                key={message.id}
                style={{
                  alignSelf: message.sender === 'user' ? 'flex-end' : 'flex-start',
                  maxWidth: '88%',
                }}
              >
                <div
                  style={{
                    backgroundColor: message.sender === 'user' ? '#0F766E' : '#FFFFFF',
                    color: message.sender === 'user' ? '#FFFFFF' : '#0F172A',
                    padding: '10px 13px',
                    borderRadius: '14px',
                    fontSize: '13.5px',
                    lineHeight: '1.45',
                    border: message.sender === 'bot' ? '1px solid #E2E8F0' : 'none',
                    whiteSpace: 'pre-wrap',
                    overflowWrap: 'anywhere',
                  }}
                >
                  {message.text}
                </div>

                {message.sender === 'bot' && message.suggestedActions?.length > 0 && (
                  <div style={{ display: 'flex', flexWrap: 'wrap', gap: '6px', marginTop: '8px' }}>
                    {message.suggestedActions.map((action) => (
                      <button
                        key={`${message.id}-${action}`}
                        type="button"
                        disabled={isSending}
                        onClick={() => handleSend(action)}
                        style={{
                          fontSize: '11.5px',
                          padding: '6px 9px',
                          borderRadius: '999px',
                          border: '1px solid #0F766E',
                          backgroundColor: '#F0FDFA',
                          color: '#0F766E',
                          cursor: isSending ? 'not-allowed' : 'pointer',
                        }}
                      >
                        {action}
                      </button>
                    ))}
                  </div>
                )}
                {message.responseStatus === 'fallback' && (
                  <div style={{ display: 'flex', alignItems: 'center', gap: '8px', flexWrap: 'wrap', marginTop: '6px' }}>
                    <span style={{ color: '#64748B', fontSize: '10px' }}>
                      Respons bantuan saat layanan AI tidak tersedia
                    </span>
                    <button
                      type="button"
                      disabled={isSending}
                      onClick={() => handleSend(message.retryText, { retryMessageId: message.id })}
                      style={{
                        border: '1px solid #CBD5E1',
                        background: '#FFFFFF',
                        color: '#334155',
                        borderRadius: '999px',
                        padding: '4px 9px',
                        fontSize: '11px',
                        cursor: isSending ? 'not-allowed' : 'pointer',
                      }}
                    >
                      Coba lagi
                    </button>
                  </div>
                )}
              </div>
            ))}
            {isSending && (
              <div role="status" aria-live="polite" data-testid="chat-thinking"
                style={{ alignSelf: 'flex-start', color: '#64748B', fontSize: '12px' }}>
                Asisten sedang mengetik...
              </div>
            )}
            <div ref={endRef} />
          </div>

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
            {QUICK_REPLIES.map((reply) => (
              <button
                key={reply}
                type="button"
                disabled={isSending}
                onClick={() => handleSend(reply)}
                style={{
                  whiteSpace: 'nowrap',
                  fontSize: '12px',
                  padding: '5px 10px',
                  borderRadius: '999px',
                  border: '1px solid #0F766E',
                  backgroundColor: '#F0FDFA',
                  color: '#0F766E',
                  cursor: isSending ? 'not-allowed' : 'pointer',
                }}
              >
                {reply}
              </button>
            ))}
          </div>

          <form
            onSubmit={(event) => {
              event.preventDefault()
              handleSend()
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
              maxLength={500}
              disabled={isSending}
              onChange={(event) => setInput(event.target.value)}
              placeholder="Tulis pertanyaan..."
              aria-label="Pesan untuk Asisten AI HeelToe"
              style={{
                flex: 1,
                minWidth: 0,
                border: '1px solid #CBD5E1',
                borderRadius: '10px',
                padding: '8px 12px',
                fontSize: '13.5px',
                outline: 'none',
              }}
            />
            <button
              type="submit"
              disabled={isSending || !input.trim()}
              style={{
                backgroundColor: '#0F766E',
                color: '#FFFFFF',
                border: 'none',
                borderRadius: '10px',
                padding: '0 14px',
                fontWeight: 600,
                cursor: isSending || !input.trim() ? 'not-allowed' : 'pointer',
                opacity: isSending || !input.trim() ? 0.65 : 1,
              }}
            >
              Kirim
            </button>
          </form>
        </section>
      )}

      <button
        type="button"
        aria-expanded={isOpen}
        aria-label={isOpen ? 'Tutup Asisten HeelToe' : 'Buka Asisten HeelToe'}
        onClick={() => setIsOpen((previous) => !previous)}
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
        <span aria-hidden="true">💬</span>
        <span>{isOpen ? 'Tutup Chat' : 'Tanya HeelToe'}</span>
      </button>
    </div>
  )
}
