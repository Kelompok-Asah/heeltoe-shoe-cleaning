"""
HeelToe Shoe Cleaning - FastAPI Service Recommendation Server
=============================================================
Standalone FastAPI server for the trained scikit-learn service recommender.
Supports both the ColumnTransformer pipeline (from ml/train_service_recommender.py)
and the legacy TF-IDF pipeline (heeltoe_service_classifier.joblib).

Run locally:
    uvicorn ai.api_server:app --host 0.0.0.0 --port 8000
"""

from __future__ import annotations

import os
import re
from pathlib import Path
from typing import Any

import joblib
import pandas as pd
from fastapi import FastAPI, Header, HTTPException
from fastapi.middleware.cors import CORSMiddleware
from pydantic import BaseModel, Field

ROOT_DIR = Path(__file__).resolve().parent.parent
DEFAULT_MODEL_PATH = ROOT_DIR / "heeltoe_service_classifier.joblib"

WEB_SERVICES: dict[str, dict[str, int]] = {
    "Fast Clean": {"estimated_duration_days": 1, "price": 30000},
    "Deep Clean": {"estimated_duration_days": 3, "price": 55000},
    "Premium Treatment": {"estimated_duration_days": 4, "price": 85000},
    "Unyellowing": {"estimated_duration_days": 4, "price": 65000},
    "Repaint": {"estimated_duration_days": 7, "price": 150000},
    "Reglue": {"estimated_duration_days": 5, "price": 75000},
    "Water Repellent": {"estimated_duration_days": 1, "price": 25000},
    "Kids Shoes Clean": {"estimated_duration_days": 2, "price": 25000},
}


def clean_text(text: str) -> str:
    value = str(text or "").lower().strip()
    value = re.sub(r"\(kasus\s*#\d+\)", "", value)
    value = re.sub(r"[^a-z0-9\s\-]", " ", value)
    value = re.sub(r"\s+", " ", value).strip()
    return value


def load_model():
    model_path = Path(os.getenv("AI_MODEL_PATH", str(DEFAULT_MODEL_PATH)))
    if not model_path.exists():
        raise FileNotFoundError(f"Model artifact not found at {model_path}")
    return joblib.load(model_path)


app = FastAPI(title="HeelToe AI Recommendation API", version="2.0.0")
app.add_middleware(
    CORSMiddleware,
    allow_origins=["*"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

_MODEL: Any = None


def get_model():
    global _MODEL
    if _MODEL is None:
        _MODEL = load_model()
    return _MODEL


class RecommendRequest(BaseModel):
    description: str = Field(..., min_length=3, max_length=500)


def predict_service(model: Any, cleaned: str) -> tuple[str, float, list[dict[str, Any]]]:
    """Predict service + probabilities for either DataFrame or list-based pipelines.

    The 1D text input is tried first: the legacy TF-IDF pipeline also accepts a DataFrame,
    but then vectorizes the column name instead of the description and always returns the
    same service. ColumnTransformer pipelines reject the list and fall through to the DataFrame.
    """
    try:
        X_in: Any = [cleaned]
        if hasattr(model, "predict_proba"):
            probs = model.predict_proba(X_in)[0]
            classes = list(model.classes_)
        else:
            pred = str(model.predict(X_in)[0])
            return pred, 1.0, [{"service": pred, "probability": 1.0}]
    except Exception:
        # Pipeline from ml/train_service_recommender.py expects a DataFrame
        X_in = pd.DataFrame({"description_clean": [cleaned]})
        if hasattr(model, "predict_proba"):
            probs = model.predict_proba(X_in)[0]
            classes = list(model.classes_)
        else:
            pred = str(model.predict(X_in)[0])
            return pred, 1.0, [{"service": pred, "probability": 1.0}]

    ranked = sorted(
        (
            {"service": str(cls), "probability": round(float(prob), 4)}
            for cls, prob in zip(classes, probs)
        ),
        key=lambda item: item["probability"],
        reverse=True,
    )
    top = ranked[0]
    return top["service"], top["probability"], ranked[:3]


@app.get("/")
def health() -> dict[str, str]:
    return {"status": "ok", "message": "HeelToe AI Recommendation API aktif"}


@app.post("/recommend")
def recommend(
    req: RecommendRequest,
    authorization: str | None = Header(default=None),
) -> dict[str, Any]:
    expected_token = os.getenv("AI_CHAT_API_TOKEN", "").strip()
    if expected_token:
        if authorization != f"Bearer {expected_token}":
            raise HTTPException(status_code=401, detail="Unauthorized")

    cleaned = clean_text(req.description)
    if not cleaned:
        raise HTTPException(status_code=400, detail="Deskripsi kondisi sepatu tidak boleh kosong")

    model = get_model()
    service_name, confidence, top_3 = predict_service(model, cleaned)
    info = WEB_SERVICES.get(service_name, {"estimated_duration_days": 3, "price": 55000})

    return {
        "description": req.description,
        "recommended_service": service_name,
        "confidence": confidence,
        "top_recommendations": top_3,
        "estimated_duration_days": info["estimated_duration_days"],
        "price": info["price"],
        "reason": (
            f"Berdasarkan deskripsi kondisi sepatu Anda, paket {service_name} "
            f"paling sesuai (estimasi {info['estimated_duration_days']} hari)."
        ),
        "source": "fastapi_ml",
    }
