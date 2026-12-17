"""Match video sources: which link providers work, and downloading them with yt-dlp.

YouTube and login-gated platforms need extra server settings:
- YTDLP_COOKIES: path to a Netscape cookies.txt exported from a logged-in browser.
  One file can hold cookies for several sites (YouTube, Hudl, Veo club account...).
- YTDLP_PROXY: proxy URL (e.g. a residential proxy) for sites that block datacenter IPs.
"""

from __future__ import annotations

import ipaddress
import logging
import os
import re
import socket
import tempfile
from contextlib import contextmanager
from pathlib import Path
from typing import Optional
from urllib.parse import urlparse

MAX_HEIGHT = int(os.environ.get("MAX_VIDEO_HEIGHT", "720"))
MAX_SECONDS = int(os.environ.get("MAX_VIDEO_SECONDS", str(3 * 3600)))

log = logging.getLogger("match-analyzer.sources")

# status: "ok" works with a public/shared link; "cookies" needs YTDLP_COOKIES (and maybe a proxy);
# "export" has no public link support: export the clip (or share it via Drive/Dropbox) and use that.
PROVIDERS = [
    {"key": "veo", "name": "Veo", "hosts": ["veo.co"], "status": "ok",
     "note": "روابط المباريات العامة أو المشاركة. مباريات النادي الخاصة تحتاج ملف كوكيز من حساب Veo."},
    {"key": "youtube", "name": "YouTube", "hosts": ["youtube.com", "youtu.be"], "status": "cookies",
     "note": "يعمل، لكن يوتيوب يحظر سيرفرات الاستضافة كثيراً؛ يحتاج غالباً ملف كوكيز أو بروكسي."},
    {"key": "drive", "name": "Google Drive", "hosts": ["drive.google.com"], "status": "ok",
     "note": "شارك الملف بخيار \"أي شخص لديه الرابط\"."},
    {"key": "dropbox", "name": "Dropbox", "hosts": ["dropbox.com"], "status": "ok", "note": "رابط مشاركة عام."},
    {"key": "vimeo", "name": "Vimeo", "hosts": ["vimeo.com"], "status": "ok", "note": "فيديو عام أو غير مدرج."},
    {"key": "fb", "name": "Facebook / Instagram", "hosts": ["facebook.com", "fb.watch", "instagram.com"],
     "status": "ok", "note": "فيديو عام فقط."},
    {"key": "x", "name": "X / TikTok", "hosts": ["x.com", "twitter.com", "tiktok.com"], "status": "ok",
     "note": "فيديو عام فقط."},
    {"key": "streamable", "name": "Streamable", "hosts": ["streamable.com"], "status": "ok", "note": ""},
    {"key": "wyscout", "name": "Wyscout", "hosts": ["wyscout.com", "hudl.com/wyscout"], "status": "export",
     "note": "خلف تسجيل الدخول. صدّر المقطع وارفعه أو شاركه عبر Drive."},
    {"key": "hudl", "name": "Hudl", "hosts": ["hudl.com"], "status": "export",
     "note": "الفيديو خلف تسجيل الدخول. نزّل المقطع من Hudl وارفعه، أو شاركه عبر Google Drive أو Dropbox."},
    {"key": "trace", "name": "Trace", "hosts": ["traceup.com", "trace.com"], "status": "export",
     "note": "خلف تسجيل الدخول. نزّل المقطع وارفعه أو شاركه عبر Drive."},
    {"key": "pixellot", "name": "Pixellot", "hosts": ["pixellot.tv", "pixellot.com"], "status": "export",
     "note": "خلف تسجيل الدخول. نزّل المقطع وارفعه أو شاركه عبر Drive."},
    {"key": "spiideo", "name": "Spiideo", "hosts": ["spiideo.com", "spiideo.net"], "status": "export",
     "note": "خلف تسجيل الدخول. نزّل المقطع وارفعه أو شاركه عبر Drive."},
]

