FROM python:3.12-slim
RUN apt-get update && apt-get install -y --no-install-recommends ffmpeg && rm -rf /var/lib/apt/lists/*
# yt-dlp needs a JavaScript runtime (Deno) to read YouTube's full format list.
COPY --from=denoland/deno:bin /deno /usr/local/bin/deno
WORKDIR /srv
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY app ./app
ENV DATA_DIR=/data PORT=8000 XDG_CACHE_HOME=/tmp/.cache
VOLUME /data
EXPOSE 8000
# Sites change often: refresh yt-dlp on every start, then serve.
CMD ["sh", "-c", "pip install -q --no-cache-dir -U 'yt-dlp[default]' || true; exec uvicorn app.main:app --host 0.0.0.0 --port ${PORT}"]
