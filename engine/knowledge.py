"""Knowledge bank access: the usable items (verified AI research or anything a person added, not expired)
become fact-sheet entries the writer cites by id ("kb-<id>"), and we record which posts used which items."""
from collections import Counter
from datetime import datetime, timezone
from functools import lru_cache

from engine import db

MAX_FACTS = 300   # newest usable items in the prompt (the system prompt is cached across the weekly batch)


def fact_text(row: dict) -> str:
    claims = "; ".join(f["claim"] for f in row.get("facts") or [] if f.get("claim"))
    text = row["title"].rstrip(".") + "." + (f" {claims}." if claims else "")
    if row.get("expires_at"):
        text += f" Deadline/valid until {row['expires_at'][:10]}."
    if row.get("source_name") or row.get("source_url"):
        text += f" (source: {row.get('source_name') or row.get('source_url')})"
    return text


@lru_cache(maxsize=1)
def usable() -> tuple[dict, ...]:
    now = datetime.now(timezone.utc).isoformat()
    rows = db.select("knowledge", {"status": "eq.active", "or": f"(expires_at.is.null,expires_at.gt.{now})"},
                     columns="id,title,body,facts,tags,source_url,source_name,added_by,verified,expires_at",
                     order="created_at.desc", limit=MAX_FACTS * 2)
    # AI research counts only once verified; whatever a person adds is trusted as given
    return tuple(r for r in rows if r["verified"] or r["added_by"] != "ai")[:MAX_FACTS]


def as_facts() -> list[dict]:
    """Fact-sheet entries; empty if the bank is unreachable, so writing never breaks."""
    try:
        return [{"id": f"kb-{r['id']}", "fact": fact_text(r), "source": r.get("source_url")} for r in usable()]
    except Exception as e:
        print(f"knowledge bank unavailable ({type(e).__name__}); writing without it")
        return []


def ids_in(post: dict) -> list[int]:
    return [int(f[3:]) for f in post.get("facts_used") or [] if str(f).startswith("kb-") and f[3:].isdigit()]


def record_usage(posts: list[dict]) -> None:
    """posts: inserted rows (with id and content). Links them to the bank items they cited."""
    links = [{"post_id": p["id"], "knowledge_id": k} for p in posts for k in set(ids_in(p["content"]))]
    if not links:
        return
    try:
        db.upsert("post_knowledge", links, on_conflict="post_id,knowledge_id")
        for k, n in Counter(link["knowledge_id"] for link in links).items():
            row = db.select("knowledge", {"id": f"eq.{k}"}, columns="used_count", limit=1)
            if row:
                db.update("knowledge", {"id": f"eq.{k}"}, {"used_count": (row[0]["used_count"] or 0) + n})
    except Exception as e:
        print(f"knowledge usage not recorded ({type(e).__name__}: {str(e)[:120]})")
