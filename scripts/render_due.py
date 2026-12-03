"""Renders posts scheduled in the next few hours and uploads them to R2 (status planned -> ready).

Run: python -m scripts.render_due [--hours 8]
"""
import re
import shutil
import sys
from datetime import datetime, timedelta, timezone

from engine import activity, db, produce, telegram
from engine.config import load_accounts

MAX_ATTEMPTS = 3


def main() -> None:
    hours = float(sys.argv[sys.argv.index("--hours") + 1]) if "--hours" in sys.argv else 8
    until = (datetime.now(timezone.utc) + timedelta(hours=hours)).isoformat()
    accounts = {a["id"]: a for a in load_accounts()["accounts"]}
    due = db.select("posts", {"status": "eq.planned", "scheduled_at": f"lte.{until}"}, order="scheduled_at.asc")
    failures = []
    for row in due:
        try:
            files, used = produce.render(row, accounts[row["account_id"]])
            keys = produce.upload(row["id"], files)
            db.update("posts", {"id": f"eq.{row['id']}"}, {"status": "ready", "assets": used, "media_keys": keys,
                                                          "error": None})
            shutil.rmtree(produce.WORK / row["id"], ignore_errors=True)
            if used.get("person_clip"):  # clip stock usage, shown on the website
                c = db.select("clips", {"id": f"eq.{used['person_clip']}"}, columns="used_count", limit=1)
                if c:
                    db.update("clips", {"id": f"eq.{used['person_clip']}"}, {"used_count": (c[0]["used_count"] or 0) + 1})
            print(f"ready: {row['account_id']} {row['format']} {row['hook']!r}")
        except Exception as e:
            # A passing hiccup (R2, Supabase, network) shouldn't cost the slot: keep it planned and retry next hour,
            # up to MAX_ATTEMPTS
            prev = re.match(r"render attempt (\d+)", row.get("error") or "")
            attempt = int(prev.group(1)) + 1 if prev else 1
            final = attempt >= MAX_ATTEMPTS
            db.update("posts", {"id": f"eq.{row['id']}"}, {"status": "failed" if final else "planned",
                                                          "error": f"render attempt {attempt}: {e}"[:1000]})
            if final:
                failures.append(f"{row['account_id']} {row['format']}: {e}")
            print(f"{'FAILED' if final else 'will retry'}: {row['id']}: {e}")
    if failures:
        telegram.send_message("⚠️ Render failures:\n" + "\n".join(failures)[:3500])
    print(f"rendered {len(due) - len(failures)}/{len(due)}")
    if due:
        activity.log("render", f"Rendered {len(due) - len(failures)}/{len(due)} posts",
                     status="failed" if failures else "ok", detail={"failures": failures[:20]} if failures else None)


if __name__ == "__main__":
    main()
