"""Runs the frequent jobs (publish, collect batches, news, render, Telegram inbox) on time inside one long
GitHub Actions job. GitHub's cron runs got throttled to ~3 a day from 14 Nov 2026, so posts went out in late
bursts; this loop doesn't depend on cron. The Scheduler workflow queues its successor when it starts, so the
chain keeps going (its own backup cron restarts it if the chain ever breaks).

Each task runs as its own process, so one failing or hanging task never stops the others. Publishing has its own
loop (a thread), so a long render or competitor build never makes posts late. A task only starts if it can finish
before the job's time limit (a task killed halfway can leave work half done).

Run: python -m scripts.scheduler [--hours 5.5]
"""
import os
import subprocess
import sys
import threading
import time
from datetime import datetime, timezone

# (name, command, every N minutes, timeout minutes)
PUBLISH = ("publish", ["python", "-m", "scripts.publish_due"], 10, 20)
TASKS = [
    ("collect", ["python", "-m", "scripts.collect_batches"], 30, 45),
    ("news", ["python", "-m", "scripts.news_check"], 60, 20),
    # Breaking news is due immediately; the main render pass covers everything due in the next 8 hours
    ("render", ["python", "-m", "scripts.render_due", "--hours", "8"], 60, 60),
    ("inbox", ["python", "-m", "scripts.telegram_inbox"], 180, 20),
    # Sunday: start the weekly review and plan if GitHub's cron hasn't (it has fired hours late)
    ("weekly-guard", ["python", "-m", "scripts.weekly_guard"], 15, 5),
    # Reddit blocks GitHub servers part of the time: gather a few subreddits an hour into a pool for Sunday
    ("reddit", ["python", "-c", "from engine import sources; sources.collect_reddit()"], 60, 10),
    # Media library uploads from the website: prepare them so renders can use them
    ("library", ["python", "-m", "engine.library"], 10, 20),
    # Competitor research: remake Reels the team marked on the website, refresh creators' top Reels, weekly discovery
    ("competitors", ["python", "-m", "engine.competitors"], 60, 40),
    # Website post creator builds: off since 3 Dec 2026 (owner removed the page "for now")
    # ("studio", ["python", "-m", "engine.studio"], 1, 25),
]


def run(name: str, cmd: list[str], timeout_min: int) -> None:
    if name == "publish" and os.environ.get("PUBLISHING_ENABLED") != "true":
        print("publish: switched off (repo variable PUBLISHING_ENABLED)", flush=True)
        return
    started = time.time()
    print(f"\n=== {datetime.now(timezone.utc):%H:%M} {name}", flush=True)
    try:
        code = subprocess.run(cmd, timeout=timeout_min * 60).returncode
    except subprocess.TimeoutExpired:
        code = "timeout"
    print(f"=== {name} done ({code}) in {time.time() - started:.0f}s", flush=True)
    if code != 0:
        from engine import activity
        activity.log(name, f"Scheduler task '{name}' ended with {code}", status="failed")
    if name == "news" and code == 0:  # render breaking news right away so it publishes on the next pass
        run("render-news", ["python", "-m", "scripts.render_due", "--hours", "1"], 20)


GRACE_MIN = 12  # the workflow's timeout-minutes (355) minus --hours 5.5 (330) minus ~8 min of setup, rounded down


def loop(tasks: list, deadline: float) -> None:
    last = {name: 0.0 for name, *_ in tasks}
    while time.time() < deadline:
        for name, cmd, every, timeout_min in tasks:
            now = time.time()
            if now - last[name] >= every * 60 and now + timeout_min * 60 <= deadline + GRACE_MIN * 60:
                last[name] = now
                run(name, cmd, timeout_min)
        time.sleep(30)


def main() -> None:
    hours = float(sys.argv[sys.argv.index("--hours") + 1]) if "--hours" in sys.argv else 5.5
    deadline = time.time() + hours * 3600
    publisher = threading.Thread(target=loop, args=([PUBLISH], deadline), daemon=True)
    publisher.start()
    loop(TASKS, deadline)
    publisher.join(timeout=GRACE_MIN * 60)
    print("Scheduler window over; the queued successor run takes over.")


if __name__ == "__main__":
    main()
