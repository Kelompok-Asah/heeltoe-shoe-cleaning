'use strict';
// Klien LLM Groq (API kompatibel OpenAI) memakai fetch bawaan, tanpa SDK,
// sehingga berjalan sama di Node.js 22+ maupun Cloudflare Workers.
//
// Environment:
//   GROQ_API_KEY         wajib (secret). Tanpa ini fitur AI bawaan nonaktif.
//   GROQ_CHAT_MODEL      opsional, default openai/gpt-oss-120b.
//   GROQ_FALLBACK_MODEL  opsional, default openai/gpt-oss-20b (dipakai bila model utama gagal).
//   GROQ_BASE_URL        opsional, default https://api.groq.com/openai/v1. Bisa diarahkan ke
//                        Cloudflare AI Gateway: https://gateway.ai.cloudflare.com/v1/<akun>/<gateway>/groq

const DEFAULT_BASE_URL = 'https://api.groq.com/openai/v1';
// Notebook tim AI memakai llama-3.3-70b-versatile, tetapi Groq menghentikan model itu untuk
// tier gratis sejak 16 Agustus 2026 (HTTP 404). gpt-oss-120b adalah pengganti yang disarankan.
const DEFAULT_CHAT_MODEL = 'openai/gpt-oss-120b';
const DEFAULT_FALLBACK_MODEL = 'openai/gpt-oss-20b';

class LlmError extends Error {
  constructor(message, status = null) {
    super(message);
    this.name = 'LlmError';
    this.status = status;
  }
}

const env = (name) => String(process.env[name] || '').trim();

function isConfigured() {
  return Boolean(env('GROQ_API_KEY'));
}

function config() {
  const chatModel = env('GROQ_CHAT_MODEL') || DEFAULT_CHAT_MODEL;
  const fallbackModel = env('GROQ_FALLBACK_MODEL') || DEFAULT_FALLBACK_MODEL;
  return {
    baseUrl: (env('GROQ_BASE_URL') || DEFAULT_BASE_URL).replace(/\/+$/, ''),
    chatModel,
    fallbackModel,
    models: [...new Set([chatModel, fallbackModel].filter(Boolean))],
  };
}

async function requestCompletion({ baseUrl, model, messages, json, temperature, maxTokens, timeoutMs }) {
  const body = { model, messages, temperature };
  if (maxTokens) body.max_completion_tokens = maxTokens;
  if (json) body.response_format = { type: 'json_object' };

  let response;
  try {
    response = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        Accept: 'application/json',
        'Content-Type': 'application/json',
        Authorization: `Bearer ${env('GROQ_API_KEY')}`,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    const timedOut = error && (error.name === 'TimeoutError' || error.name === 'AbortError');
    throw new LlmError(timedOut ? `Model ${model} melewati batas waktu` : `Groq tidak dapat dihubungi (${model})`);
  }

  if (!response.ok) {
    throw new LlmError(`Groq merespons HTTP ${response.status} untuk model ${model}`, response.status);
  }

  let payload;
  try {
    payload = await response.json();
  } catch {
    throw new LlmError(`Respons Groq bukan JSON (${model})`);
  }
  const content = payload?.choices?.[0]?.message?.content;
  if (typeof content !== 'string' || !content.trim()) {
    throw new LlmError(`Model ${model} tidak mengembalikan jawaban`);
  }
  return content;
}

/** Ambil objek JSON dari jawaban model (toleran terhadap pagar ```json). */
function parseJsonObject(content) {
  const trimmed = content.trim().replace(/^```(?:json)?\s*/i, '').replace(/\s*```$/, '');
  const parsed = JSON.parse(trimmed);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new LlmError('Jawaban model bukan objek JSON');
  }
  return parsed;
}

/**
 * Kirim percakapan ke model utama; bila gagal (limit, model tidak tersedia, timeout, JSON rusak)
 * coba model cadangan. Mengembalikan objek JSON bila json=true, selain itu teks.
 */
async function complete(messages, { json = false, temperature = 0.3, maxTokens = null, timeoutMs = 18_000, models = null } = {}) {
  if (!isConfigured()) throw new LlmError('GROQ_API_KEY belum diatur');
  const cfg = config();
  let lastError = null;
  for (const model of models || cfg.models) {
    try {
      const content = await requestCompletion({
        baseUrl: cfg.baseUrl, model, messages, json, temperature, maxTokens, timeoutMs,
      });
      return json ? parseJsonObject(content) : content.trim();
    } catch (error) {
      lastError = error;
      console.warn(`LLM ${model} gagal:`, error?.message || error);
    }
  }
  throw lastError || new LlmError('Tidak ada model LLM yang dikonfigurasi');
}

module.exports = { LlmError, isConfigured, config, complete, parseJsonObject };
