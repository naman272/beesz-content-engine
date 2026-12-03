"""Collects finished AI batches: checks every post, rewrites failures once, queues the rest.

Run: python -m scripts.collect_batches   (safe to run often; does nothing while batches are in progress)
"""
from concurrent.futures import ThreadPoolExecutor
from datetime import datetime, timezone

import anthropic

from engine import activity, checks, content, db, knowledge, llm, planner, telegram
from engine.config import env, load_accounts


def rewrite(client, model, account, group, i, problems, avoid) -> dict | None:
    params = content.plan_entry_params(model, account, group, avoid, planner.proven_hooks(),
                                       fix_notes="; ".join(problems), index=i)
    with client.messages.stream(**params) as stream:
        message = stream.get_final_message()
    posts = content.parse_posts(message)
    return posts[0] if posts else None


def check(post: dict, group: dict, avoid: list[str]) -> list[str]:
    doc = group.get("doc")
    if not doc:
        return checks.check_post(post, group["format"], avoid)
    # Figures may come from the source doc or from knowledge-bank facts the post cites
    facts = {f["id"]: f["fact"] for f in content.load_facts()}
    cited = [facts[f] for f in post.get("facts_used") or [] if f in facts]
    problems = checks.check_post(post, group["format"], avoid, source_texts=doc["texts"] + cited,
                                 promo=doc["kind"] == "promo")
    if doc["kind"] == "india_admin" and post.get("slides"):
        if len(post["slides"]) > 5:
            problems.append(f"India guide too long: {len(post['slides'])} slides (max 5)")
        long = [i for i, s in enumerate(post["slides"], 1) if len(s["body"]) > 160]
        if long:
            problems.append(f"India guide slide bodies over 140 chars: {long}")
    return problems


def collect(client, row: dict, cfg: dict) -> str:
    batch = client.messages.batches.retrieve(row["provider_id"])
    if batch.processing_status != "ended":
        return ""
    accounts = {a["id"]: a for a in cfg["accounts"]}
    model = llm.model_for(fast=False)
    avoid = planner.recent_hooks()
    plan = row["plan"]
    queued = rewritten = dropped = errored = 0
    cost = 0.0
    rows = []

    # First pass: check every post. Failing ones are rewritten afterwards, several at a time, each on its own,
    # so one API error or odd reply never loses the rest of the week (and the run stays inside its time limit).
    items = []  # (custom_id, i, group, slot, post or None, problems)
    for result in client.messages.batches.results(row["provider_id"]):
        group = plan[result.custom_id]
        if result.result.type != "succeeded":
            errored += len(group["slots"])
            continue
        message = result.result.message
        cost += llm.cost_usd(model, message.usage, batch=True)
        try:
            posts = content.parse_posts(message)
        except (ValueError, KeyError):  # refusal or cut-off reply: rewrite each slot
            posts = []
        for i, slot in enumerate(group["slots"]):
            post = posts[i] if i < len(posts) else None
            try:
                problems = check(post, group, avoid) if post else ["missing from AI output"]
            except Exception as e:  # malformed post
                problems = [f"could not check: {e}"]
            items.append([result.custom_id, i, group, slot, post, problems])

    def fix(item):
        cid, i, group, slot, post, problems = item
        try:
            post = rewrite(client, model, accounts[group["account"]], group, i, problems, avoid)
            return post, (check(post, group, avoid) if post else ["rewrite failed"])
        except Exception as e:
            return None, [f"rewrite failed: {e}"]

    redo = [it for it in items if it[5]]
    rewritten = len(redo)
    with ThreadPoolExecutor(max_workers=6) as pool:
        for it, (post, problems) in zip(redo, pool.map(fix, redo)):
            it[4], it[5] = post, problems

    for cid, i, group, slot, post, problems in items:
        if problems:
            dropped += 1
            print(f"dropped {cid}#{i}: {problems}")
            continue
        avoid.append(post["hook"])
        doc = group.get("doc") or {}
        if doc.get("kind") == "breakdown":
            post["source_name"] = doc.get("source_name")
        if doc.get("kind") == "remix":  # use a different face than the original
            post["avoid_reaction"] = doc.get("avoid_reaction")
        rows.append({
            "kind": group.get("kind", "evergreen"), "source_url": doc.get("source_url") or doc.get("url"),
            "account_id": group["account"], "format": group["format"], "topic": post["topic"],
            "hook_type": post["hook_type"], "hook": post["hook"], "content": post,
            "status": "planned", "scheduled_at": slot, "batch_id": row["id"],
        })
        queued += 1

    for start in range(0, len(rows), 200):
        knowledge.record_usage(db.insert("posts", rows[start:start + 200]))
    db.update("batches", {"id": f"eq.{row['id']}"}, {
        "status": "collected", "collected_at": datetime.now(timezone.utc).isoformat(),
        "usage": {"cost_usd": round(cost, 3), "queued": queued, "rewritten": rewritten,
                  "dropped": dropped, "errored": errored},
    })
    return (f"✍️ Week of {row['week_start']} written: {queued} posts queued, {rewritten} rewritten after checks, "
            f"{dropped} dropped, {errored} failed. Writing cost ≈ ${cost:.2f} (+ rewrites).")


def main() -> None:
    cfg = load_accounts()
    client = anthropic.Anthropic(api_key=env("ANTHROPIC_API_KEY"))
    for row in db.select("batches", {"status": "eq.submitted"}):
        report = collect(client, row, cfg)
        if report:
            print(report)
            telegram.send_message(report)
            activity.log("collect", report)
        else:
            print(f"batch {row['provider_id']} still processing")


if __name__ == "__main__":
    main()
