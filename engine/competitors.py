"""Competitor research: find founder/business creators, read their posts through Instagram's official Business Discovery
API (graph.facebook.com, needs FB_PAGE_TOKEN + FB_IG_USER_ID from a Facebook Page linked to one of our accounts), pick
their viral Reels, download the video Instagram hands out, transcribe it and have Claude explain why it worked.
We remake the pattern (hook, format, angle) with our own faces, wording and facts; never their footage or caption."""
import base64
import json
import statistics
import subprocess
from datetime import date
from functools import cache
from pathlib import Path

import anthropic
import requests

from engine import content, llm, playbook
from engine.config import env

GRAPH = "https://graph.facebook.com/v26.0"
MEDIA_FIELDS = ("id,caption,like_count,comments_count,view_count,media_type,media_product_type,media_url,"
                "thumbnail_url,permalink,timestamp")


class GraphError(RuntimeError):
    pass


def _get(params: dict) -> dict:
    from engine.config import scrub
    try:
        r = requests.get(f"{GRAPH}/{env('FB_IG_USER_ID')}", params={**params, "access_token": env("FB_PAGE_TOKEN")},
                         timeout=60)
        data = r.json()
    except (requests.RequestException, ValueError) as e:  # never log the token in the URL
        raise GraphError(f"Facebook unreachable: {scrub(e)}") from None
    if "error" in data:
        raise GraphError(data["error"].get("message", r.text))
    return data


def creator(handle: str, max_posts: int = 60) -> dict:
    """Profile plus up to max_posts recent posts. Fails for personal (non creator/business) and age-gated accounts."""
    handle = handle.lstrip("@").strip().lower()
    head = "username,name,biography,followers_count,media_count"
    data = _get({"fields": f"business_discovery.username({handle}){{{head},media.limit(50){{{MEDIA_FIELDS}}}}}"})
    b = data["business_discovery"]
    media = b.get("media", {})
    posts = list(media.get("data", []))
    while len(posts) < max_posts and media.get("paging", {}).get("cursors", {}).get("after"):
        after = media["paging"]["cursors"]["after"]
        nxt = _get({"fields": f"business_discovery.username({handle}){{media.after({after}).limit(50){{{MEDIA_FIELDS}}}}}"})
        media = nxt["business_discovery"].get("media", {})
        if not media.get("data"):
            break
        posts += media["data"]
    b["media"] = posts[:max_posts]
    return b


def viral_reels(profile: dict, top: int = 3, min_ratio: float = 2.0) -> list[dict]:
    """Reels that beat the creator's own median views by min_ratio, best first."""
    reels = [m for m in profile["media"] if m.get("media_product_type") == "REELS" and m.get("view_count") is not None]
    if len(reels) < 5:
        return []
    median = statistics.median(m["view_count"] for m in reels) or 1
    out = [dict(m, median_views=int(median), ratio=round(m["view_count"] / median, 1)) for m in reels]
    return sorted([m for m in out if m["ratio"] >= min_ratio], key=lambda m: -m["view_count"])[:top]


DISCOVER_SYSTEM = """You find Instagram creators for a team whose audience is FOUNDERS: people building startups
(India-first, global welcome). Today is {today}. Find creators whose followers are mainly founders and startup operators:
startup building, fundraising and investors, founder stories and company breakdowns told for builders, SaaS/D2C/AI
startup growth, early-stage operating lessons. Their viral Reels should be ones a founder would send to a co-founder.

Do NOT include mass-audience creators even if they talk about business sometimes: celebrity podcasters (e.g. Raj Shamani),
personal-finance/investing/stock-market creators (e.g. Sharan Hegde, Ankur Warikoo), Shark Tank judges and celebrities,
motivation/self-help, general business news or economics, career/job advice, marketing agencies selling to everyone.
Prefer 20k-800k followers. Only real, currently active Instagram handles you have seen evidence of (search results,
articles, their profile pages). Return JSON in a ```json block:
{{"creators": [{{"handle": "...", "why": "one line: who their audience is and what their viral Reels are about"}}]}}"""


