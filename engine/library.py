"""Media library uploads from the website (media_items, supabase/010): prepares each file the same way
scripts/prepare_assets.py prepares the bundled library, stores it on R2 under library/, and marks it ready.
engine/assets.py then mixes ready items into every pick (backgrounds, music, reaction faces, hook clips).

Run: python -m engine.library   (Scheduler task "library", every 10 minutes)
"""
import io
import json
import re
import subprocess
import tempfile
from pathlib import Path

from PIL import Image, ImageOps, ImageStat

from engine import db, storage

SEGMENT_SECONDS = 60       # music: same 60s loudness-normalized segment as the bundled tracks
MAX_CLIP_SECONDS = 15      # reaction / hook clips: only the opening seconds are ever shown


def slug(text: str) -> str:
    return re.sub(r"[^a-z0-9]+", "-", text.lower()).strip("-")[:40] or "item"


def _duration(path: Path) -> float:
    out = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(path)],
                         capture_output=True, text=True, check=True).stdout.strip()
    return float(out)


def _has_audio(path: Path) -> bool:
    out = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "a", "-show_entries", "stream=index", "-of", "csv=p=0",
                          str(path)], capture_output=True, text=True).stdout.strip()
    return bool(out)


def prepare_background(item: dict, raw: bytes) -> dict:
    original = ImageOps.exif_transpose(Image.open(io.BytesIO(raw))).convert("RGB")
    img = ImageOps.fit(original, (1080, 1350), Image.LANCZOS, centering=(0.5, 0.45))
    vertical = ImageOps.fit(original, (1080, 1920), Image.LANCZOS, centering=(0.5, 0.5))
    base = f"{slug(item['category'])}/{item['id']}.jpg"
    keys = {}
    for name, picture in (("file_key", img), ("file_v_key", vertical)):
        buf = io.BytesIO()
        picture.save(buf, "JPEG", quality=88, optimize=True)
        key = f"library/{'backgrounds' if name == 'file_key' else 'backgrounds_v'}/{base}"
        storage.upload_bytes(key, buf.getvalue(), "image/jpeg")
        keys[name] = key
    brightness = round(ImageStat.Stat(img.convert("L")).mean[0] / 255, 2)
    return {**keys, "meta": {"brightness": brightness}}


def prepare_music(item: dict, src: Path, tmp: Path) -> dict:
    total = _duration(src)
    start = max(0.0, min(total * 0.15, total - SEGMENT_SECONDS))  # skip the intro, keep a full segment
    dest = tmp / "music.mp3"
    subprocess.run(["ffmpeg", "-v", "error", "-y", "-ss", f"{start:.1f}", "-t", str(SEGMENT_SECONDS), "-i", str(src),
                    "-af", "loudnorm=I=-16:TP=-1.5:LRA=11", "-ac", "2", "-ar", "44100", "-b:a", "128k", str(dest)], check=True)
    key = f"library/music/{slug(item['category'])}/{item['id']}.mp3"
    storage.upload_file(key, str(dest), "audio/mpeg")
    title, _, artist = Path(item.get("name") or "").stem.partition(" - ")
    return {"file_key": key, "meta": {"seconds": round(_duration(dest), 1), "title": title.strip(), "artist": artist.strip()}}


def prepare_clip(item: dict, src: Path, tmp: Path) -> dict:
    """Reaction faces and hook clips: 1080x1920 (cropped to fill), 30fps H.264, first MAX_CLIP_SECONDS."""
    dest = tmp / "clip.mp4"
    audio = _has_audio(src)
    cmd = ["ffmpeg", "-v", "error", "-y", "-i", str(src), "-t", str(MAX_CLIP_SECONDS),
           "-vf", "scale=1080:1920:force_original_aspect_ratio=increase,crop=1080:1920,fps=30,format=yuv420p,setsar=1",
           "-c:v", "libx264", "-preset", "medium", "-crf", "20", "-movflags", "+faststart"]
    cmd += ["-c:a", "aac", "-b:a", "128k"] if audio else ["-an"]
    subprocess.run(cmd + [str(dest)], check=True)
    folder = "reactions" if item["kind"] == "reaction" else "hook_clips"
    key = f"library/{folder}/{slug(item['category'])}/{item['id']}.mp4"
    storage.upload_file(key, str(dest), "video/mp4")
    return {"file_key": key, "meta": {"seconds": round(_duration(dest), 1), "audio": audio}}


def process(limit: int = 20) -> int:
    try:
        items = db.select("media_items", {"status": "eq.processing"}, order="created_at.asc", limit=limit)
    except RuntimeError as e:  # table not created yet (supabase/010_media_library.sql)
        print(f"library: no table ({str(e)[:80]})")
        return 0
    for item in items:
        try:
            raw = storage.download(item["raw_key"])
            with tempfile.TemporaryDirectory() as t:
                tmp = Path(t)
                src = tmp / ("raw" + Path(item["raw_key"]).suffix.lower())
                src.write_bytes(raw)
                if item["kind"] == "background":
                    done = prepare_background(item, raw)
                elif item["kind"] == "music":
                    done = prepare_music(item, src, tmp)
                elif item["kind"] in ("reaction", "hook_clip"):
                    done = prepare_clip(item, src, tmp)
                else:
                    raise ValueError(f"unknown kind {item['kind']}")
            done["meta"] = {**(item.get("meta") or {}), **done["meta"]}  # keep anything already stored
            db.update("media_items", {"id": f"eq.{item['id']}"}, {**done, "status": "ready", "error": None})
            try:
                storage.delete(item["raw_key"])
            except Exception as e:  # the item is ready; a leftover raw file is harmless
                print(f"library: couldn't delete {item['raw_key']}: {e}")
            print(f"library: {item['kind']}/{item['category']} {item.get('name')} ready")
        except Exception as e:
            msg = f"{type(e).__name__}: {e}"[:500]
            if "cannot identify image" in msg or "Invalid data" in msg or "returned non-zero" in msg:
                msg = "Couldn't read this file. Use a normal image (jpg/png/webp), audio (mp3/wav/m4a) or video (mp4/mov). " + msg[:200]
            db.update("media_items", {"id": f"eq.{item['id']}"}, {"status": "failed", "error": msg})
            print(f"library: {item.get('name')} failed: {msg}")
    return len(items)


if __name__ == "__main__":
    print(json.dumps({"processed": process()}))
