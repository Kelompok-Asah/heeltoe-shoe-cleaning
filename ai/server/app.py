"""
HeelToe AI Server — chatbot RAG, rekomendasi layanan, dan analisis sentimen.
===========================================================================

Versi permanen dari notebook `ai/02_Heeltoe_automation_chatbot_RAG.ipynb` yang dapat
di-deploy ke host Docker mana pun tanpa Google Colab maupun ngrok. Production HeelToe
memakai versi JavaScript-nya (src/lib/ai/); server ini alternatif dan referensi Python.

Kontrak API mengikuti `ai/README.md` dan backend Node.js (`src/routes/public.js`,
`src/routes/reviews.js`):

    GET  /            cek kesehatan server (tanpa token)
    POST /chat        chatbot RAG    {message, history, business_context} -> {status, intent, is_out_of_scope, reply, suggested_actions}
    POST /recommend   rekomendasi    {description} -> {recommended_service, confidence, top_recommendations, reason, source}
    POST /sentiment   sentimen       {text} -> {text, sentiment, confidence}

Semua endpoint POST mewajibkan header `Authorization: Bearer <AI_CHAT_API_TOKEN>`.

Environment variable:
    AI_CHAT_API_TOKEN     wajib. Token yang sama dengan secret AI_CHAT_API_TOKEN di backend.
    GROQ_API_KEY          wajib untuk /chat (tanpa ini /chat membalas status "fallback").
    GROQ_CHAT_MODEL       opsional, default "openai/gpt-oss-120b".
    GROQ_FALLBACK_MODEL   opsional, default "openai/gpt-oss-20b" (dipakai bila model utama gagal).
    EMBEDDING_MODEL       opsional, default "BAAI/bge-small-en-v1.5".
    SERVICE_MODEL_PATH    opsional, lokasi heeltoe_service_classifier.joblib.
    SENTIMENT_MODEL_PATH  opsional, lokasi heeltoe_sentiment_classifier.joblib.

Menjalankan secara lokal (dari root repo):
    pip install -r ai/server/requirements.txt
    uvicorn app:app --app-dir ai/server --port 7860
"""

from __future__ import annotations

import hmac
import json
import logging
import os
import re
import threading
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Any, List, Literal, Optional

import joblib
import numpy as np
import pandas as pd
from fastapi import Depends, FastAPI, Header, HTTPException
from pydantic import BaseModel, Field

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
log = logging.getLogger("heeltoe-ai")

APP_DIR = Path(__file__).resolve().parent
REPO_ROOT = APP_DIR.parent.parent


def env(name: str, default: str = "") -> str:
    return os.getenv(name, default).strip()


CHAT_MODEL = env("GROQ_CHAT_MODEL", "openai/gpt-oss-120b")
FALLBACK_MODEL = env("GROQ_FALLBACK_MODEL", "openai/gpt-oss-20b")
EMBEDDING_MODEL = env("EMBEDDING_MODEL", "BAAI/bge-small-en-v1.5")
# Backend Node menunggu /chat maksimal 40 detik dan /recommend 10 detik.
CHAT_TIMEOUT_SECONDS = 25.0
REASON_TIMEOUT_SECONDS = 6.0


def first_existing(*candidates: Path) -> Path:
    for path in candidates:
        if path.exists():
            return path
    return candidates[0]


SERVICE_MODEL_PATH = Path(env("SERVICE_MODEL_PATH")) if env("SERVICE_MODEL_PATH") else first_existing(
    APP_DIR / "heeltoe_service_classifier.joblib",          # image Docker (model disalin ke ai/server)
    REPO_ROOT / "heeltoe_service_classifier.joblib",        # repo lokal
)
SENTIMENT_MODEL_PATH = Path(env("SENTIMENT_MODEL_PATH")) if env("SENTIMENT_MODEL_PATH") else first_existing(
    APP_DIR / "heeltoe_sentiment_classifier.joblib",
    REPO_ROOT / "ai" / "heeltoe_sentiment_classifier.joblib",
)