def discover(n: int, exclude: list[str]) -> tuple[list[dict], float]:
    client = anthropic.Anthropic(api_key=env("ANTHROPIC_API_KEY"))
    messages = [{"role": "user", "content": f"Find {n} creators. Skip these handles: {', '.join(exclude) or '(none)'}"}]
    tools = [{"type": "web_search_20260209", "name": "web_search", "max_uses": 25}]
    cost, text = 0.0, ""
    for _ in range(5):
        with client.messages.stream(model=llm.model_for(fast=False), max_tokens=16000, tools=tools,
                                    system=DISCOVER_SYSTEM.format(today=date.today().isoformat()),
                                    output_config={"effort": "medium"}, messages=messages) as stream:
            msg = stream.get_final_message()
        cost += llm.cost_usd(msg.model, msg.usage) + 0.01 * (
            getattr(getattr(msg.usage, "server_tool_use", None), "web_search_requests", 0) or 0)
        text = "".join(b.text for b in msg.content if b.type == "text")
        if msg.stop_reason != "pause_turn":
            break
        messages.append({"role": "assistant", "content": msg.content})
    from engine.research import _extract_json
    return (_extract_json(text) or {}).get("creators", []), cost


def download(url: str, path: Path) -> Path | None:
    try:
        r = requests.get(url, timeout=120)
        r.raise_for_status()
    except requests.RequestException:
        return None
    path.write_bytes(r.content)
    return path


def frames(video: Path, folder: Path, seconds: float) -> list[Path]:
    """The opening (hook) frames plus a spread over the rest."""
    times = [0.3, 1.5, 3.0] + [seconds * f for f in (0.35, 0.55, 0.75, 0.92)]
    out = []
    for i, t in enumerate(t for t in times if t < seconds):
        p = folder / f"{video.stem}-{i}.jpg"
        subprocess.run(["ffmpeg", "-v", "error", "-y", "-ss", f"{t:.2f}", "-i", str(video), "-frames:v", "1",
                        "-vf", "scale=432:-2", str(p)], capture_output=True)
        if p.exists():
            out.append(p)
    return out


def duration(video: Path) -> float:
    out = subprocess.run(["ffprobe", "-v", "error", "-show_entries", "format=duration", "-of", "csv=p=0", str(video)],
                         capture_output=True, text=True).stdout.strip()
    return float(out or 0)


@cache
def _whisper():
    from faster_whisper import WhisperModel
    return WhisperModel("small", device="cpu", compute_type="int8")


def transcribe(video: Path) -> str:
    """Spoken words (free, local Whisper). Empty when the Reel is music only."""
    import numpy as np
    # Decode with ffmpeg ourselves: faster-whisper's own decoder breaks on newer PyAV versions
    pcm = subprocess.run(["ffmpeg", "-v", "error", "-i", str(video), "-vn", "-ac", "1", "-ar", "16000", "-f", "s16le", "-"],
                         capture_output=True).stdout
    if not pcm:
        return ""
    audio = np.frombuffer(pcm, np.int16).astype(np.float32) / 32768.0
    try:
        segments, info = _whisper().transcribe(audio, vad_filter=True)
        return " ".join(s.text.strip() for s in segments).strip()
    except Exception as e:  # no audio stream, decode error
        print(f"transcribe failed: {e}")
        return ""


ANALYSIS = content._obj({
    "hook": {"type": "string"}, "hook_type": {"type": "string", "enum": content.HOOK_TYPES},
    "on_screen_text": {"type": "string"}, "script": {"type": "string"}, "format": {"type": "string"},
    "topic": {"type": "string"}, "why_it_worked": {"type": "array", "items": {"type": "string"}},
    "remake": content._obj({"hook": {"type": "string"}, "points": {"type": "array", "items": {"type": "string"}},
                            "cta": {"type": "string"}, "notes": {"type": "string"}}),
})


