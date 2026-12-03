"""The playbook (config/playbook.yaml): goal, focus, audience, writing style, rules and what's working.

Every AI prompt reads its strategy from here, so a change of direction is made once, in the playbook, instead of in
each prompt. Prompts keep only the mechanics (how a format is filled in, limits, output shape).
"""
from functools import cache

import yaml

from engine.config import ROOT

FILE = ROOT / "config" / "playbook.yaml"


@cache
def load() -> dict:
    return yaml.safe_load(FILE.read_text()) or {}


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