# ---------------------------------------------------------------------------
# Data statis: hanya dipakai bila backend tidak mengirim business_context
# (misalnya saat mencoba lewat Swagger /docs). Data dari database selalu diutamakan.
# ---------------------------------------------------------------------------
DEFAULT_SERVICES: list[dict[str, Any]] = [
    {"name": "Fast Clean", "description": "pembersihan cepat bagian upper & midsole", "price": 30000, "duration_days": 1},
    {"name": "Deep Clean", "description": "pembersihan menyeluruh luar dalam & tali sepatu", "price": 55000, "duration_days": 3},
    {"name": "Premium Treatment", "description": "perawatan khusus bahan sensitif seperti suede/nubuck/leather", "price": 85000, "duration_days": 4},
    {"name": "Unyellowing", "description": "menghilangkan noda kuning pada midsole/sol", "price": 65000, "duration_days": 4},
    {"name": "Repaint", "description": "pewarnaan ulang bagian sepatu/midsole yang pudar", "price": 150000, "duration_days": 7},
    {"name": "Reglue", "description": "pengeleman ulang sol/bagian yang terbuka", "price": 75000, "duration_days": 5},
    {"name": "Water Repellent", "description": "lapisan pelindung anti air/noda", "price": 25000, "duration_days": 1},
    {"name": "Kids Shoes Clean", "description": "perawatan khusus sepatu anak", "price": 25000, "duration_days": 2},
]

DEFAULT_OPERATIONAL_DOCS = [
    "Jam Operasional HeelToe: Senin - Sabtu pukul 09.00 - 20.00 WIB (Minggu / tanggal merah konfirmasi admin).",
    "Lokasi & Antar-Jemput HeelToe: Area Cilacap dan sekitarnya; tersedia opsi drop-off langsung atau layanan antar-jemput sesuai ketentuan toko.",
]

# Pengetahuan perawatan untuk RAG. Tidak berisi harga/jam/alamat agar tidak bertentangan
# dengan data dari database.
CARE_DOCS = [
    "Aturan Bahan Sensitif (Suede, Nubuck, Leather, kulit asli): rekomendasikan layanan utama Premium Treatment (beserta opsional Water Repellent), tanpa menyarankan Deep Clean biasa.",
    "Butuh cepat (dipakai besok / selesai sekitar 1 hari) dan bahan tidak sensitif: prioritaskan layanan dengan estimasi 1 hari seperti Fast Clean.",
    "Midsole atau sol menguning: layanan yang sesuai adalah Unyellowing.",
    "Sol lepas, menganga, atau lem sepatu terbuka: layanan yang sesuai adalah Reglue.",
    "Warna sepatu atau midsole pudar/terkelupas: layanan yang sesuai adalah Repaint.",
    "Sepatu anak, sepatu sekolah anak, atau sepatu balita: layanan yang sesuai adalah Kids Shoes Clean, kecuali butuh perbaikan khusus (Reglue, Unyellowing, Repaint).",
    "Ingin sepatu tahan hujan, anti air, atau anti noda: layanan yang sesuai adalah Water Repellent.",
    "Kotor berat luar dalam, bau, atau tali sepatu ikut kotor: layanan yang sesuai adalah Deep Clean.",
    "Status pesanan: chatbot tidak dapat melihat data pesanan pelanggan. Pelanggan dapat mengecek status di halaman Lacak Pesanan memakai kode order, atau menghubungi admin.",
    "Garansi & komplain: garansi perbaikan berlaku sesuai ketentuan nota/paket layanan; komplain hasil pengerjaan disampaikan ke admin dengan menyertakan kode order.",
]

ALLOWED_INTENTS = {"service_info_price", "shoe_recommendation", "booking_location_hours", "order_status_warranty"}

# ---------------------------------------------------------------------------
# Skema request/response
# ---------------------------------------------------------------------------


class ChatMessage(BaseModel):
    role: Literal["user", "assistant"]
    content: str = Field(..., max_length=500)