def analyse(reel: dict, profile: dict, images: list[Path], transcript: str) -> tuple[dict, float]:
    blocks = [{"type": "image", "source": {"type": "base64", "media_type": "image/jpeg",
                                           "data": base64.b64encode(p.read_bytes()).decode()}} for p in images]
    blocks.append({"type": "text", "text": f"""This Instagram Reel by @{profile['username']} ({profile.get('followers_count'):,} followers) got
{reel['view_count']:,} views, {reel['ratio']}x the creator's median of {reel['median_views']:,}. Likes {reel.get('like_count')},
comments {reel.get('comments_count')}. Frames attached in time order (first 3 are the opening seconds).

Caption: {(reel.get('caption') or '(none)')[:2500]}
Transcript of the audio (auto, may have errors; empty = music only): {transcript[:6000] or '(none)'}

{playbook.strategy()}

We run 5 faceless founder-education accounts (reaction Reels: a stock face-reaction clip, a hook box, then 3 short
text points over backgrounds, ~12-16s). Work out:
- hook: the exact opening line (spoken or on-screen) that stops the scroll
- on_screen_text: the text shown on screen, in order
- script: the full script as delivered (clean up the transcript; translate Hindi/Hinglish parts to English in brackets)
- format: how it's made (talking head, b-roll, skit, text-on-screen, editing style, length)
- why_it_worked: 3-5 specific reasons (hook mechanics, topic tension, curiosity gap, pacing, emotion, CTA, comments bait).
  Be concrete about this Reel, not generic advice.
- remake: how WE remake the pattern for founders in our reaction format: new hook in our voice (lowercase, like a real
  person reacting, e.g. "wait X did Y??" or "who told you Z"), 3 points, CTA. Same angle and structure, our own words;
  only use facts stated in this Reel. Never copy their wording."""})
    client = anthropic.Anthropic(api_key=env("ANTHROPIC_API_KEY"))
    with client.messages.stream(model=llm.model_for(fast=False), max_tokens=16000, messages=[{"role": "user", "content": blocks}],
                                output_config={"effort": "medium", "format": {"type": "json_schema", "schema": ANALYSIS}}) as s:
        msg = s.get_final_message()
    return json.loads(next(b.text for b in msg.content if b.type == "text")), llm.cost_usd(msg.model, msg.usage)


# ---------------------------------------------------------------- daily pipeline (Scheduler task "competitors")
TOP_PER_CREATOR = 10
SYNC_EVERY_H = 20
SYNC_PER_RUN = 15          # Business Discovery calls are rate limited; spread creators over the hourly runs
DISCOVER_EVERY_DAYS = 7
DISCOVER_COUNT = 10
OUR_HANDLES = ["founder.world1", "founder.space1", "founderspace1", "foundr.world", "foundr_world"]


def _now() -> str:
    from datetime import datetime, timezone
    return datetime.now(timezone.utc).isoformat()


def _ago(hours: float) -> str:
    from datetime import datetime, timedelta, timezone
    return (datetime.now(timezone.utc) - timedelta(hours=hours)).isoformat()


def _save_thumb(reel: dict) -> str | None:
    from engine import storage
    url = reel.get("thumbnail_url") or (reel.get("media_url") if reel.get("media_type") == "IMAGE" else None)
    if not url:
        return None
    try:
        r = requests.get(url, timeout=60)
        r.raise_for_status()
        return storage.upload_bytes(f"competitors/{reel['id']}.jpg", r.content, "image/jpeg")
    except Exception:
        return None


def sync_creator(handle: str) -> int:
    """Refresh one creator's profile and their top Reels (by views, from their last ~100 posts)."""
    from engine import db
    try:
        prof = creator(handle, max_posts=100)
    except GraphError as e:
        msg = str(e)
        if "token" in msg.lower() or "session" in msg.lower():
            raise  # our token broke: stop the run instead of marking every creator invalid
        db.update("creators", {"handle": f"eq.{handle}"}, {"status": "invalid", "error": msg[:300], "last_checked": _now()})
        return 0
    db.update("creators", {"handle": f"eq.{handle}"}, {"name": prof.get("name"), "followers": prof.get("followers_count"),
                                                         "error": None, "last_checked": _now()})
    reels = viral_reels(prof, top=TOP_PER_CREATOR, min_ratio=0)
    known = {r["id"]: r for r in db.select("competitor_reels", {"id": f"in.({','.join(m['id'] for m in reels) or '0'})"},
                                           columns="id,thumb_url")} if reels else {}
    for m in reels:
        row = {"id": m["id"], "handle": handle, "permalink": m["permalink"], "caption": m.get("caption"),
               "views": m.get("view_count"), "likes": m.get("like_count"), "comments": m.get("comments_count"),
               "median_views": m["median_views"], "ratio": m["ratio"], "posted_at": m.get("timestamp"),
               "updated_at": _now()}
        if not (known.get(m["id"]) or {}).get("thumb_url"):
            row["thumb_url"] = _save_thumb(m)
        if m["id"] in known:
            db.update("competitor_reels", {"id": f"eq.{m['id']}"}, row)
        else:
            db.insert("competitor_reels", row)
    return len(reels)


