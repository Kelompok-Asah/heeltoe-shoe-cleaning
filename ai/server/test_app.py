"""Tes server AI HeelToe. Jalankan dari root repo: python -m pytest ai/server -q

LLM Groq diganti tiruan (tidak perlu GROQ_API_KEY). Model scikit-learn dan embedding RAG
dimuat sungguhan, jadi tes pertama dapat mengunduh model embedding (~70 MB) sekali.
"""

import os
import sys
from pathlib import Path

import pytest

os.environ["AI_SKIP_WARMUP"] = "1"
sys.path.insert(0, str(Path(__file__).resolve().parent))

import app as server  # noqa: E402
from fastapi.testclient import TestClient  # noqa: E402

TOKEN = "test-token-heeltoe"
AUTH = {"Authorization": f"Bearer {TOKEN}"}

BUSINESS_CONTEXT = {
    "business_name": "HeelToe Shoe Cleaning",
    "address": "Jl. Contoh No. 1, Cilacap",
    "phone": "081234567890",
    "open_hours": "Senin-Sabtu 08.00-17.00",
    "delivery_fee": 12000,
    "services": [
        {"name": "Fast Clean", "description": "Cuci cepat bagian luar", "price": 33000, "duration_days": 1},
        {"name": "Reglue", "description": "Lem ulang sol lepas", "price": 77000, "duration_days": 5},
        {"name": "Premium Treatment", "description": "Bahan suede/nubuck/leather", "price": 88000, "duration_days": 4},
    ],
}


@pytest.fixture()
def client(monkeypatch):
    monkeypatch.setenv("AI_CHAT_API_TOKEN", TOKEN)
    with TestClient(server.app) as c:
        yield c


@pytest.fixture()
def fake_llm(monkeypatch):
    calls = []
    answer = {"value": {"intent": "service_info_price", "is_out_of_scope": False, "reply": "Fast Clean Rp33.000.", "suggested_actions": ["Booking"]}}

    def fake(messages):
        calls.append(messages)
        value = answer["value"]
        if isinstance(value, Exception):
            raise value
        return value

    monkeypatch.setattr(server, "ask_llm_json", fake)
    return calls, answer


# --- keamanan -----------------------------------------------------------------

def test_health_tanpa_token(client):
    res = client.get("/")
    assert res.status_code == 200
    assert res.json()["config"]["token_configured"] is True


@pytest.mark.parametrize("path,body", [
    ("/chat", {"message": "halo"}),
    ("/recommend", {"description": "sol sepatu lepas"}),
    ("/sentiment", {"text": "bagus"}),
])
def test_endpoint_wajib_token(client, path, body):
    assert client.post(path, json=body).status_code == 401
    assert client.post(path, json=body, headers={"Authorization": "Bearer salah"}).status_code == 401


def test_token_belum_diatur_menolak_request(monkeypatch):
    monkeypatch.delenv("AI_CHAT_API_TOKEN", raising=False)
    with TestClient(server.app) as c:
        res = c.post("/chat", json={"message": "halo"}, headers=AUTH)
    assert res.status_code == 503


# --- chatbot --------------------------------------------------------------------

def test_input_tidak_jelas_tanpa_memanggil_llm(client, fake_llm):
    calls, _ = fake_llm
    res = client.post("/chat", json={"message": "???"}, headers=AUTH)
    assert res.status_code == 200
    assert res.json()["status"] == "invalid_input"
    assert calls == []


def test_chat_memakai_business_context_dan_rag(client, fake_llm):
    calls, _ = fake_llm
    res = client.post("/chat", headers=AUTH, json={
        "message": "Sol sepatu saya lepas, layanan apa dan berapa harganya?",
        "history": [{"role": "user", "content": "halo"}, {"role": "assistant", "content": "Hai!"}],
        "business_context": BUSINESS_CONTEXT,
    })
    assert res.status_code == 200
    body = res.json()
    assert body == {"status": "ok", "intent": "service_info_price", "is_out_of_scope": False,
                    "reply": "Fast Clean Rp33.000.", "suggested_actions": ["Booking"]}

    messages = calls[0]
    system = messages[0]["content"]
    assert "Rp77.000" in system, "harga dari database harus masuk prompt"
    assert "Senin-Sabtu 08.00-17.00" in system
    assert "Cilacap dan sekitarnya" not in system, "data operasional contoh tidak boleh dipakai bila ada business_context"
    rag_part = system.split("(RAG):")[1]
    assert "Reglue" in rag_part, "RAG harus menemukan dokumen Reglue untuk sol lepas"
    assert [m["role"] for m in messages[1:]] == ["user", "assistant", "user"]