class ServiceContext(BaseModel):
    name: str = Field(..., min_length=1, max_length=120)
    description: Optional[str] = Field(default=None, max_length=300)
    price: int = Field(..., ge=0)
    duration_days: int = Field(..., ge=0)


class BusinessContext(BaseModel):
    business_name: Optional[str] = Field(default=None, max_length=100)
    address: Optional[str] = Field(default=None, max_length=300)
    phone: Optional[str] = Field(default=None, max_length=30)
    open_hours: Optional[str] = Field(default=None, max_length=160)
    delivery_fee: Optional[int] = Field(default=None, ge=0)
    services: List[ServiceContext] = Field(default_factory=list, max_length=50)


class ChatRequest(BaseModel):
    message: str = Field(..., max_length=500, description="Pesan dari pengguna")
    history: List[ChatMessage] = Field(default_factory=list, max_length=6)
    business_context: Optional[BusinessContext] = None


class ChatResponse(BaseModel):
    status: Literal["ok", "invalid_input", "out_of_scope", "fallback"]
    intent: Optional[str] = None
    is_out_of_scope: bool = False
    reply: str
    suggested_actions: List[str] = []


class RecommendRequest(BaseModel):
    description: str = Field(..., min_length=3, max_length=500)


class SentimentRequest(BaseModel):
    text: str = Field(..., max_length=2000)


# ---------------------------------------------------------------------------
# Keamanan
# ---------------------------------------------------------------------------


def require_token(authorization: Optional[str] = Header(default=None)) -> None:
    expected = env("AI_CHAT_API_TOKEN")
    if not expected:
        # Lebih aman menolak semua request daripada berjalan tanpa token.
        raise HTTPException(status_code=503, detail="AI_CHAT_API_TOKEN belum diatur di server AI.")
    given = (authorization or "").encode("utf-8")
    if not hmac.compare_digest(given, f"Bearer {expected}".encode("utf-8")):
        raise HTTPException(status_code=401, detail="Unauthorized")


# ---------------------------------------------------------------------------
# Groq (LLM)
# ---------------------------------------------------------------------------
_groq_client: Any = None
_groq_lock = threading.Lock()


def groq_client() -> Any:
    global _groq_client
    with _groq_lock:
        if _groq_client is None:
            key = env("GROQ_API_KEY")
            if not key:
                raise RuntimeError("GROQ_API_KEY belum diatur")
            from groq import Groq

            _groq_client = Groq(api_key=key, timeout=CHAT_TIMEOUT_SECONDS, max_retries=1)
        return _groq_client


def ask_llm_json(messages: list[dict[str, str]]) -> dict[str, Any]:
    """Minta jawaban JSON ke model utama; bila gagal (model tidak tersedia, limit, JSON rusak) coba model cadangan."""
    client = groq_client()
    last_error: Exception | None = None
    for model in dict.fromkeys(m for m in (CHAT_MODEL, FALLBACK_MODEL) if m):
        try:
            completion = client.chat.completions.create(
                model=model,
                messages=messages,
                temperature=0.3,
                response_format={"type": "json_object"},
            )
            parsed = json.loads(completion.choices[0].message.content or "")
            if not isinstance(parsed, dict):
                raise ValueError("Respons LLM bukan objek JSON")
            return parsed
        except Exception as error:  # noqa: BLE001 - semua kegagalan diteruskan ke model cadangan
            last_error = error
            log.warning("Model %s gagal: %r", model, error)
    raise last_error or RuntimeError("Tidak ada model LLM yang dikonfigurasi")


# ---------------------------------------------------------------------------
# RAG: FastEmbed + FAISS
# ---------------------------------------------------------------------------