def discover_new() -> int:
    """Weekly: Claude finds founder/startup creators we don't track yet; only creator/business accounts are kept."""
    from engine import activity, db
    every = {c["handle"] for c in db.select("creators", columns="handle")}
    found, cost = discover(DISCOVER_COUNT, sorted(every) + OUR_HANDLES)
    added = 0
    for c in found:
        handle = c.get("handle", "").lstrip("@").strip().lower()
        if not handle or handle in every or handle in OUR_HANDLES:
            continue
        every.add(handle)
        db.insert("creators", {"handle": handle, "why": c.get("why"), "added_by": "ai"})
        added += 1
    activity.log("competitors", f"Found {added} new creators to track (${cost:.2f})")
    return added


def _post_task(reel: dict) -> str:
    return f"""Remake this competitor Reel for our account as 1 {content.FORMAT_LABELS['reaction']}.
Our team watched it and wrote what to copy; follow their notes exactly, they come first.

TEAM NOTES ON THIS REEL
- What it's about: {reel.get('about') or '(not given)'}
- What worked: {reel.get('what_worked') or '(not given)'}
- What didn't work (avoid this): {reel.get('what_didnt_work') or '(not given)'}
- What to copy exactly: {reel.get('what_to_copy') or '(not given)'}

TEAM NOTES ON THE CREATOR
- Patterns that win: {reel.get('_wins') or '(not given)'}
- Patterns that flop (avoid): {reel.get('_flops') or '(not given)'}

THE ORIGINAL (@{reel['handle']}, {reel.get('views') or 0:,} views)
Caption: {(reel.get('caption') or '(none)')[:2500]}
Transcript (auto, may have errors; empty = music only): {(reel.get('transcript') or '(none)')[:6000]}

Copy the hook pattern, angle, structure and beats the team asked for, in our account's voice and our reaction format
(hook box + short points + CTA, audience is founders). Write it in your own words (never their exact sentences or
caption), and use only facts stated in the original, the team notes or our fact sheet."""


def write_copy(reel: dict, account: dict, fix_notes: str = "") -> dict:
    task = _post_task(reel) + (f"\n\nA previous attempt failed checks: {fix_notes}. Fix these." if fix_notes else "")
    client = anthropic.Anthropic(api_key=env("ANTHROPIC_API_KEY"))
    with client.messages.stream(
        model=llm.model_for(fast=False), max_tokens=32000,
        output_config={"effort": "medium", "format": {"type": "json_schema", "schema": content.post_schema("reaction")}},
        system=[{"type": "text", "text": content.system_prompt()},
                {"type": "text", "text": content.account_brief(account, [], [])}],
        messages=[{"role": "user", "content": task}],
    ) as stream:
        message = stream.get_final_message()
    return content.parse_posts(message)[0]


def _slot(account_id: str) -> tuple[str, str | None]:
    """The account's next planned slot at least 2h away (that post is dropped for the copy); else 3h from now."""
    from engine import db
    rows = db.select("posts", {"account_id": f"eq.{account_id}", "status": "eq.planned", "scheduled_at": f"gte.{_ago(-2)}",
                               "kind": "not.in.(copy,news,promo)"}, columns="id,scheduled_at", order="scheduled_at.asc",
                     limit=1)
    if rows:
        return rows[0]["scheduled_at"], rows[0]["id"]
    return _ago(-3), None


def _fresh_media(reel: dict) -> dict:
    """Instagram's video links expire, so look the Reel up again in the creator's recent posts."""
    try:
        prof = creator(reel["handle"], max_posts=150)
    except GraphError:
        return {}
    return next((m for m in prof["media"] if m["id"] == reel["id"]), {})


