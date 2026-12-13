# Backend image: FastAPI API, Celery worker and Celery beat all run from this image
# (docker-compose.yml chooses the command).
#
# Layer order matters: dependencies and the OCR models change rarely and are slow to
# fetch, so they come first; application code is copied last and rebuilds in seconds.
FROM python:3.13-slim

ENV PYTHONDONTWRITEBYTECODE=1 \
    PYTHONUNBUFFERED=1 \
    PIP_NO_CACHE_DIR=1 \
    PIP_DISABLE_PIP_VERSION_CHECK=1 \
    HOME=/home/app

# Shared libraries needed by OpenCV / PaddleOCR / PyMuPDF wheels.
RUN apt-get update \
 && apt-get install -y --no-install-recommends libgl1 libglib2.0-0 libgomp1 curl \
 && rm -rf /var/lib/apt/lists/*

RUN useradd --create-home --home-dir /home/app --uid 10001 app \
 && mkdir -p /app /data/uploads /data/vector_store /data/scanner_intake \
 && chown -R app:app /app /data /home/app
WORKDIR /app

COPY requirements.txt .
RUN pip install -r requirements.txt

USER app

# Download the PaddleOCR models at build time (same constructor arguments as
# app/services/text_extraction_service.py) so the first scanned document does not
# stall on a model download, and the image works without internet access.
RUN FLAGS_use_mkldnn=0 FLAGS_enable_pir_api=0 python -c "from paddleocr import PaddleOCR; PaddleOCR(use_angle_cls=True, lang='en', enable_mkldnn=False)" \
 && ls ~/.paddlex/official_models

COPY --chown=app:app . .
RUN chmod +x /app/docker-entrypoint.sh

# Persistent state lives on volumes mounted at /data (see docker-compose.yml).
# PYTHONPATH: spawned subprocesses (the per-page OCR worker) must be able to import
# `app`; they do not inherit the import path Celery/uvicorn set up for themselves.
ENV PYTHONPATH=/app \
    UPLOAD_DIR=/data/uploads \
    VECTOR_STORE_DIR=/data/vector_store \
    WATCHED_FOLDER_PATH=/data/scanner_intake

EXPOSE 8000
ENTRYPOINT ["/app/docker-entrypoint.sh"]
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--proxy-headers", "--forwarded-allow-ips", "*"]