class Retriever:
    """Mencari potongan pengetahuan paling relevan. Embedding dokumen di-cache karena katalog jarang berubah."""

    MAX_CACHE = 2000

    def __init__(self, model_name: str) -> None:
        self.model_name = model_name
        self._model: Any = None
        self._lock = threading.Lock()
        self._doc_cache: dict[str, np.ndarray] = {}

    def _get_model(self) -> Any:
        with self._lock:
            if self._model is None:
                from fastembed import TextEmbedding

                # Di Docker, model sudah diunduh saat build ke FASTEMBED_CACHE_PATH (lihat Dockerfile).
                self._model = TextEmbedding(model_name=self.model_name, cache_dir=env("FASTEMBED_CACHE_PATH") or None)
            return self._model

    def warm_up(self) -> None:
        self._embed_docs(CARE_DOCS)

    def _embed_docs(self, docs: list[str]) -> np.ndarray:
        missing = [d for d in dict.fromkeys(docs) if d not in self._doc_cache]
        if missing:
            vectors = list(self._get_model().passage_embed(missing))
            with self._lock:
                if len(self._doc_cache) + len(missing) > self.MAX_CACHE:
                    self._doc_cache.clear()
                for doc, vec in zip(missing, vectors):
                    self._doc_cache[doc] = np.asarray(vec, dtype="float32")
        return np.stack([self._doc_cache[d] for d in docs])

    def search(self, query: str, docs: list[str], top_k: int = 4) -> list[str]:
        import faiss

        if not docs:
            return []
        doc_vecs = np.ascontiguousarray(self._embed_docs(docs))
        query_vec = np.ascontiguousarray(
            np.asarray(list(self._get_model().query_embed([query])), dtype="float32")
        )
        faiss.normalize_L2(doc_vecs)
        faiss.normalize_L2(query_vec)
        index = faiss.IndexFlatIP(doc_vecs.shape[1])  # cosine similarity
        index.add(doc_vecs)
        _, indices = index.search(query_vec, min(top_k, len(docs)))
        return [docs[i] for i in indices[0] if 0 <= i < len(docs)]


retriever = Retriever(EMBEDDING_MODEL)


def rupiah(value: int) -> str:
    return f"Rp{value:,}".replace(",", ".")


def context_services(ctx: Optional[BusinessContext]) -> list[dict[str, Any]]:
    if ctx is None:
        return DEFAULT_SERVICES
    return [s.model_dump() for s in ctx.services]


def build_rag_documents(ctx: Optional[BusinessContext]) -> list[str]:
    docs = [
        f"{s['name']}: {(s.get('description') or 'perawatan sepatu/barang').strip()}, "
        f"estimasi pengerjaan {s['duration_days']} hari, harga {rupiah(s['price'])}."
        for s in context_services(ctx)
    ]
    docs += CARE_DOCS
    if ctx is None:
        docs += DEFAULT_OPERATIONAL_DOCS
    return docs


def retrieve_context(query: str, ctx: Optional[BusinessContext]) -> str:
    try:
        matched = retriever.search(query, build_rag_documents(ctx), top_k=4)
        return "\n".join(f"- {item}" for item in matched)
    except Exception as error:  # noqa: BLE001 - RAG gagal tidak boleh membuat chatbot mati
        log.warning("Pencarian RAG gagal, lanjut tanpa konteks RAG: %r", error)
        return "- (pencarian katalog tidak tersedia saat ini)"


# ---------------------------------------------------------------------------
# Chatbot
# ---------------------------------------------------------------------------


