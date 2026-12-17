"""Video download, frame extraction and Claude analysis for match clips."""

from __future__ import annotations

import base64
import json
import os
import subprocess
from pathlib import Path
from typing import List, Literal, Optional, Tuple

import anthropic
from pydantic import BaseModel

MODEL = os.environ.get("CLAUDE_MODEL", "claude-opus-5-5")
# $ per million tokens, for the cost estimate saved with each analysis (Claude Opus 5.5 list price).
PRICE_IN = float(os.environ.get("PRICE_INPUT_PER_MTOK", "4"))
PRICE_OUT = float(os.environ.get("PRICE_OUTPUT_PER_MTOK", "20"))
# Uploads already in H.264 MP4 up to this height are played as they are, without re-encoding
# (re-encoding a full match on half a CPU takes hours).
PLAY_MAX_HEIGHT = int(os.environ.get("PLAY_MAX_HEIGHT", "1080"))
EFFORT = os.environ.get("CLAUDE_EFFORT", "high")
FRAME_WIDTH = 768
BATCH = 8
from .sources import MAX_HEIGHT

PHASES = ["بناء اللعب", "هجوم", "تحول هجومي", "دفاع منظم", "ضغط", "تحول دفاعي", "كرة ثابتة"]

ROLE = """أنت محلل أداء كرة قدم محترف تعمل مع جهاز فني. تكتب بالعربية الفصحى البسيطة وبمصطلحات المدربين \
(الكتلة، الخطوط، المساحة بين الخطوط، الضغط العكسي، الحمل الزائد على الطرف، الرجل الثالث، التغطية، الارتداد...).
قواعد صارمة:
- اكتب فقط ما تراه في الصور. إذا لم تكن متأكداً قل ذلك وخفّض الثقة.
- لا تخترع أسماء لاعبين؛ استخدم المركز ولون القميص والرقم إن كان ظاهراً.
- تجاهل اللقطات المعادة والقريبة والجمهور والإعلانات، إلا لتأكيد حالة.
- الحالة الواحدة قد تمتد على عدة صور: سجّلها مرة واحدة بوقت بدايتها.
- كل ملاحظة يجب أن تفيد مدرباً: ماذا حدث، لماذا يهم تكتيكياً، وما القرار أو التعديل الأفضل."""


class Note(BaseModel):
    image: int  # 1-based index of the frame where the situation starts
    phase: str
    team: str
    title: str
    what: str
    why: str
    coach: str
    rating: Literal["pos", "neg", "neu"]
    confidence: Literal["عالية", "متوسطة", "منخفضة"]


class BatchResult(BaseModel):
    notes: List[Note]


class Context(BaseModel):
    home: str = ""
    away: str = ""
    focus_team: str = "both"
    focus: str = "كل مراحل اللعب"
    extra: str = ""

    def text(self) -> str:
        h = self.home or "الفريق الأول"
        a = self.away or "الفريق الثاني"
        ft = {"both": "الفريقين", "home": h, "away": a}.get(self.focus_team, "الفريقين")
        s = f"الفريقان: {h} ضد {a}.\nالتحليل من منظور: {ft}.\nالتركيز: {self.focus}."
        if self.extra.strip():
            s += f"\nمعلومات من المدرب: {self.extra.strip()}"
        return s


def fmt(sec: float) -> str:
    s = max(0, round(sec))
    h, m, x = s // 3600, s % 3600 // 60, s % 60
    return f"{h}:{m:02d}:{x:02d}" if h else f"{m}:{x:02d}"


# ---------- video ----------

def ensure_browser_mp4(src: Path) -> Path:
    """Make a file every browser can play, doing as little work as possible.

    H.264 up to PLAY_MAX_HEIGHT: kept as is (MP4) or repackaged in seconds (MOV/MKV).
    Anything else: re-encoded to H.264 at most MAX_HEIGHT.
    """
    probe = subprocess.run(
        ["ffprobe", "-v", "error", "-select_streams", "v:0", "-show_entries",
         "stream=codec_name,height", "-of", "json", str(src)],
        capture_output=True, text=True, check=True)
    st = json.loads(probe.stdout)["streams"][0]
    h264 = st.get("codec_name") == "h264" and int(st.get("height", 0)) <= max(PLAY_MAX_HEIGHT, MAX_HEIGHT)
    if h264 and src.suffix in (".mp4", ".m4v"):
        return src
    out = src.with_name("play.mp4")
    if h264:
        r = subprocess.run(
            ["ffmpeg", "-y", "-loglevel", "error", "-i", str(src), "-map", "0:v:0", "-map", "0:a:0?",
             "-c:v", "copy", "-c:a", "aac", "-movflags", "+faststart", str(out)])
        if r.returncode == 0:
            return out
    subprocess.run(
        ["ffmpeg", "-y", "-loglevel", "error", "-i", str(src), "-vf", f"scale=-2:'min({MAX_HEIGHT},ih)'",
         "-c:v", "libx264", "-preset", "veryfast", "-crf", "26", "-c:a", "aac", "-movflags", "+faststart", str(out)],
        check=True)
    return out