def test_chat_out_of_scope(client, fake_llm):
    _, answer = fake_llm
    answer["value"] = {"intent": "service_info_price", "is_out_of_scope": True, "reply": "Maaf, di luar topik.", "suggested_actions": []}
    body = client.post("/chat", json={"message": "resep nasi goreng"}, headers=AUTH).json()
    assert body["status"] == "out_of_scope"
    assert body["intent"] is None
    assert body["is_out_of_scope"] is True
    assert body["suggested_actions"], "harus ada saran default"


def test_chat_intent_tidak_dikenal_dibuang(client, fake_llm):
    _, answer = fake_llm
    answer["value"] = {"intent": "ngawur", "is_out_of_scope": False, "reply": "Halo **kak**\nada yang bisa dibantu?"}
    body = client.post("/chat", json={"message": "halo"}, headers=AUTH).json()
    assert body["intent"] is None
    assert body["reply"] == "Halo kak ada yang bisa dibantu?"


def test_chat_llm_gagal_memakai_fallback(client, fake_llm):
    _, answer = fake_llm
    answer["value"] = RuntimeError("rate limit")
    body = client.post("/chat", json={"message": "berapa harga deep clean?"}, headers=AUTH).json()
    assert body["status"] == "fallback"
    assert body["reply"]


def test_chat_tanpa_groq_key_fallback(client, monkeypatch):
    monkeypatch.delenv("GROQ_API_KEY", raising=False)
    monkeypatch.setattr(server, "_groq_client", None)
    body = client.post("/chat", json={"message": "berapa harga deep clean?"}, headers=AUTH).json()
    assert body["status"] == "fallback"


def test_ask_llm_pindah_ke_model_cadangan(monkeypatch):
    tried = []

    class Completions:
        def create(self, model, **_):
            tried.append(model)
            if model == server.CHAT_MODEL:
                raise RuntimeError("model_decommissioned")
            msg = type("M", (), {"content": '{"reply": "ok"}'})
            return type("C", (), {"choices": [type("Ch", (), {"message": msg})]})

    fake_client = type("G", (), {"chat": type("Chat", (), {"completions": Completions()})()})()
    monkeypatch.setattr(server, "groq_client", lambda: fake_client)
    assert server.ask_llm_json([{"role": "user", "content": "x"}]) == {"reply": "ok"}
    assert tried == [server.CHAT_MODEL, server.FALLBACK_MODEL]


# --- rekomendasi & sentimen (model asli) -----------------------------------------

def test_recommend(client, monkeypatch):
    monkeypatch.delenv("GROQ_API_KEY", raising=False)
    body = client.post("/recommend", json={"description": "sol sepatu saya lepas dan menganga"}, headers=AUTH).json()
    assert body["recommended_service"] == "Reglue"
    assert body["source"] == "fastapi_ml"
    assert len(body["top_recommendations"]) <= 3
    assert body["reason"]


def test_recommend_aturan_bahan_suede(client, monkeypatch):
    monkeypatch.delenv("GROQ_API_KEY", raising=False)
    body = client.post("/recommend", json={"description": "sepatu suede saya kotor kena debu"}, headers=AUTH).json()
    assert body["recommended_service"] == "Premium Treatment"


def test_recommend_beragam_tidak_selalu_sama(client, monkeypatch):
    # Regresi: input DataFrame membuat pipeline TF-IDF selalu menjawab layanan yang sama.
    monkeypatch.delenv("GROQ_API_KEY", raising=False)
    answers = {
        client.post("/recommend", json={"description": d}, headers=AUTH).json()["recommended_service"]
        for d in ["sol sepatu lepas", "midsole sepatu menguning", "sepatu anak sd kotor", "sepatu kotor luar dalam dan bau"]
    }
    assert len(answers) >= 3, answers


def test_sentiment(client):
    # Kontrak respons saja: model sentimen tim dilatih dengan 20 kalimat sehingga akurasinya belum bisa diandalkan.
    body = client.post("/sentiment", json={"text": "Pelayanannya sangat bagus, sepatu jadi bersih dan wangi"}, headers=AUTH).json()
    assert body["sentiment"] in {"Positif", "Negatif"}
    assert 0 <= body["confidence"] <= 1
    assert client.post("/sentiment", json={"text": "   "}, headers=AUTH).status_code == 400