def build_business_knowledge(ctx: Optional[BusinessContext]) -> str:
    """Sumber fakta utama dari database aplikasi; data statis hanya cadangan."""
    if ctx is None:
        rows = "\n".join(
            f"- {s['name']}: {s['description']} (harga {rupiah(s['price'])}, estimasi {s['duration_days']} hari)"
            for s in DEFAULT_SERVICES
        )
        ops = "\n".join(f"- {d}" for d in DEFAULT_OPERATIONAL_DOCS)
        return f"DATA CONTOH (backend tidak mengirim data usaha):\nKatalog layanan:\n{rows}\nOperasional:\n{ops}"

    def known(value: Optional[str]) -> str:
        cleaned = str(value or "").strip()
        return cleaned if cleaned else "Belum diatur di aplikasi; jangan menebak."

    rows = []
    for s in ctx.services:
        desc = (s.description or "").strip()
        rows.append(f"- {s.name}{' — ' + desc if desc else ''} (harga {rupiah(s.price)}, estimasi {s.duration_days} hari)")
    services_text = "\n".join(rows) or "Tidak ada layanan aktif di database. Jangan mengarang daftar atau harga layanan."
    delivery = rupiah(ctx.delivery_fee) if ctx.delivery_fee is not None else "Belum diatur di aplikasi; jangan menebak."

    return f"""DATA USAHA TERKINI DARI DATABASE APLIKASI (sumber utama):
- Nama usaha: {known(ctx.business_name)}
- Alamat: {known(ctx.address)}
- Nomor telepon: {known(ctx.phone)}
- Jam operasional: {known(ctx.open_hours)}
- Ongkos kirim default: {delivery}
- Katalog layanan aktif:
{services_text}
Jangan mengganti angka, nama layanan, atau detail di atas dengan pengetahuan umum maupun data lain."""


def build_system_prompt(knowledge: str, rag_context: str) -> str:
    return f"""Kamu adalah asisten chatbot resmi untuk usaha HeelToe Shoe Cleaning.
Tugasmu:
1. Klasifikasikan pesan pengguna ke salah satu intent:
   - "service_info_price": jenis layanan, harga, paket, atau estimasi durasi.
   - "shoe_recommendation": cara merawat/membersihkan kondisi atau bahan sepatu tertentu, atau saran paket yang cocok.
   - "booking_location_hours": cara order, antar-jemput, alamat/lokasi, atau jam operasional.
   - "order_status_warranty": status cucian/pesanan, garansi, atau komplain.
2. Jika pertanyaan sepenuhnya di luar konteks perawatan sepatu/tas/apparel dan operasional HeelToe (misalnya coding, politik, resep masakan, matematika, game, kesehatan, keuangan): set "is_out_of_scope": true dan "intent": null, tolak dengan sopan dan singkat, lalu arahkan kembali ke layanan HeelToe.
3. Jika hanya sapaan ringan ("halo", "hai", "makasih"): jawab ramah, tawarkan 4 topik bantuan HeelToe, pilih intent terdekat, dan "is_out_of_scope": false.
4. Gunakan bahasa Indonesia yang sopan, ramah, jelas, dan ringkas. Jawab HANYA berdasarkan data usaha dan hasil pencarian katalog di bawah. DILARANG mengarang nama paket, harga, durasi, alamat, nomor telepon, ongkir, jam operasional, garansi, atau kebijakan.
5. Untuk bahan sensitif (suede, nubuck, leather), rekomendasikan "Premium Treatment" bila ada di katalog (opsional "Water Repellent"), tanpa menyarankan "Deep Clean" biasa.
6. Jika pengguna butuh sepatu selesai cepat (sekitar 1 hari) dan bahannya tidak sensitif, prioritaskan layanan berestimasi 1 hari dari katalog.
7. Chatbot tidak dapat melihat data pesanan. Untuk status pesanan tertentu, arahkan ke halaman Lacak Pesanan (dengan kode order) atau admin. Jangan mengaku sudah memeriksa pesanan.
8. Jika suatu informasi belum tersedia di data, katakan belum tersedia dan sarankan konfirmasi ke admin.
9. Tulis "reply" dalam 1 paragraf ringkas tanpa baris baru, bullet, atau tanda bintang.

{knowledge}

HASIL PENCARIAN KATALOG & ATURAN PERAWATAN (RAG):
{rag_context}

Balas HANYA dalam JSON valid dengan struktur persis:
{{"intent": "service_info_price | shoe_recommendation | booking_location_hours | order_status_warranty | null", "is_out_of_scope": true atau false, "reply": "jawaban chatbot", "suggested_actions": ["saran lanjutan 1", "saran lanjutan 2"]}}"""