GENERIC = {"key": "other", "name": "رابط آخر", "status": "try",
           "note": "سنحاول قراءته (رابط MP4 أو M3U8 مباشر يعمل عادة)."}


def cookies_path() -> Optional[str]:
    p = os.environ.get("YTDLP_COOKIES", "")
    return p if p and Path(p).is_file() else None


def _cookie_lines() -> list[str]:
    """Valid Netscape cookie lines (7 tab-separated fields) from YTDLP_COOKIES.

    A file in another format (JSON export, spaces instead of tabs, empty) gives no
    lines, so downloads go ahead without cookies instead of failing for every link.
    """
    p = cookies_path()
    if not p:
        return []
    try:
        text = Path(p).read_text(encoding="utf-8", errors="replace").lstrip("\ufeff")
    except OSError:
        return []
    lines = []
    for line in text.splitlines():
        if not line.strip() or (line.startswith("#") and not line.startswith("#HttpOnly_")):
            continue
        if len(line.split("\t")) == 7:
            lines.append(line)
    if not lines:
        log.warning("YTDLP_COOKIES file %s is not a Netscape cookies.txt; ignoring it", p)
    return lines


def cookies_ok() -> bool:
    return bool(_cookie_lines())


def provider(url: str) -> dict:
    host = (urlparse(url).hostname or "").lower()
    full = host + urlparse(url).path.lower()
    for p in PROVIDERS:
        if any(full.startswith(h) or host == h or host.endswith("." + h) for h in p["hosts"]):
            return p
    return GENERIC


def providers_public() -> dict:
    return {"providers": [{k: p[k] for k in ("key", "name", "status", "note")} for p in PROVIDERS],
            "cookies": cookies_ok(), "proxy": bool(os.environ.get("YTDLP_PROXY"))}


@contextmanager
def _ydl(dest_dir: Optional[Path]):
    """yt-dlp writes the cookie jar back on exit, and the secret file is read-only,
    so each run gets its own writable copy, removed afterwards."""
    import yt_dlp

    opts = _opts(dest_dir)
    tmp = None
    lines = _cookie_lines()
    if lines:
        fd, tmp = tempfile.mkstemp(prefix="cookies-", suffix=".txt")
        with os.fdopen(fd, "w", encoding="utf-8") as f:
            f.write("# Netscape HTTP Cookie File\n" + "\n".join(lines) + "\n")
        opts["cookiefile"] = tmp
    try:
        with yt_dlp.YoutubeDL(opts) as ydl:
            yield ydl
    finally:
        if tmp:
            Path(tmp).unlink(missing_ok=True)


def _opts(dest_dir: Optional[Path]) -> dict:
    o = {
        "format": (f"best[ext=mp4][height<={MAX_HEIGHT}]/bestvideo[height<={MAX_HEIGHT}]+bestaudio"
                   f"/best[height<={MAX_HEIGHT}]/best"),
        "merge_output_format": "mp4",
        "noplaylist": True,
        "quiet": True,
        "no_warnings": True,
        "sleep_interval_requests": 1,
        "retries": 3,
    }
    if dest_dir:
        o["outtmpl"] = str(dest_dir / "video.%(ext)s")
    if os.environ.get("YTDLP_PROXY"):
        o["proxy"] = os.environ["YTDLP_PROXY"]
    return o


