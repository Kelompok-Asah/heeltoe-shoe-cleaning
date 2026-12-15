"""
Ekspor model rekomendasi layanan (heeltoe_service_classifier.joblib) ke JSON
agar bisa dijalankan di backend JavaScript (Node.js & Cloudflare Workers) tanpa Python.

Model aslinya adalah Pipeline scikit-learn: TfidfVectorizer(word, ngram 1-2) + LinearSVC.
Keduanya linear, sehingga cukup menyimpan kosakata, bobot IDF, koefisien, dan intercept.
Inferensi JavaScript-nya ada di src/lib/ai/service-model.js.

Jalankan ulang setiap kali tim AI melatih ulang model (dari root repo):
    python ai/export_service_model.py
    npm test        # tes paritas memastikan hasil JS sama dengan scikit-learn
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

import joblib

REPO_ROOT = Path(__file__).resolve().parent.parent
SOURCE = REPO_ROOT / "heeltoe_service_classifier.joblib"
TARGET = REPO_ROOT / "src" / "lib" / "ai" / "service-model.json"
# Kalimat uji paritas: hasil decision_function scikit-learn ikut disimpan,
# lalu test/ai-service-model.test.js memastikan versi JavaScript menghasilkan angka yang sama.
PARITY_SAMPLES = [
    "sol sepatu bagian depan lepas dan mangap butuh lem ulang",
    "midsole sepatu karet menguning parah akibat oksidasi",
    "sepatu bahan suede dan kulit asli takut rusak",
    "sepatu anak sekolah sd kotor butuh dicuci lembut",
    "warna sepatu pudar dan belang ingin cat ulang",
    "mau lapisan anti air agar tidak tembus hujan",
    "sepatu kotor kena lumpur dan bau apek",
    "besok mau dipakai, cuma debu tipis",
]


def main() -> int:
    pipeline = joblib.load(SOURCE)
    steps = dict(pipeline.steps)
    tfidf, clf = steps.get("tfidf"), steps.get("clf")
    if tfidf is None or clf is None:
        print("Pipeline tidak berisi langkah 'tfidf' dan 'clf'.", file=sys.stderr)
        return 1

    params = tfidf.get_params()
    expected = {"analyzer": "word", "lowercase": True, "norm": "l2", "use_idf": True,
                "binary": False, "stop_words": None, "token_pattern": r"(?u)\b\w\w+\b"}
    mismatched = {k: params[k] for k, v in expected.items() if params[k] != v}
    if mismatched:
        # Inferensi JS hanya meniru konfigurasi di atas; konfigurasi lain perlu kode baru.
        print(f"Konfigurasi TF-IDF tidak didukung: {mismatched}", file=sys.stderr)
        return 1

    vocabulary = {term: int(idx) for term, idx in sorted(tfidf.vocabulary_.items(), key=lambda kv: kv[1])}
    model = {
        "format": "heeltoe-tfidf-linear-v1",
        "source": SOURCE.name,
        "classes": [str(c) for c in clf.classes_],
        "ngram_range": list(params["ngram_range"]),
        "sublinear_tf": bool(params["sublinear_tf"]),
        "vocabulary": vocabulary,
        "idf": [round(float(v), 6) for v in tfidf.idf_],
        "coef": [[round(float(v), 6) for v in row] for row in clf.coef_],
        "intercept": [round(float(v), 6) for v in clf.intercept_],
        "parity": [
            {"text": text, "decision": [round(float(v), 6) for v in pipeline.decision_function([text])[0]]}
            for text in PARITY_SAMPLES
        ],
    }
    TARGET.parent.mkdir(parents=True, exist_ok=True)
    TARGET.write_text(json.dumps(model, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    print(f"OK: {TARGET.relative_to(REPO_ROOT)} ({TARGET.stat().st_size / 1024:.0f} KB, "
          f"{len(vocabulary)} fitur, {len(model['classes'])} kelas)")
    return 0


if __name__ == "__main__":
    sys.exit(main())
