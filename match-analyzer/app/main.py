"""Match analyzer web server: accepts a match link or an uploaded clip and logs timestamped analysis notes."""

from __future__ import annotations

import base64
import re
import json
import os
import secrets
import shutil
import threading
import uuid
from pathlib import Path
from typing import Optional

from fastapi import FastAPI, File, Form, HTTPException, Request, UploadFile
from fastapi.responses import FileResponse, JSONResponse, Response
from pydantic import BaseModel

from . import analyzer as az
from . import sources

DATA = Path(os.environ.get("DATA_DIR", "./data")).resolve()
DATA.mkdir(parents=True, exist_ok=True)
PASSWORD = os.environ.get("APP_PASSWORD", "")
STATIC = Path(__file__).parent / "static"

app = FastAPI(title="Match Analyzer")
_lock = threading.RLock()
_stop: dict[str, threading.Event] = {}


@app.on_event("startup")
def _recover() -> None:
    """Jobs cut off by a restart are marked as stopped, keeping their notes."""
    for p in DATA.glob("*/job.json"):
        j = json.loads(p.read_text())
        if j.get("status") not in ("done", "error"):
            j["status"] = "done" if j.get("notes") else "error"
            j["message"] = "توقف التحليل بسبب إعادة تشغيل السيرفر."
            p.write_text(json.dumps(j, ensure_ascii=False))


# ---------- optional password (HTTP Basic, any username) ----------

@app.middleware("http")
async def auth(request: Request, call_next):
    if PASSWORD and request.url.path != "/health":
        h = request.headers.get("authorization", "")
        ok = False
        if h.startswith("Basic "):
            try:
                ok = secrets.compare_digest(base64.b64decode(h[6:]).decode().split(":", 1)[1], PASSWORD)
            except Exception:
                ok = False
        if not ok:
            return Response(status_code=401, headers={"WWW-Authenticate": 'Basic realm="match-analyzer"'})
    return await call_next(request)


# ---------- job storage ----------

def jdir(jid: str) -> Path:
    if not jid.isalnum():
        raise HTTPException(404)
    return DATA / jid


def load(jid: str) -> dict:
    p = jdir(jid) / "job.json"
    if not p.exists():
        raise HTTPException(404, "التحليل غير موجود")
    return json.loads(p.read_text())


def save(job: dict) -> None:
    with _lock:
        p = jdir(job["id"]) / "job.json"
        tmp = p.with_suffix(".tmp")
        tmp.write_text(json.dumps(job, ensure_ascii=False))
        tmp.replace(p)


def update(jid: str, **kw) -> dict:
    with _lock:
        job = load(jid)  # raises if the job was deleted meanwhile
        job.update(kw)
        save(job)
        return job


def add_notes(jid: str, new: list, **kw) -> dict:
    """Append notes under the lock so concurrent writers never drop each other's changes."""
    with _lock:
        job = load(jid)
        job["notes"] = sorted(job["notes"] + new, key=lambda n: n["sec"])
        job.update(kw)
        save(job)
        return job


def parse_t(v: str) -> Optional[float]:
    v = (v or "").strip()
    if not v:
        return None
    try:
        parts = [float(x) for x in v.split(":")]
    except ValueError:
        return None
    s = 0.0
    for x in parts:
        s = s * 60 + x
    return s


# ---------- pipeline ----------

def run(jid: str) -> None:
    stop = _stop.setdefault(jid, threading.Event())
    d = jdir(jid)
    try:
        job = load(jid)
        if not job.get("video"):
            update(jid, status="downloading", message="أنزّل الفيديو من الرابط...")
            src = sources.download(job["url"], d)
        else:
            src = d / job["video"]
        update(jid, status="preparing", message="أجهّز الفيديو...")
        play = az.ensure_browser_mp4(src)
        if play != src and src.exists():
            src.unlink()
        dur = az.duration(play)
        job = update(jid, video=play.name, duration=dur)

        ctx = az.Context(**job["context"])
        a = min(max(job.get("start") or 0, 0), dur)
        b = job.get("end") or dur
        b = min(max(b, a), dur)
        step = max(1.0, float(job.get("every") or 2))
        times = []
        t = a
        while t < b:
            times.append(t)
            t += step
        batches = [times[i:i + az.BATCH] for i in range(0, len(times), az.BATCH)]
        update(jid, status="analyzing", total=len(batches), done=0)

        for i, part in enumerate(batches):
            if stop.is_set():
                break
            update(jid, message=f"أشاهد {az.fmt(part[0])} حتى {az.fmt(part[-1])} (دفعة {i + 1} من {len(batches)})")
            frames = [az.frame(play, x) for x in part]
            prev = "\n".join(f"{az.fmt(n['sec'])} {n['title']}" for n in load(jid)["notes"][-3:])
            errors = load(jid).get("errors", [])
            try:
                new = az.analyze_batch(ctx, part, frames, prev)
            except Exception as e:  # keep going with the next batch, but record why
                new = []
                errors = errors + [f"{az.fmt(part[0])}: {e}"]
            add_notes(jid, new, done=i + 1, errors=errors)

        job = load(jid)
        failed, total = len(job.get("errors", [])), job["total"]
        if stop.is_set():
            update(jid, status="done", message="توقف التحليل.")
        elif total and failed == total:
            update(jid, status="error", message=f"فشلت كل دفعات التحليل. أول خطأ: {job['errors'][0]}")
        elif failed:
            update(jid, status="done", message=f"انتهى التحليل: {len(job['notes'])} ملاحظة. "
                                               f"تعذّر تحليل {failed} من {total} دفعة: {job['errors'][0]}")
        else:
            update(jid, status="done", message=f"انتهى التحليل: {len(job['notes'])} ملاحظة.")
    except HTTPException:
        pass  # job deleted while running
    except sources.SourceError as e:
        try:
            update(jid, status="error", message=str(e))
        except HTTPException:
            pass
    except Exception as e:
        try:
            update(jid, status="error", message=f"تعذّر التحليل: {e}")
        except HTTPException:
            pass
    finally:
        _stop.pop(jid, None)


