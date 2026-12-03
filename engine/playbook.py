"""The playbook: goal, focus, audience, writing style, rules and what's working.

The team edits it on the website (Supabase playbook_versions, latest row wins); config/playbook.yaml is the fallback
and the first version. Sections missing from the saved version fall back to the file, so new sections can be added here.

Every AI prompt reads its strategy from here, so a change of direction is made once, in the playbook, instead of in
each prompt. Prompts keep only the mechanics (how a format is filled in, limits, output shape).
"""
import json
from functools import cache

import yaml

from engine.config import ROOT

FILE = ROOT / "config" / "playbook.yaml"


def from_file() -> dict:
    return yaml.safe_load(FILE.read_text()) or {}


def latest_version() -> dict | None:
    """The newest saved version from the website, or None (no table yet, no rows, or Supabase unreachable)."""
    from engine import db
    try:
        rows = db.select("playbook_versions", columns="id,content", order="id.desc", limit=1)
    except Exception as e:
        print(f"playbook: using config/playbook.yaml ({str(e)[:120]})")
        return None
    return rows[0] if rows else None


@cache
def load() -> dict:
    saved = latest_version()
    return {**from_file(), **(saved["content"] if saved else {})}


def get(key: str, default: str = "") -> str:
    value = load().get(key, default)
    return value.strip() if isinstance(value, str) else value


def bullets(items: list[str]) -> str:
    return "\n".join(f"- {x.strip()}" for x in items)


def hooks() -> str:
    h = load().get("hooks") or {}
    win = h.get("winning") or {}
    lines = [h.get("style", "").strip()]
    if win:
        lines.append(f"What our data says ({win.get('evidence', '').strip()})")
        lines += [f"{i}. {s.strip()}" for i, s in enumerate(win.get("styles") or [], 1)]
    if h.get("other_examples"):
        lines.append("Other voices that work: " + ", ".join(f'"{x}"' for x in h["other_examples"]))
    if h.get("faces"):
        lines.append(f"Reaction faces: {h['faces'].strip()}")
    if h.get("never"):
        lines.append(f"Never: {h['never'].strip()}")
    return "\n".join(x for x in lines if x)


def strategy() -> str:
    """Goal, focus and audience: the context every prompt starts from."""
    return (f"GOAL: {get('goal')}\nCURRENT FOCUS: {get('focus')}\nAUDIENCE: {get('audience')}")


# Sections the Sunday review may suggest changes to (the owner's direction, focus, audience and rules are never proposed)
PROPOSABLE = {
    "writing": "What good looks like", "reels": "Reels", "cta": "CTA", "caption": "Caption",
    "breakdowns": "Company breakdowns", "hooks.style": "Hook voice", "hooks.winning.evidence": "What our data says",
    "hooks.winning.styles": "Winning styles", "hooks.other_examples": "Other voices that work",
    "hooks.faces": "Reaction faces", "hooks.never": "Never", "angles": "Advice angles",
}


def text(key: str) -> str:
    """A section as plain text (lists: one item per line), as the website shows it."""
    value = load()
    for part in key.split("."):
        value = value.get(part) if isinstance(value, dict) else None
    if isinstance(value, list):
        return "\n".join(" ".join(str(x).split()) for x in value)
    return " ".join(value.split()) if isinstance(value, str) else ""


def propose(changes: list[dict], week_start: str) -> int:
    """Saves the weekly review's suggested changes for the team to accept or reject on the website."""
    from engine import db
    rows = [{"week_start": week_start, "section": c["section"], "current": text(c["section"]),
             "proposed": c["proposed"].strip(), "why": c["why"].strip()}
            for c in changes if c.get("section") in PROPOSABLE and c.get("proposed", "").strip()
            and c["proposed"].strip() != text(c["section"])]
    if rows:
        db.insert("playbook_proposals", rows)
    return len(rows)


def seed() -> None:
    """Saves config/playbook.yaml as the first website version (does nothing once a version exists)."""
    from engine import db
    if latest_version():
        print("playbook already saved; edit it on the website")
        return
    db.insert("playbook_versions", {"created_by": "config/playbook.yaml", "note": "First version, from the file",
                                    "content": json.loads(json.dumps(from_file(), default=str))})
    print("playbook saved from config/playbook.yaml")


if __name__ == "__main__":  # python -m engine.playbook seed
    seed()
