"""Picks concrete asset files from the categories the AI chose."""
import json
from functools import cache
import random
from pathlib import Path

import yaml

from engine.config import ROOT

# Licensed media (stock images, music, purchased reaction clips) lives in a separate private repo at media/
LIB = ROOT / "media" / "library"


def _index() -> dict:
    """Bundled library (media/library/index.json) plus ready uploads from the website (media_items)."""
    index = json.loads((LIB / "index.json").read_text())
    for u in uploads("background"):
        index["backgrounds"].setdefault(u["category"], []).append(
            {"file": "r2/" + u["file_key"], "file_v": "r2/" + u["file_v_key"], "brightness": u["meta"].get("brightness", 0.5)})
    for u in uploads("music"):
        index["music"].setdefault(u["category"], []).append(
            {"file": "r2/" + u["file_key"], "title": u["meta"].get("title", ""), "artist": u["meta"].get("artist", "")})
    return index


# ---- uploads from the website's Media library (engine/library.py prepares them onto R2) ----
CACHE = ROOT / "media_cache"


@cache
def _ready_uploads() -> tuple:
    try:
        from engine import db
        return tuple(db.select("media_items", {"status": "eq.ready"}, columns="id,kind,category,description,file_key,file_v_key,meta"))
    except Exception:  # table missing or Supabase unreachable: the bundled library still works
        return ()


def uploads(kind: str) -> list[dict]:
    return [u for u in _ready_uploads() if u["kind"] == kind and u.get("file_key")]


def _r2(rel: str) -> Path:
    """'r2/<key>' -> local cached copy, downloaded on first use."""
    key = rel[3:]
    local = CACHE / key
    if not local.exists():
        from engine import storage
        local.parent.mkdir(parents=True, exist_ok=True)
        part = local.with_name(local.name + ".part")  # a download cut off halfway is never mistaken for the file
        part.write_bytes(storage.download(key))
        part.replace(local)
    return local


def hook_clips() -> list[dict]:
    """Hook clips the team uploaded, with what happens in each (the writer picks one that fits the hook)."""
    return [{"id": u["id"], "file": "r2/" + u["file_key"], "seconds": u["meta"].get("seconds", 5),
             "audio": u["meta"].get("audio", False), "category": u["category"], "description": u.get("description") or ""}
            for u in uploads("hook_clip")]


def hook_clip(clip_id: str) -> dict | None:
    return next((c for c in hook_clips() if c["id"] == clip_id), None)


PERSON_MAX = 12.0  # seconds of a stock clip used after the hook, unless the team set a range


@cache
def _stock() -> tuple:
    try:
        from engine import db
        return tuple(db.select("clips", {"status": "eq.active", "transcript": "not.is.null"},
                               columns="id,file_key,credit,source_handle,speaker,tags,transcript,seconds,start_s,end_s"))
    except Exception:  # table missing or Supabase unreachable
        return ()


def stock_clips() -> list[dict]:
    """Clip stock: real people talking (supabase/009), with the part we use and who to credit."""
    out = []
    for c in _stock():
        if not c.get("seconds") or c["transcript"].startswith("(no speech"):
            continue
        start = float(c.get("start_s") or 0)
        end = float(c["end_s"]) if c.get("end_s") else min(float(c["seconds"]), start + PERSON_MAX)
        end = min(end, float(c["seconds"]))
        if end - start < 1:  # range set past the end of the clip
            continue
        out.append({**c, "file": "r2/" + c["file_key"], "start": start, "end": end,
                    "credit": c.get("credit") or (f"@{c['source_handle']}" if c.get("source_handle") else "")})
    return out


def stock_clip(clip_id: str) -> dict | None:
    return next((c for c in stock_clips() if c["id"] == clip_id), None)


def hook_clip_categories() -> list[str]:
    return sorted({u["category"] for u in uploads("hook_clip")})


def pick_hook_clip(category: str, avoid: set[str] = frozenset()) -> dict | None:
    pool = [u for u in uploads("hook_clip") if u["category"] == category] or uploads("hook_clip")
    if not pool:
        return None
    fresh = [u for u in pool if "r2/" + u["file_key"] not in avoid] or pool
    u = random.choice(fresh)
    return {"file": "r2/" + u["file_key"], "seconds": u["meta"].get("seconds", 5), "category": u["category"], "kind": "hook_clip"}


def _bg_config() -> dict:
    return yaml.safe_load((ROOT / "config" / "backgrounds.yaml").read_text())


def backgrounds() -> dict[str, list[dict]]:
    """category -> [{file, brightness, style}] with excluded files removed."""
    cfg = _bg_config()
    excluded, illustrations = set(cfg["exclude"]), set(cfg["illustration"])
    out = {}
    for cat, entries in _index()["backgrounds"].items():
        items = []
        for e in entries:
            name = Path(e["file"]).name
            if name in excluded:
                continue
            items.append({**e, "style": "illustration" if name in illustrations else "photo"})
        out[cat] = items
    return out


def background_categories() -> list[str]:
    return sorted(backgrounds())


def music_moods() -> list[str]:
    return sorted(_index()["music"])


def pick_background(category: str, style: str = "any", avoid: set[str] = frozenset()) -> dict:
    pool = backgrounds().get(category) or [e for v in backgrounds().values() for e in v]
    if style != "any":
        pool = [e for e in pool if e["style"] == style] or pool
    fresh = [e for e in pool if e["file"] not in avoid] or pool
    return random.choice(fresh)


def pick_music(mood: str, avoid: set[str] = frozenset()) -> dict:
    music = _index()["music"]
    pool = music.get(mood) or [e for v in music.values() for e in v]
    fresh = [e for e in pool if e["file"] not in avoid] or pool
    return random.choice(fresh)


REACTIONS = ROOT / "media" / "reactions"


def _reactions() -> list[dict]:
    bundled = yaml.safe_load((REACTIONS / "index.yaml").read_text())["clips"]
    return bundled + [{"file": "r2/" + u["file_key"], "emotion": u["category"], "creator": "upload",
                       "seconds": u["meta"].get("seconds", 5), "audio": u["meta"].get("audio", False)}
                      for u in uploads("reaction")]


def reaction_emotions() -> list[str]:
    return sorted({c["emotion"] for c in _reactions()})


# Faces that can stand in for each emotion. The excited clips hold viewers worst, so "excited" posts can also
# get a shocked face (it reads as "no way, really??"); the weights below then favour the stronger clips.
COMPATIBLE = {"excited": ("excited", "shocked"), "shocked": ("shocked",), "skeptical": ("skeptical",)}


def pick_reaction(emotion: str, creator: str | None = None, avoid: set[str] = frozenset(),
                  by_performance: bool = True) -> dict:
    clips = _reactions()
    pool = [c for c in clips if c["emotion"] in COMPATIBLE.get(emotion, (emotion,))] or clips
    if creator:
        pool = [c for c in pool if c["creator"] == creator] or pool
    fresh = [c for c in pool if c["file"] not in avoid] or pool
    if not by_performance:
        return random.choice(fresh)
    from engine import clipstats
    return random.choices(fresh, weights=clipstats.weights([c["file"] for c in fresh]))[0]


def reaction_path(clip: dict) -> Path:
    return _r2(clip["file"]) if clip["file"].startswith("r2/") else REACTIONS / clip["file"]


def path(rel: str) -> Path:
    return _r2(rel) if rel.startswith("r2/") else LIB / rel
