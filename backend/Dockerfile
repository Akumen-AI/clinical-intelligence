# Backend image: FastAPI API, Celery worker and Celery beat all run from this image
# (docker-compose.yml chooses the command).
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

WORKDIR /app

COPY requirements.txt .
RUN pip install -r requirements.txt

COPY . .

RUN useradd --create-home --home-dir /home/app --uid 10001 app \
 && mkdir -p /data/uploads /data/vector_store /data/scanner_intake \
 && chown -R app:app /app /data /home/app \
 && chmod +x /app/docker-entrypoint.sh
USER app

# Persistent state lives on volumes mounted at /data (see docker-compose.yml).
ENV UPLOAD_DIR=/data/uploads \
    VECTOR_STORE_DIR=/data/vector_store \
    WATCHED_FOLDER_PATH=/data/scanner_intake

EXPOSE 8000
ENTRYPOINT ["/app/docker-entrypoint.sh"]
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--proxy-headers", "--forwarded-allow-ips", "*"]