def duration(path: Path) -> float:
    r = subprocess.run(
        ["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "default=nw=1:nk=1", str(path)],
        capture_output=True, text=True, check=True)
    return float(r.stdout.strip())


def frame(path: Path, t: float) -> bytes:
    r = subprocess.run(
        ["ffmpeg", "-loglevel", "error", "-ss", f"{t:.2f}", "-i", str(path), "-frames:v", "1",
         "-vf", f"scale={FRAME_WIDTH}:-2", "-q:v", "4", "-f", "image2pipe", "-vcodec", "mjpeg", "-"],
        capture_output=True, check=True)
    return r.stdout


# ---------- Claude ----------

_client: Optional[anthropic.Anthropic] = None


def client() -> anthropic.Anthropic:
    global _client
    if _client is None:
        _client = anthropic.Anthropic()
    return _client


def _images(frames: List[bytes]) -> list:
    return [{"type": "image", "source": {"type": "base64", "media_type": "image/jpeg",
                                         "data": base64.standard_b64encode(b).decode()}} for b in frames]


def _usage(u) -> dict:
    i = (u.input_tokens or 0) + (getattr(u, "cache_read_input_tokens", 0) or 0) \
        + (getattr(u, "cache_creation_input_tokens", 0) or 0)
    o = u.output_tokens or 0
    return {"input_tokens": i, "output_tokens": o, "usd": round(i / 1e6 * PRICE_IN + o / 1e6 * PRICE_OUT, 4)}


def _parse(content: list, schema):
    resp = client().beta.messages.parse(
        model=MODEL,
        max_tokens=16000,
        system=ROLE,
        output_config={"effort": EFFORT},
        output_format=schema,
        betas=["server-side-fallback-2026-07-01"],
        fallbacks="default",
        messages=[{"role": "user", "content": content}],
    )
    if resp.stop_reason == "refusal" or resp.parsed_output is None:
        raise RuntimeError("لم يتمكن المحلل من قراءة هذه الصور")
    return resp.parsed_output, _usage(resp.usage)


def analyze_batch(ctx: Context, times: List[float], frames: List[bytes], prev: str) -> Tuple[List[dict], dict]:
    listing = "\n".join(f"صورة {i + 1} = {fmt(t)}" for i, t in enumerate(times))
    text = (f"{ctx.text()}\n\nهذه {len(times)} صور متتالية من المباراة بالترتيب:\n{listing}\n\n"
            + (f"آخر ما سجّلته قبل هذه الصور (للاستمرارية، لا تكرره):\n{prev}\n\n" if prev else "")
            + f"سجّل من 0 إلى 4 ملاحظات حسب ما يستحق فعلاً. image = رقم الصورة التي تبدأ فيها الحالة. "
              f"phase واحدة من: {'، '.join(PHASES)}. rating: pos إيجابي، neg سلبي، neu محايد.")
    out, usage = _parse(_images(frames) + [{"type": "text", "text": text}], BatchResult)
    notes = []
    for n in out.notes:
        i = min(max(n.image, 1), len(times)) - 1
        d = n.model_dump()
        d["sec"] = times[i]
        notes.append(d)
    return notes, usage


def ask(ctx: Context, times: List[float], frames: List[bytes], question: str) -> Tuple[dict, dict]:
    listing = "\n".join(f"صورة {i + 1} = {fmt(t)}" for i, t in enumerate(times))
    text = (f"{ctx.text()}\n\nصور متتالية حول هذه اللحظة:\n{listing}\n\nسؤال المدرب: {question}\n\n"
            "أجب كملاحظة واحدة: why = إجابة السؤال تكتيكياً. image = الصورة الأوضح للحالة.")
    out, usage = _parse(_images(frames) + [{"type": "text", "text": text}], BatchResult)
    if not out.notes:
        raise RuntimeError("لم يجد المحلل إجابة واضحة في هذه اللحظة")
    d = out.notes[0].model_dump()
    d["sec"] = times[len(times) // 2]
    d["q"] = question
    return d, usage


def report(ctx: Context, notes: List[dict]) -> Tuple[str, dict]:
    data = "\n".join(f"{fmt(n['sec'])} | {n['phase']} | {n['team']} | {n['title']} | {n['what']} | {n['why']} | {n['rating']}"
                     for n in notes)
    prompt = (f"{ctx.text()}\n\nهذه ملاحظاتك الزمنية على المقطع:\n{data}\n\n"
              "اكتب تقرير مباراة مختصراً لمدرب، بنص عادي بلا رموز Markdown، بهذه الأقسام:\n"
              "الخلاصة (سطران)\nالأنماط المتكررة (مع الأوقات)\nنقاط القوة\nنقاط الضعف\n"
              "ثلاث توصيات تدريبية للحصة القادمة\n"
              "لحظة واحدة تصلح كحالة قرار تكتيكي للنقاش مع المدربين (الوقت، الموقف، السؤال، الخيارات).")
    with client().beta.messages.stream(
        model=MODEL, max_tokens=32000, system=ROLE, output_config={"effort": EFFORT},
        betas=["server-side-fallback-2026-07-01"], fallbacks="default",
        messages=[{"role": "user", "content": prompt}],
    ) as stream:
        msg = stream.get_final_message()
    return "".join(b.text for b in msg.content if b.type == "text"), _usage(msg.usage)
