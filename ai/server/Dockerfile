# Image server AI HeelToe (opsional; production memakai AI bawaan backend).
# Build context = folder ai/server, yang harus berisi app.py, requirements.txt, dan kedua model:
#   heeltoe_service_classifier.joblib, heeltoe_sentiment_classifier.joblib
# Bisa dipakai di host Docker mana pun (Cloud Run, Render, Hugging Face Spaces).
FROM python:3.12-slim

# User non-root UID 1000 (juga syarat Hugging Face Spaces).
RUN useradd -m -u 1000 user
USER user
ENV HOME=/home/user \
    PATH=/home/user/.local/bin:$PATH \
    PYTHONUNBUFFERED=1 \
    FASTEMBED_CACHE_PATH=/home/user/fastembed-cache
WORKDIR /home/user/app

COPY --chown=user requirements.txt .
RUN pip install --no-cache-dir --user -r requirements.txt

# Unduh model embedding saat build agar request pertama tidak menunggu unduhan.
ARG EMBEDDING_MODEL=BAAI/bge-small-en-v1.5
RUN python -c "from fastembed import TextEmbedding; TextEmbedding(model_name='${EMBEDDING_MODEL}', cache_dir='${FASTEMBED_CACHE_PATH}')"

COPY --chown=user . .

EXPOSE 7860
CMD ["sh", "-c", "uvicorn app:app --host 0.0.0.0 --port ${PORT:-7860}"]
