"""Post creator jobs from the website: turn the script agreed in the chat into a post in the engine's own format,
render it with the normal renderers (or the team's uploaded footage) and upload it to R2 for download.
Runs inside the Scheduler loop, so no extra service is needed. Studio posts are never published by the engine."""
import json
import shutil
import subprocess
from datetime import datetime, timezone
from pathlib import Path

import anthropic

from engine import activity, checks, content, db, llm, produce, storage
from engine.config import env, load_accounts
from engine.render import reaction

FORMATS = ("reaction", "flash", "carousel", "chat", "myth_fact", "checklist", "animated", "explainer", "footage")


def now() -> str:
    return datetime.now(timezone.utc).isoformat()


def write_post(fmt: str, account: dict, brief: str, fix_notes: str = "") -> dict:
    """The brief becomes exactly one post in the format's schema, keeping the agreed wording."""
    schema_fmt = "reaction" if fmt == "footage" else fmt
    task = (f"Write exactly 1 {content.FORMAT_LABELS[schema_fmt]} from this script the team agreed on. Keep its hook, "
            "points and wording; only adjust what the format and length limits require. Do not add facts, names "
            "or numbers that the script doesn't contain.\n\nSCRIPT:\n" + brief)
    if fmt == "footage":
        task += "\n\nThe video is the team's own footage, not a reaction face; still set the reaction field (any value)."
    if fix_notes:
        task += f"\n\nA previous attempt failed checks: {fix_notes}. Fix these."
    client = anthropic.Anthropic(api_key=env("ANTHROPIC_API_KEY"))
    with client.messages.stream(
        model=llm.model_for(fast=False), max_tokens=32000,
        output_config={"effort": "medium", "format": {"type": "json_schema", "schema": content.post_schema(schema_fmt)}},
        system=[{"type": "text", "text": content.system_prompt()},
                {"type": "text", "text": content.account_brief(account, [], [])}],
        messages=[{"role": "user", "content": task}],
    ) as stream:
        message = stream.get_final_message()
    return content.parse_posts(message)[0]


def _seconds(path: Path) -> float:
    out = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(path)],
                         capture_output=True, text=True, check=True).stdout
    return float(out.strip())


def render_footage(job: dict, post: dict, account: dict, out: Path) -> list[Path]:
    """Same layout as a reaction Reel (hook box, points, CTA card), with the team's footage instead of a face."""
    out.mkdir(parents=True, exist_ok=True)
    raw = out / ("footage" + Path(job["footage_key"]).suffix.lower())
    raw.write_bytes(storage.download(job["footage_key"]))
    clip = {"file": str(raw.resolve()), "seconds": _seconds(raw)}
    avoid = produce.recently_used(account["id"])
    from engine import assets
    backgrounds = []
    for point in post["points"]:
        bg = assets.pick_background(point["background"], account.get("background_style", "any"), avoid)
        avoid.add(bg["file"])
        backgrounds.append(bg)
    music = assets.pick_music(post["music_mood"], avoid)
    return [reaction.render(post, account, clip, backgrounds, assets.path(music["file"]), out / "reel.mp4")]


def run_job(job: dict) -> None:
    accounts = {a["id"]: a for a in load_accounts()["accounts"]}
    account, fmt = accounts[job["account_id"]], job["format"]
    post = write_post(fmt, account, job["brief"])
    problems = [p for p in checks.check_post(post, "reaction" if fmt == "footage" else fmt) if "too similar" not in p]
    if problems:
        post = write_post(fmt, account, job["brief"], "; ".join(problems))
    row = {"id": f"studio-{job['id']}", "content": post, "format": "reaction" if fmt == "footage" else fmt,
           "kind": "studio", "account_id": account["id"]}
    out = produce.WORK / row["id"]
    try:
        files = render_footage(job, post, account, out) if fmt == "footage" else produce.render(row, account)[0]
        urls = []
        for i, f in enumerate(files, 1):
            video = f.suffix == ".mp4"
            name = f"{account['handle']}-{fmt}-{job['id'][:6]}" + (f"-{i}" if len(files) > 1 else "") + f.suffix
            urls.append(storage.upload_file(f"studio/{job['id']}/{f.name}", str(f),
                                            "video/mp4" if video else "image/jpeg", download_name=name))
    finally:
        shutil.rmtree(out, ignore_errors=True)
    db.update("studio_jobs", {"id": f"eq.{job['id']}"},
              {"status": "done", "post": post, "media_urls": urls, "finished_at": now(), "error": None})
    activity.log("studio", f"Built a {fmt} post for @{account['handle']}: {post['hook']}",
                 account_id=account["id"], detail={"job": job["id"], "by": job.get("created_by")})


def process(limit: int = 3) -> int:
    try:
        jobs = db.select("studio_jobs", {"status": "eq.queued"}, order="created_at.asc", limit=limit)
    except RuntimeError as e:  # table not created yet (supabase/005_studio.sql) or Supabase hiccup
        print(f"studio: no jobs read ({str(e)[:100]})")
        return 0
    for job in jobs:
        # Claim it first so an overlapping run never renders the same job twice
        if not db.update("studio_jobs", {"id": f"eq.{job['id']}", "status": "eq.queued"},
                         {"status": "rendering", "started_at": now()}):
            continue
        try:
            run_job(job)
            print(f"studio job {job['id']} done")
        except Exception as e:
            print(f"studio job {job['id']} failed: {e}")
            db.update("studio_jobs", {"id": f"eq.{job['id']}"},
                      {"status": "failed", "error": f"{type(e).__name__}: {e}"[:1000], "finished_at": now()})
            activity.log("studio", f"Post build failed: {str(e)[:200]}", status="failed")
    return len(jobs)


if __name__ == "__main__":
    print(json.dumps({"processed": process()}))