def friendly(url: str, err: Exception) -> str:
    """Turn a yt-dlp error into an Arabic explanation with the next step."""
    p = provider(url)
    m = str(err)
    low = m.lower()
    if p["status"] == "export":
        return f"{p['name']}: {p['note']}"
    if ("confirm you" in low and "bot" in low) or "sign in to confirm" in low:
        return ("يوتيوب حظر السيرفر وطلب تسجيل دخول. الحل: أضف ملف كوكيز من حساب يوتيوب (YTDLP_COOKIES) "
                "أو بروكسي (YTDLP_PROXY) في إعدادات السيرفر، أو نزّل الفيديو وارفعه.")
    if "private" in low:
        return "الفيديو خاص. اجعله عاماً أو غير مدرج، أو نزّله وارفعه."
    if any(k in low for k in ("login", "log in", "sign in", "401", "403", "forbidden", "members", "authentication")):
        extra = "" if cookies_ok() else " أضف ملف كوكيز من حسابك في إعدادات السيرفر، أو"
        return f"{p['name']} يطلب تسجيل دخول لهذا الفيديو.{extra} نزّل المقطع وارفعه."
    if "unsupported url" in low:
        return ("هذا الموقع غير مدعوم. نزّل المقطع وارفعه، أو شاركه عبر Google Drive أو Dropbox والصق رابط المشاركة.")
    if "404" in low or "not found" in low or "unavailable" in low:
        return "الرابط غير موجود أو الفيديو محذوف. تأكد من الرابط."
    if "geo" in low or "country" in low:
        return "الفيديو غير متاح في بلد السيرفر. جرّب بروكسي (YTDLP_PROXY) أو نزّله وارفعه."
    return f"تعذّر تنزيل الفيديو من {p['name']}: {re.sub(r'^ERROR: ', '', m)[:300]}"


class SourceError(RuntimeError):
    pass


def check_public(url: str) -> None:
    """Refuse links that point at the server's own network."""
    u = urlparse(url)
    if u.scheme not in ("http", "https") or not u.hostname:
        raise SourceError("الرابط يجب أن يبدأ بـ https://")
    try:
        addrs = {a[4][0] for a in socket.getaddrinfo(u.hostname, None)}
    except socket.gaierror as e:
        if os.environ.get("YTDLP_PROXY"):
            return  # the proxy resolves names itself
        raise SourceError("لم أجد هذا الموقع. تأكد من الرابط.") from e
    for a in addrs:
        ip = ipaddress.ip_address(a.split("%")[0])
        if not ip.is_global:
            raise SourceError("هذا الرابط يشير إلى عنوان داخلي وغير مسموح.")


def probe(url: str) -> dict:
    """Check a link without downloading: provider, title, duration."""
    p = provider(url)
    if p["status"] == "export":
        raise SourceError(friendly(url, RuntimeError("")))
    check_public(url)
    try:
        with _ydl(None) as ydl:
            info = ydl.extract_info(url, download=False)
    except Exception as e:
        raise SourceError(friendly(url, e)) from e
    if info.get("_type") == "playlist":
        raise SourceError("هذا رابط قائمة تشغيل. الصق رابط فيديو واحد.")
    dur = info.get("duration")
    if dur and dur > MAX_SECONDS:
        raise SourceError(f"الفيديو أطول من الحد المسموح ({MAX_SECONDS // 60} دقيقة).")
    return {"provider": p["name"], "title": info.get("title") or "", "duration": dur}


def download(url: str, dest_dir: Path) -> Path:
    p = provider(url)
    if p["status"] == "export":
        raise SourceError(friendly(url, RuntimeError("")))
    check_public(url)
    try:
        with _ydl(dest_dir) as ydl:
            info = ydl.extract_info(url, download=False)
            if info.get("_type") == "playlist":
                raise SourceError("هذا رابط قائمة تشغيل. الصق رابط فيديو واحد.")
            if (info.get("duration") or 0) > MAX_SECONDS:
                raise SourceError(f"الفيديو أطول من الحد المسموح ({MAX_SECONDS // 60} دقيقة).")
            info = ydl.process_ie_result(info, download=True)
            path = Path(ydl.prepare_filename(info))
    except SourceError:
        raise
    except Exception as e:
        raise SourceError(friendly(url, e)) from e
    if path.suffix != ".mp4" and path.with_suffix(".mp4").exists():
        path = path.with_suffix(".mp4")
    if not path.exists():
        found = sorted(dest_dir.glob("video.*"))
        if not found:
            raise SourceError("لم يتم تنزيل أي فيديو من الرابط.")
        path = found[0]
    return path