# ---------- API ----------

@app.get("/health")
def health():
    return {"ok": True}


@app.get("/api/sources")
def list_sources():
    return sources.providers_public()


class ProbeBody(BaseModel):
    url: str


@app.post("/api/probe")
def probe(body: ProbeBody):
    url = body.url.strip()
    if not re.match(r"^https?://", url):
        raise HTTPException(400, "الرابط يجب أن يبدأ بـ https://")
    try:
        return sources.probe(url)
    except sources.SourceError as e:
        raise HTTPException(422, str(e))


@app.post("/api/jobs")
async def create(
    url: str = Form(""),
    file: Optional[UploadFile] = File(None),
    home: str = Form(""), away: str = Form(""), focus_team: str = Form("both"),
    focus: str = Form("كل مراحل اللعب"), extra: str = Form(""),
    every: float = Form(2), start: str = Form(""), end: str = Form(""),
):
    if not url.strip() and not (file and file.filename):
        raise HTTPException(400, "أرسل رابطاً أو ملف فيديو")
    if url.strip() and not re.match(r"^https?://", url.strip()):
        raise HTTPException(400, "الرابط يجب أن يبدأ بـ https://")
    jid = uuid.uuid4().hex[:12]
    d = jdir(jid)
    d.mkdir(parents=True)
    video = None
    if file and file.filename:
        ext = Path(file.filename).suffix.lower() or ".mp4"
        if ext not in {".mp4", ".mov", ".webm", ".mkv", ".m4v", ".avi"}:
            shutil.rmtree(d)
            raise HTTPException(400, "صيغة الملف غير مدعومة")
        video = "upload" + ext
        with open(d / video, "wb") as f:
            shutil.copyfileobj(file.file, f, 1024 * 1024)
    job = {
        "id": jid, "url": url.strip(), "name": (file.filename if video else url.strip()),
        "video": video, "status": "queued", "message": "في الانتظار...", "notes": [], "report": "",
        "context": az.Context(home=home, away=away, focus_team=focus_team, focus=focus, extra=extra).model_dump(),
        "every": every, "start": parse_t(start), "end": parse_t(end), "total": 0, "done": 0,
    }
    save(job)
    threading.Thread(target=run, args=(jid,), daemon=True).start()
    return {"id": jid}


@app.get("/api/jobs")
def list_jobs():
    out = []
    for p in sorted(DATA.glob("*/job.json"), key=lambda p: p.stat().st_mtime, reverse=True)[:50]:
        j = json.loads(p.read_text())
        out.append({k: j.get(k) for k in ("id", "name", "status", "context")} | {"count": len(j["notes"])})
    return out


@app.get("/api/jobs/{jid}")
def get_job(jid: str):
    return load(jid)


@app.post("/api/jobs/{jid}/stop")
def stop_job(jid: str):
    ev = _stop.get(jid)
    if ev:
        ev.set()
    return {"ok": True}


@app.delete("/api/jobs/{jid}")
def delete_job(jid: str):
    load(jid)
    ev = _stop.get(jid)
    if ev:
        ev.set()
    shutil.rmtree(jdir(jid), ignore_errors=True)
    return {"ok": True}


@app.get("/api/jobs/{jid}/video")
def video(jid: str):
    job = load(jid)
    if not job.get("video") or job["status"] in ("queued", "downloading", "preparing"):
        raise HTTPException(404)
    return FileResponse(jdir(jid) / job["video"], media_type="video/mp4")


class AskBody(BaseModel):
    t: float
    q: str


@app.post("/api/jobs/{jid}/ask")
def ask(jid: str, body: AskBody):
    job = load(jid)
    if not job.get("duration"):
        raise HTTPException(409, "الفيديو لم يجهز بعد")
    path = jdir(jid) / job["video"]
    times = [x for x in (body.t - 3, body.t - 1.5, body.t, body.t + 1.5, body.t + 3) if 0 <= x < job["duration"]]
    frames = [az.frame(path, x) for x in times]
    try:
        note = az.ask(az.Context(**job["context"]), times, frames, body.q.strip()[:500])
    except Exception as e:
        raise HTTPException(502, f"تعذّرت الإجابة: {e}")
    note["sec"] = body.t
    add_notes(jid, [note])
    return note


@app.post("/api/jobs/{jid}/report")
def make_report(jid: str):
    job = load(jid)
    if not job["notes"]:
        raise HTTPException(409, "لا توجد ملاحظات بعد")
    try:
        text = az.report(az.Context(**job["context"]), job["notes"])
    except Exception as e:
        raise HTTPException(502, f"تعذّرت كتابة التقرير: {e}")
    update(jid, report=text)
    return {"report": text}


@app.get("/")
def index():
    return FileResponse(STATIC / "index.html")


@app.exception_handler(HTTPException)
async def http_err(_, exc: HTTPException):
    return JSONResponse({"error": exc.detail}, status_code=exc.status_code)