def build(reel: dict) -> list[str]:
    import tempfile
    from engine import activity, checks, db, telegram
    from engine.config import load_accounts
    accounts = {a["id"]: a for a in load_accounts()["accounts"]}
    with tempfile.TemporaryDirectory() as tmp:
        media = _fresh_media(reel)
        video = download(media["media_url"], Path(tmp) / "v.mp4") if media.get("media_url") else None
        transcript = transcribe(video) if video else ""
    summary = db.select("creators", {"handle": f"eq.{reel['handle']}"}, columns="wins,flops", limit=1)
    reel = dict(reel, transcript=transcript, _wins=(summary or [{}])[0].get("wins"),
                _flops=(summary or [{}])[0].get("flops"))
    db.update("competitor_reels", {"id": f"eq.{reel['id']}"}, {"transcript": transcript})
    source = "\n".join(filter(None, [reel.get("caption"), transcript, reel.get("about"), reel.get("what_worked"),
                                     reel.get("what_didnt_work"), reel.get("what_to_copy")]))
    # Accounts that already got a copy of this Reel (an earlier run that died halfway, or a retry) are skipped
    done = {p["account_id"]: p["id"] for p in db.select("posts", {"source_url": f"eq.{reel['permalink']}", "kind": "eq.copy",
                                                                  "status": "neq.dropped"}, columns="id,account_id")}
    post_ids = list(done.values())
    for account_id in reel["account_ids"]:
        if account_id in done:
            continue
        account = accounts[account_id]
        post = write_copy(reel, account)
        problems = [p for p in checks.check_post(post, "reaction", source_text=source) if "too similar" not in p]
        if problems:
            post = write_copy(reel, account, "; ".join(problems))
            problems = [p for p in checks.check_post(post, "reaction", source_text=source) if "too similar" not in p]
        if problems:
            activity.log("competitors", f"Copy for @{account['handle']} dropped by checks: {problems}"[:300],
                         status="failed", account_id=account_id)
            continue
        when, replaced = _slot(account_id)
        if replaced:
            db.update("posts", {"id": f"eq.{replaced}", "status": "eq.planned"},
                      {"status": "dropped", "error": f"slot given to a competitor copy ({reel['permalink']})"})
        row = db.insert("posts", {
            "account_id": account_id, "format": "reaction", "topic": post["topic"], "hook_type": post["hook_type"],
            "hook": post["hook"], "content": post, "status": "planned", "kind": "copy",
            "source_url": reel["permalink"], "scheduled_at": when})[0]
        post_ids.append(row["id"])
        db.update("competitor_reels", {"id": f"eq.{reel['id']}"}, {"post_ids": post_ids, "updated_at": _now()})
        activity.log("competitors", f"Copy of @{reel['handle']}'s Reel queued for @{account['handle']}: {post['hook']}",
                     account_id=account_id, post_id=row["id"], detail={"reel": reel["permalink"]})
        telegram.send_message(f"🎯 Competitor copy queued for @{account['handle']} ({when[:16].replace('T', ' ')} UTC)\n"
                              f"\"{post['hook']}\"\nOriginal: {reel['permalink']}")
    return post_ids


def run() -> dict:
    from engine import activity, db
    out = {"synced": 0, "discovered": 0, "built": 0, "failed": 0, "clips": 0}
    out["clips"] = transcribe_clips()  # needs no Instagram token
    if not env("FB_PAGE_TOKEN", required=False) or not env("FB_IG_USER_ID", required=False):
        print("competitors: FB_PAGE_TOKEN / FB_IG_USER_ID not set")
        return out
    try:
        db.select("creators", columns="handle", limit=1)
    except RuntimeError as e:  # tables not created yet (supabase/006_competitors.sql)
        print(f"competitors: tables missing ({str(e)[:80]})")
        return out
    try:
        # A build killed halfway (task timeout, job limit) stays 'building': hand it back after 2 hours
        db.update("competitor_reels", {"status": "eq.building", "updated_at": f"lt.{_ago(2)}"}, {"status": "copy"})
        # Marked Reels first: the team is waiting on these
        for reel in db.select("competitor_reels", {"status": "eq.copy"}, order="marked_at.asc", limit=5):
            if not db.update("competitor_reels", {"id": f"eq.{reel['id']}", "status": "eq.copy"}, {"status": "building", "updated_at": _now()}):
                continue
            try:
                ids = build(reel)
                db.update("competitor_reels", {"id": f"eq.{reel['id']}"},
                          {"status": "built" if ids else "failed", "post_ids": ids,
                           "error": None if ids else "every copy failed the checks", "updated_at": _now()})
                out["built" if ids else "failed"] += 1
            except Exception as e:
                db.update("competitor_reels", {"id": f"eq.{reel['id']}"},
                          {"status": "failed", "error": f"{type(e).__name__}: {e}"[:500], "updated_at": _now()})
                activity.log("competitors", f"Couldn't build the copy of {reel['permalink']}: {e}"[:300], status="failed")
                out["failed"] += 1
        # Creators come from the team only (owner, 3 Dec 2026); discover_new() is kept for manual use.
        # Token warning: Mondays, in the 04:00 UTC hour (the task runs about once an hour)
        from datetime import datetime, timezone
        clock = datetime.now(timezone.utc)
        if clock.weekday() == 0 and clock.hour == 4:
            days = token_days_left()
            if days is not None and days < 14:
                from engine import telegram
                telegram.send_message(f"⚠️ The Facebook token for competitor research stops working in {days} days. "
                                      "Generate a new one in the Graph API Explorer (same steps as before).")
        due = db.select("creators", {"status": "eq.active", "or": f"(last_checked.is.null,last_checked.lt.{_ago(SYNC_EVERY_H)})"},
                        columns="handle", order="last_checked.asc.nullsfirst", limit=SYNC_PER_RUN)
        for c in due:
            sync_creator(c["handle"])
            out["synced"] += 1
    except GraphError as e:
        activity.log("competitors", f"Instagram lookup failed (Facebook token may need renewing): {e}"[:300], status="failed")
        raise
    return out