def validate_user_input(text: str) -> Optional[str]:
    cleaned = (text or "").strip()
    if not cleaned:
        return "Pesan masih kosong nih. Silakan ketik pertanyaan seputar layanan HeelToe Shoe Cleaning ya."
    if len(cleaned) > 500:
        return "Pertanyaannya terlalu panjang (maksimal 500 karakter). Coba ringkas pertanyaannya ya."
    if not any(ch.isalnum() for ch in cleaned):
        return "Input kurang jelas. Coba tanyakan soal harga cuci sepatu, rekomendasi perawatan, lokasi/jam buka, atau status pesanan."
    return None


FALLBACK_REPLY = ChatResponse(
    status="fallback",
    reply=(
        "Maaf ya, asisten AI HeelToe sedang sibuk atau mengalami gangguan koneksi sementara. "
        "Silakan coba kirim ulang beberapa saat lagi atau hubungi admin HeelToe secara langsung."
    ),
    suggested_actions=["Coba kirim ulang pertanyaan", "Cek info jam buka & lokasi"],
)


def run_chatbot_logic(message: str, history: List[ChatMessage], ctx: Optional[BusinessContext] = None) -> ChatResponse:
    invalid = validate_user_input(message)
    if invalid:
        return ChatResponse(
            status="invalid_input",
            reply=invalid,
            suggested_actions=["Cek paket & harga cuci sepatu", "Tanya jam buka & lokasi"],
        )

    cleaned = message.strip()
    system_prompt = build_system_prompt(build_business_knowledge(ctx), retrieve_context(cleaned, ctx))
    messages = [{"role": "system", "content": system_prompt}]
    messages += [{"role": m.role, "content": m.content} for m in history[-6:]]
    messages.append({"role": "user", "content": cleaned})

    try:
        parsed = ask_llm_json(messages)
    except Exception as error:  # noqa: BLE001
        log.warning("Chatbot memakai balasan fallback: %r", error)
        return FALLBACK_REPLY.model_copy()

    reply = re.sub(r"\s+", " ", str(parsed.get("reply") or "").replace("*", "")).strip()
    if not reply:
        return FALLBACK_REPLY.model_copy()

    raw_actions = parsed.get("suggested_actions")
    actions = [str(a).strip()[:100] for a in (raw_actions if isinstance(raw_actions, list) else []) if str(a).strip()][:3]

    if parsed.get("is_out_of_scope") is True:
        return ChatResponse(
            status="out_of_scope",
            is_out_of_scope=True,
            reply=reply,
            suggested_actions=actions or ["Lihat layanan & harga", "Konsultasi kondisi sepatu"],
        )

    intent = parsed.get("intent")
    return ChatResponse(
        status="ok",
        intent=intent if intent in ALLOWED_INTENTS else None,
        reply=reply,
        suggested_actions=actions,
    )


# ---------------------------------------------------------------------------
# Rekomendasi layanan (model scikit-learn + aturan dari notebook)
# ---------------------------------------------------------------------------
_models: dict[str, Any] = {}
_models_lock = threading.Lock()


def load_joblib(key: str, path: Path) -> Any:
    with _models_lock:
        if key not in _models:
            if not path.exists():
                raise HTTPException(status_code=503, detail=f"Model {path.name} tidak ditemukan di server AI.")
            _models[key] = joblib.load(path)
        return _models[key]


def clean_text(text: str) -> str:
    value = str(text or "").lower().strip()
    value = re.sub(r"\(kasus\s*#\d+\)", "", value)
    value = re.sub(r"[^a-z0-9\s\-]", " ", value)
    return re.sub(r"\s+", " ", value).strip()


KIDS_KEYWORDS = ["sepatu anak", "sepatu sekolah anak", "sepatu balita", "sepatu tk", "sepatu sd", "kids"]
PREMIUM_KEYWORDS = ["suede", "kulit asli", "leather", "nubuck", "beludru", "velvet", "satin", "branded", "mahal", "takut rusak", "bahan sensitif", "khusus"]
SPECIAL_SERVICES = {"Reglue", "Unyellowing", "Repaint", "Water Repellent"}


