# Image server AI HeelToe untuk Docker / Render (build context dari root repo).
FROM python:3.12-slim

# Menjalankan container sebagai user dengan UID 1000.
RUN useradd -m -u 1000 user
USER user

ENV HOME=/home/user \
    PATH=/home/user/.local/bin:$PATH \
    PYTHONUNBUFFERED=1 \
    FASTEMBED_CACHE_PATH=/home/user/fastembed-cache

WORKDIR /home/user/app

# Install dependensi Python dari folder ai/server
COPY --chown=user ai/server/requirements.txt ./requirements.txt
RUN pip install --no-cache-dir --user -r requirements.txt

# Unduh model embedding saat build agar request pertama tidak menunggu unduhan.
ARG EMBEDDING_MODEL=BAAI/bge-small-en-v1.5
RUN python -c "from fastembed import TextEmbedding; TextEmbedding(model_name='${EMBEDDING_MODEL}', cache_dir='${FASTEMBED_CACHE_PATH}')"

# Salin kode server FastAPI dan model .joblib yang dibutuhkan
COPY --chown=user ai/server/app.py ./app.py
COPY --chown=user heeltoe_service_classifier.joblib ./heeltoe_service_classifier.joblib
COPY --chown=user ai/heeltoe_sentiment_classifier.joblib ./heeltoe_sentiment_classifier.joblib

EXPOSE 7860

CMD ["sh", "-c", "uvicorn app:app --host 0.0.0.0 --port ${PORT:-7860}"]
