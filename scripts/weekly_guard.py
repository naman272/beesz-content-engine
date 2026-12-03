"""Makes sure the Sunday review-and-plan runs on time, even when GitHub's cron fires late or not at all.

GitHub cron for this repo has been unreliable since 14 Nov 2026 (the 29 Nov Sunday run started ~5 hours late, so the
week's posts were written minutes before the first slot). The Scheduler runs this every 15 minutes: from Sunday
01:15 IST, if next week's batch doesn't exist and no weekly-review run is going, it starts one. If the week still
isn't planned by 05:00 IST, it warns on Telegram.

Run: python -m scripts.weekly_guard
"""
import json
import subprocess
from datetime import datetime, time, timezone
from zoneinfo import ZoneInfo

from engine import activity, db, telegram
from engine.config import load_accounts
from scripts.plan_week import week_start

REPO = "naman272/beesz-content-engine"
START_AFTER = time(1, 15)   # the cron is 01:00 IST; give it 15 minutes first
WARN_AFTER = time(5, 0)
MAX_RUNS = 2                # never start more than this many runs on one Sunday (a failing job isn't retried forever)


def gh(*args: str) -> str:
    return subprocess.run(["gh", *args, "--repo", REPO], check=True, capture_output=True, text=True).stdout


def main() -> None:
    cfg = load_accounts()
    tz = ZoneInfo(cfg["timezone"])
    now = datetime.now(tz)
    if now.weekday() != 6 or now.time() < START_AFTER:
        return
    start = week_start(cfg)
    if db.select("batches", {"week_start": f"eq.{start.isoformat()}"}, columns="id"):
        return  # planned
    since = datetime.combine(now.date(), time(0, 30), tz).astimezone(timezone.utc)
    runs = [r for r in json.loads(gh("run", "list", "--workflow", "weekly-review.yml", "--limit", "10",
                                     "--json", "status,createdAt"))
            if datetime.fromisoformat(r["createdAt"].replace("Z", "+00:00")) >= since]
    if any(r["status"] != "completed" for r in runs):
        print("weekly review is running")
        return
    if len(runs) < MAX_RUNS:
        gh("workflow", "run", "weekly-review.yml", "--ref", "main")
        note = ("Sunday plan hadn't started on time (GitHub cron), so the Scheduler started it."
                if not runs else "Sunday plan run ended without planning the week; the Scheduler started it again.")
        print(note)
        activity.log("weekly-guard", note)
        return
    if now.time() >= WARN_AFTER and now.minute < 15:  # once an hour, not every 15 minutes
        msg = (f"⚠️ The week of {start} still isn't planned after {len(runs)} runs of 'Weekly review and plan'. "
               "Posts stop after Saturday until it is. Check the workflow in GitHub Actions.")
        telegram.send_message(msg)
        activity.log("weekly-guard", msg, status="failed")


if __name__ == "__main__":
    main()
