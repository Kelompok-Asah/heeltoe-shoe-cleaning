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

      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'flex-end',
          gap: '10px',
          marginLeft: 'auto',
        }}
      >
        <a
          href="https://t.me/heeltoe_shoe_bot"
          target="_blank"
          rel="noopener noreferrer"
          aria-label="Chat via Telegram Heeltoe"
          title="Chat via Telegram (@heeltoe_shoe_bot)"
          style={{
            width: '46px',
            height: '46px',
            borderRadius: '999px',
            backgroundColor: '#229ED9',
            color: '#FFFFFF',
            display: 'inline-flex',
            alignItems: 'center',
            justifyContent: 'center',
            boxShadow: '0 10px 25px rgba(34, 158, 217, 0.35)',
            textDecoration: 'none',
            flexShrink: 0,
          }}
        >
          <svg
            width="22"
            height="22"
            viewBox="0 0 24 24"
            fill="currentColor"
            aria-hidden="true"
          >
            <path d="M11.944 0A12 12 0 0 0 0 12a12 12 0 0 0 12 12 12 12 0 0 0 12-12A12 12 0 0 0 12 0a12 12 0 0 0-.056 0zm4.962 7.224c.1-.002.321.023.465.14a.506.506 0 0 1 .171.325c.016.093.036.306.02.472-.18 1.898-.962 6.502-1.36 8.627-.168.9-.499 1.201-.82 1.23-.696.065-1.225-.46-1.9-.902-1.056-.693-1.653-1.124-2.678-1.8-1.185-.78-.417-1.21.258-1.91.177-.184 3.247-2.977 3.307-3.23.007-.032.014-.15-.056-.212s-.174-.041-.249-.024c-.106.024-1.793 1.14-5.061 3.345-.48.33-.913.49-1.302.48-.428-.008-1.252-.241-1.865-.44-.752-.245-1.349-.374-1.297-.789.027-.216.325-.437.893-.663 3.498-1.524 5.83-2.529 6.998-3.014 3.332-1.386 4.025-1.627 4.476-1.635z" />
          </svg>
        </a>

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
          }}
        >
          <span aria-hidden="true">💬</span>
          <span>{isOpen ? 'Tutup Chat' : 'Tanya HeelToe'}</span>
        </button>
      </div>
    </div>
  )
}