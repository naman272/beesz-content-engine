"""Activity log for the website feed: one row per thing the engine did. Logging never breaks a job."""
from engine import db


def log(kind: str, summary: str, status: str = "ok", account_id: str | None = None,
        post_id: str | None = None, detail: dict | None = None) -> None:
    try:
        db.insert("activity", {"kind": kind, "status": status, "summary": summary[:1000],
                               "account_id": account_id, "post_id": post_id, "detail": detail})
    except Exception as e:  # table missing or Supabase hiccup: the job itself must carry on
        print(f"activity log skipped ({type(e).__name__}: {str(e)[:120]})")