def transcribe_clips(limit: int = 10) -> int:
    """Clip stock: fill in the transcript and length of clips saved or uploaded on the website."""
    import tempfile
    from engine import db, storage
    try:
        rows = db.select("clips", {"status": "eq.active", "transcript": "is.null"}, columns="id,file_key", limit=limit)
    except RuntimeError:  # table not created yet (supabase/009_clips.sql)
        return 0
    for c in rows:
        try:
            with tempfile.TemporaryDirectory() as tmp:
                video = Path(tmp) / "clip.mp4"
                video.write_bytes(storage.download(c["file_key"]))
                text = transcribe(video) or "(no speech found)"
                db.update("clips", {"id": f"eq.{c['id']}"}, {"transcript": text, "seconds": round(duration(video), 1)})
        except Exception as e:  # one unreadable clip must not stop the task every hour
            print(f"clip {c['id']} unreadable: {e}")
            db.update("clips", {"id": f"eq.{c['id']}"}, {"transcript": f"(unreadable: {type(e).__name__})"})
    return len(rows)


def token_days_left() -> int | None:
    """Days until Facebook's 90-day data-access window on our token closes (then the owner re-generates it)."""
    try:
        d = requests.get(f"{GRAPH}/debug_token", params={"input_token": env("FB_PAGE_TOKEN"),
                                                         "access_token": env("FB_PAGE_TOKEN")}, timeout=30).json()["data"]
        import time
        return int((d["data_access_expires_at"] - time.time()) // 86400) if d.get("data_access_expires_at") else None
    except Exception:
        return None


if __name__ == "__main__":
    print(json.dumps(run()))


def preview(reel_id: str, account_id: str, out_dir: Path) -> dict:
    """Same steps as build() for one account, but nothing is queued: writes, checks and renders to out_dir."""
    import tempfile
    from engine import checks, db, produce
    from engine.config import load_accounts
    reel = db.select("competitor_reels", {"id": f"eq.{reel_id}"}, limit=1)[0]
    account = {a["id"]: a for a in load_accounts()["accounts"]}[account_id]
    with tempfile.TemporaryDirectory() as tmp:
        media = _fresh_media(reel)
        video = download(media["media_url"], Path(tmp) / "v.mp4") if media.get("media_url") else None
        transcript = transcribe(video) if video else ""
    summary = db.select("creators", {"handle": f"eq.{reel['handle']}"}, columns="wins,flops", limit=1)
    reel = dict(reel, transcript=transcript, _wins=(summary or [{}])[0].get("wins"), _flops=(summary or [{}])[0].get("flops"))
    source = "\n".join(filter(None, [reel.get("caption"), transcript, reel.get("about"), reel.get("what_worked"),
                                     reel.get("what_didnt_work"), reel.get("what_to_copy")]))
    post = write_copy(reel, account)
    problems = [p for p in checks.check_post(post, "reaction", source_text=source) if "too similar" not in p]
    first_problems = problems
    if problems:
        post = write_copy(reel, account, "; ".join(problems))
        problems = [p for p in checks.check_post(post, "reaction", source_text=source) if "too similar" not in p]
    row = {"id": f"preview-{reel_id}-{account_id}", "content": post, "format": "reaction", "kind": "copy",
           "account_id": account_id}
    files = produce.render(row, account)[0]
    out_dir.mkdir(parents=True, exist_ok=True)
    import shutil
    final = out_dir / f"{account['handle']}-{reel_id[-6:]}.mp4"
    shutil.copy(files[0], final)
    return {"post": post, "transcript": transcript, "video": str(final), "had_video": bool(video),
            "first_check_problems": first_problems, "problems": problems}