def predict_ranked(model: Any, cleaned: str) -> list[dict[str, Any]]:
    """Peringkat layanan untuk pipeline teks (heeltoe_service_classifier.joblib: TF-IDF + LinearSVC)
    maupun pipeline DataFrame dari ml/train_service_recommender.py.

    Input list dicoba lebih dulu: pipeline TF-IDF juga "menerima" DataFrame, tetapi membaca
    nama kolomnya sebagai teks sehingga hasilnya selalu sama. Pipeline DataFrame menolak list,
    lalu jatuh ke percobaan kedua.
    """
    for features in ([cleaned], pd.DataFrame({"description_clean": [cleaned]})):
        try:
            if hasattr(model, "predict_proba"):
                scores = np.asarray(model.predict_proba(features)[0], dtype=float)
            elif hasattr(model, "decision_function"):
                # LinearSVC tidak punya probabilitas: ubah skor keputusan jadi skor relatif (softmax).
                raw = np.atleast_1d(np.asarray(model.decision_function(features)[0], dtype=float))
                if raw.size == 1:  # klasifikasi biner
                    raw = np.array([-raw[0], raw[0]])
                exp = np.exp(raw - raw.max())
                scores = exp / exp.sum()
            else:
                return [{"service": str(model.predict(features)[0]), "probability": None}]
            ranked = [{"service": str(c), "probability": round(float(p), 4)} for c, p in zip(model.classes_, scores)]
            return sorted(ranked, key=lambda r: r["probability"], reverse=True)
        except Exception:  # noqa: BLE001 - coba format input berikutnya
            continue
    raise HTTPException(status_code=500, detail="Model rekomendasi tidak dapat memproses input.")


def apply_domain_rules(cleaned: str, predicted: str) -> str:
    if predicted in SPECIAL_SERVICES:
        return predicted
    if any(k in cleaned for k in KIDS_KEYWORDS):
        predicted = "Kids Shoes Clean"
    if any(k in cleaned for k in PREMIUM_KEYWORDS):
        predicted = "Premium Treatment"
    return predicted


def recommendation_reason(description: str, service: str) -> str:
    fallback = f"Berdasarkan keluhan yang disampaikan, paket {service} paling sesuai untuk kondisi sepatu Anda."
    if not env("GROQ_API_KEY"):
        return fallback
    prompt = (
        "Kamu adalah asisten layanan pelanggan HeelToe Shoe Cleaning. "
        f"Keluhan pelanggan: '{description}'. Sistem merekomendasikan paket '{service}'. "
        "Jelaskan secara ramah dalam 2 kalimat bahasa Indonesia mengapa paket ini cocok dan beri 1 tips singkat agar sepatu awet. "
        "Jangan menyebut harga atau durasi. Tulis satu paragraf polos tanpa tanda bintang, bullet, atau baris baru."
    )
    try:
        completion = groq_client().with_options(timeout=REASON_TIMEOUT_SECONDS).chat.completions.create(
            model=FALLBACK_MODEL or CHAT_MODEL,
            messages=[{"role": "user", "content": prompt}],
        )
        text = re.sub(r"\s+", " ", (completion.choices[0].message.content or "").replace("*", "")).strip()
        return text or fallback
    except Exception as error:  # noqa: BLE001
        log.warning("Alasan rekomendasi memakai fallback: %r", error)
        return fallback


# ---------------------------------------------------------------------------
# Sentimen (Sastrawi + model scikit-learn)
# ---------------------------------------------------------------------------
_stemmer: Any = None


def clean_indonesian_text(text: str) -> str:
    global _stemmer
    with _models_lock:
        if _stemmer is None:
            from Sastrawi.Stemmer.StemmerFactory import StemmerFactory

            _stemmer = StemmerFactory().create_stemmer()
    value = str(text).lower()
    value = re.sub(r"http\S+|www\S+", " ", value)
    value = re.sub(r"[^a-z0-9\s]", " ", value)
    value = re.sub(r"\s+", " ", value).strip()
    return _stemmer.stem(value)


