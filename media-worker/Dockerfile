# Build with only media-worker/ as the Docker context.
FROM python:3.12-slim-trixie
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /opt/diary
RUN apt-get update && apt-get install --no-install-recommends -y ffmpeg ca-certificates \
    && rm -rf /var/lib/apt/lists/* \
    && groupadd --system media && useradd --system --gid media --no-create-home media
COPY requirements.txt ./
RUN python -m pip install --no-cache-dir --disable-pip-version-check -r requirements.txt
COPY worker.py transcode.py storage.py ./
USER media
ENTRYPOINT ["python", "worker.py"]