# ---------------------------------------------------------------------------
# Aplikasi FastAPI
# ---------------------------------------------------------------------------


def warm_up() -> None:
    """Muat model di awal agar request pertama tidak lambat. Kegagalan hanya dicatat."""
    for name, action in (
        ("embedding RAG", retriever.warm_up),
        ("model rekomendasi", lambda: load_joblib("service", SERVICE_MODEL_PATH)),
        ("model sentimen", lambda: load_joblib("sentiment", SENTIMENT_MODEL_PATH)),
        ("stemmer Sastrawi", lambda: clean_indonesian_text("sepatu bersih")),
    ):
        try:
            action()
            log.info("Siap: %s", name)
        except Exception as error:  # noqa: BLE001
            log.warning("Gagal memuat %s: %r", name, error)


@asynccontextmanager
async def lifespan(_: FastAPI):
    if env("AI_SKIP_WARMUP") != "1":
        threading.Thread(target=warm_up, daemon=True).start()
    if not env("AI_CHAT_API_TOKEN"):
        log.warning("AI_CHAT_API_TOKEN belum diatur: semua endpoint POST akan menolak request.")
    if not env("GROQ_API_KEY"):
        log.warning("GROQ_API_KEY belum diatur: /chat akan membalas status 'fallback'.")
    yield


app = FastAPI(title="HeelToe AI API", version="3.0.0", lifespan=lifespan)


@app.get("/")
def health() -> dict[str, Any]:
    return {
        "status": "ok",
        "message": "HeelToe AI API aktif",
        "config": {
            "token_configured": bool(env("AI_CHAT_API_TOKEN")),
            "groq_configured": bool(env("GROQ_API_KEY")),
            "chat_model": CHAT_MODEL,
            "fallback_model": FALLBACK_MODEL,
            "embedding_model": EMBEDDING_MODEL,
            "service_model_found": SERVICE_MODEL_PATH.exists(),
            "sentiment_model_found": SENTIMENT_MODEL_PATH.exists(),
        },
    }


@app.post("/chat", response_model=ChatResponse, dependencies=[Depends(require_token)])
def chat(payload: ChatRequest) -> ChatResponse:
    return run_chatbot_logic(payload.message, payload.history, payload.business_context)


@app.post("/recommend", dependencies=[Depends(require_token)])
def recommend(payload: RecommendRequest) -> dict[str, Any]:
    cleaned = clean_text(payload.description)
    if not cleaned:
        raise HTTPException(status_code=400, detail="Deskripsi kondisi sepatu tidak boleh kosong")
    ranked = predict_ranked(load_joblib("service", SERVICE_MODEL_PATH), cleaned)
    service = apply_domain_rules(cleaned, ranked[0]["service"])
    confidence = next((r["probability"] for r in ranked if r["service"] == service), None)
    return {
        "description": payload.description,
        "recommended_service": service,
        "confidence": confidence,
        "top_recommendations": ranked[:3],
        "reason": recommendation_reason(payload.description, service),
        "source": "fastapi_ml",
    }


@app.post("/sentiment", dependencies=[Depends(require_token)])
def sentiment(payload: SentimentRequest) -> dict[str, Any]:
    raw = payload.text.strip()
    if not raw:
        raise HTTPException(status_code=400, detail="Teks ulasan tidak boleh kosong.")
    model = load_joblib("sentiment", SENTIMENT_MODEL_PATH)
    cleaned = clean_indonesian_text(raw)
    label = model.predict([cleaned])[0]
    confidence = None
    if hasattr(model, "predict_proba"):
        probs = model.predict_proba([cleaned])[0]
        confidence = round(float(probs[list(model.classes_).index(label)]), 4)
    return {"text": raw, "sentiment": str(label), "confidence": confidence}
