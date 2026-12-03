"""Weekly research agent: fills the knowledge bank with things founders need right now (money open now,
playbooks with real numbers, tools and free repos, news that affects founders, and anything else useful).

Opus searches the web in a few focused tracks, steered by the topics of our recent winning posts. Every AI item
must carry a source and exact quotes; `verify` fetches the source and keeps the item only if the quotes are
really there (or the fast model confirms the page supports them). Items people add are trusted as given.
"""
import io
import json
import re
import time
from datetime import date, datetime, timedelta, timezone

import anthropic
import requests
import trafilatura

from engine import db, llm
from engine.config import env
from engine.sources import BROWSER_UA, _fast_json

ITEMS_PER_TRACK = 6
MAX_CONTINUES = 6          # pause_turn continuations per track

TRACKS = {
    "money": "Money a founder can apply for RIGHT NOW: accelerators, incubators, pre-seed/seed funds with open "
             "applications, grants, government schemes, startup competitions, cloud/AI credit programs. For each: who it's "
             "for, cheque size or benefit, equity taken, deadline (exact date if any), how to apply.",
    "money_new": "NEW or lesser-known funding announced in the last 60 days: new funds and fund sizes, new accelerator "
                 "cohorts, new grant programs, new credit programs. Cheque sizes, stages, sectors, deadlines.",
    "playbooks": "Real playbooks with real numbers: how specific founders/companies did go-to-market, pricing, first 100 "
                 "customers, hiring, fundraising, cutting burn. Each must name the company and give concrete figures "
                 "(revenue, CAC, conversion, burn, team size, time taken) from filings, founder interviews or posts.",
    "playbooks_topics": "Playbooks and numbers on the topics our audience reacted to most (listed below). Go deeper on "
                        "those topics with specific companies and figures.",
    "tools": "Tools a founder can use this month to save time or money: what job it does, price/free tier, the paid tool "
             "it replaces, and a concrete use case. Prefer new or underrated tools, AI tools included.",
    "repos": "Free open-source GitHub repos that replace paid tools for startups (CRM, analytics, auth, billing, email, "
             "support, internal tools, AI agents...). Repo URL, stars, what it replaces and what that costs.",
    "news": "News from the last 14 days that changes something for founders: policy, tax and regulation changes, big "
            "raises and what they signal, shutdowns and layoffs with the reason, platform changes (Apple, Google, "
            "Meta, OpenAI, Stripe...). What it means for a founder, with figures.",
    "open": "Anything else a startup founder would want to know this week that the other tracks miss: templates, "
            "benchmarks, salary/equity data, legal basics, surveys and reports with numbers. Be specific and useful.",
}

TRACK_TAG = {"money": "funding", "playbooks": "playbook", "tools": "tool", "repos": "repo", "news": "news",
             "open": "other"}

ITEM_SCHEMA = {
    "type": "object",
    "properties": {"items": {"type": "array", "items": {
        "type": "object",
        "properties": {
            "title": {"type": "string"},
            "body": {"type": "string"},
            "facts": {"type": "array", "items": {"type": "object", "properties": {
                "claim": {"type": "string"}, "quote": {"type": "string"}},
                "required": ["claim", "quote"], "additionalProperties": False}},
            "tags": {"type": "array", "items": {"type": "string"}},
            "source_url": {"type": "string"},
            "source_name": {"type": "string"},
            "region": {"type": "string"},
            "expires_at": {"type": ["string", "null"]},
        },
        "required": ["title", "body", "facts", "tags", "source_url", "source_name", "region", "expires_at"],
        "additionalProperties": False}}},
    "required": ["items"], "additionalProperties": False,
}

SYSTEM = """You are the research desk for an Instagram content engine whose audience is startup founders (mostly in
India, many first-time). Your job is to find specific, current, checkable facts that make posts useful, not generic
advice. The best items carry one striking number or decision a founder would repeat to a friend (what a well-known
company did and what it cost or earned, money open right now, a tool that replaces a paid one).

Rules:
- Search the web and open the pages you cite. Only report what a page actually says.
- Every item needs one primary source URL that states the facts: the OFFICIAL page (the program's, fund's, company's,
  government's or repo's own page, or the filing) whenever one exists. Blogs and aggregators only when there is no
  official page.
- Every fact needs an exact quote copied word for word from that source page (a sentence or phrase with the number).
- Prefer numbers: amounts, dates, percentages, counts, prices.
- Today is {today}. Skip anything expired or older than it should be for the track.
- Global scope: any country, but say which region it applies to (e.g. global, india, us, eu, uk, sea).
- Don't repeat anything in the "already in the bank" list.
- Return the number of items asked for; fewer only if you truly can't find more that meet these rules.
- Keep titles to facts the source states; put each number in the title only if it's also in the facts.

When done, reply with ONLY a JSON object in a ```json block, shaped like:
{{"items": [{{"title": "...", "body": "2-4 sentences: what it is and why a founder should care",
  "facts": [{{"claim": "short fact with the number", "quote": "exact words from the source"}}],
  "tags": ["free-form tags, e.g. funding, accelerator, deadline, playbook, pricing, tool, repo, news, india"],
  "source_url": "https://...", "source_name": "site or publication", "region": "global",
  "expires_at": "YYYY-MM-DD or null (deadline/end date if the item stops being useful then)"}}]}}"""


def winner_topics(days: int = 30, limit: int = 15) -> list[str]:
    """What our best recent posts were about, to steer the research toward what the audience responds to."""
    since = (datetime.now(timezone.utc) - timedelta(days=days)).isoformat()
    rows = db.select("hooks", {"source": "eq.winner", "created_at": f"gte.{since}"},
                     columns="hook,topic,views", order="views.desc.nullslast", limit=limit)
    return [f"{r['hook']} ({r.get('topic') or ''}, {r.get('views') or 0} views)" for r in rows]


def known_titles(limit: int = 400) -> list[str]:
    return [r["title"] for r in db.select("knowledge", {"status": "eq.active"}, columns="title",
                                          order="created_at.desc", limit=limit)]


def _extract_json(text: str) -> dict | None:
    m = re.search(r"```json\s*(\{.*\})\s*```", text, re.S) or re.search(r"(\{.*\})", text, re.S)
    if not m:
        return None
    try:
        return json.loads(m.group(1))
    except json.JSONDecodeError:
        return None


def research_track(client, track: str, brief: str, winners: list[str], known: list[str]) -> tuple[list[dict], float]:
    prompt = (f"Research track: {track}\n{brief}\n\nFind {ITEMS_PER_TRACK} strong items.\n\n"
              "Topics our audience reacted to most recently:\n" + "\n".join(f"- {w}" for w in winners or ["(none yet)"]) +
              "\n\nAlready in the bank (don't repeat):\n" + "\n".join(f"- {t}" for t in known[:250]))
    messages = [{"role": "user", "content": prompt}]
    tools = [{"type": "web_search_20260209", "name": "web_search", "max_uses": 12},
             {"type": "web_fetch_20260209", "name": "web_fetch", "max_uses": 10}]
    cost, text = 0.0, ""
    for _ in range(MAX_CONTINUES + 1):
        with client.messages.stream(
            model=llm.model_for(fast=False), max_tokens=32000, tools=tools,
            system=SYSTEM.format(today=date.today().isoformat()),
            output_config={"effort": "medium"}, messages=messages,
        ) as stream:
            msg = stream.get_final_message()
        cost += llm.cost_usd(msg.model, msg.usage)
        cost += 0.01 * ((getattr(getattr(msg.usage, "server_tool_use", None), "web_search_requests", 0) or 0))
        text = "".join(b.text for b in msg.content if b.type == "text")
        if msg.stop_reason != "pause_turn":
            break
        messages.append({"role": "assistant", "content": msg.content})  # let the server-tool loop carry on
    data = _extract_json(text)
    if data is None and text.strip():  # fall back to the fast model to structure the answer
        data = _fast_json("Turn this research into the JSON schema. Keep quotes exactly as written.\n\n" + text,
                          ITEM_SCHEMA)
    return [dict(i, _track=track) for i in (data or {}).get("items", [])], cost


def _github_stats(url: str) -> str:
    """GitHub pages hide stars/forks from text extraction; read them from GitHub's public API instead."""
    m = re.match(r"https?://github\.com/([^/#?]+)(?:/([^/#?]+))?", url)
    if not m:
        return ""
    owner, repo = m.group(1), m.group(2)
    try:
        if repo:
            r = requests.get(f"https://api.github.com/repos/{owner}/{repo}", timeout=20).json()
            return (f"GitHub repo {r.get('full_name')}: {r.get('stargazers_count'):,} stars, {r.get('forks_count'):,} forks, "
                    f"license {(r.get('license') or {}).get('spdx_id')}, last push {r.get('pushed_at')}, "
                    f"description: {r.get('description')}")
        repos = requests.get(f"https://api.github.com/orgs/{owner}/repos?per_page=100&sort=pushed", timeout=20).json()
        if isinstance(repos, dict):  # a user, not an org
            repos = requests.get(f"https://api.github.com/users/{owner}/repos?per_page=100", timeout=20).json()
        return "\n".join(f"GitHub repo {r['full_name']}: {r['stargazers_count']:,} stars, {r['forks_count']:,} forks, "
                         f"description: {r.get('description')}" for r in repos[:30] if isinstance(r, dict))
    except (requests.RequestException, ValueError, KeyError, TypeError):
        return ""


def _pdf_text(data: bytes, max_chars: int = 400_000) -> str:
    from pypdf import PdfReader
    try:
        reader, out, size = PdfReader(io.BytesIO(data)), [], 0
        for page in reader.pages:
            out.append(page.extract_text() or "")
            size += len(out[-1])
            if size > max_chars:
                break
        return "\n".join(out)
    except Exception:
        return ""


def page_text(url: str) -> str:
    """Main text plus the whole page's visible text (sidebars hold prices, deadlines, star counts), plus
    GitHub API stats for repo links."""
    try:
        r = requests.get(url, headers=BROWSER_UA, timeout=60)
    except requests.RequestException:
        return _github_stats(url)
    if r.status_code == 200 and (b"%PDF" in r.content[:1024] or "pdf" in r.headers.get("content-type", "")):
        return _pdf_text(r.content)
    html = r.text if r.status_code == 200 else ""
    main = trafilatura.extract(html) or "" if html else ""
    full = re.sub(r"\s+", " ", re.sub(r"<[^>]+>", " ", re.sub(r"(?s)<(script|style)[^>]*>.*?</\1>", " ", html)))
    return "\n\n".join(x for x in (_github_stats(url), main, full[:20000]) if x)


def _relevant(page: str, item: dict, facts: list[dict], width: int = 1500) -> str:
    """Passages of a long page that mention the facts' numbers or words, capped at ~30k characters."""
    keys = set()
    for f in facts:
        keys |= set(re.findall(r"\d[\d,.]*\d|\d", f.get("claim", "") + " " + f.get("quote", "")))
    keys = {k for k in keys if len(k) > 1} or set(item["title"].split()[:3])
    spans = sorted((max(0, m.start() - width), m.end() + width) for k in keys for m in re.finditer(re.escape(k), page))
    merged = []
    for a, b in spans:
        if merged and a <= merged[-1][1]:
            merged[-1] = (merged[-1][0], max(b, merged[-1][1]))
        else:
            merged.append((a, b))
    return "\n...\n".join(page[a:b] for a, b in merged)[:30000] or page[:30000]


def _norm(s: str) -> str:
    return re.sub(r"[^a-z0-9%.$₹€£]+", " ", s.lower()).strip()


def verify(item: dict) -> tuple[bool, str]:
    """Checks each fact against the source page and drops the ones it doesn't back. The item survives if its
    title and at least one fact are supported. Exact quote matches pass straight away; the rest are judged by
    the fast model against the fetched page text."""
    url = item.get("source_url") or ""
    if not url.startswith("http"):
        return False, "no source url"
    page = page_text(url)
    if not page:
        return False, "source page could not be fetched"
    facts = item.get("facts") or []
    if not facts:
        return False, "no facts"
    text = _norm(page)
    exact = [bool(f.get("quote")) and _norm(f["quote"]) in text for f in facts]
    if len(page) > 30000:
        page = _relevant(page, item, facts)
    if all(exact):
        return True, "all quotes found on the source page"
    verdict = _fast_json(
        "Check these claims against the web page. Be strict: numbers, dates and names must match what the page says. "
        "Live counters (GitHub stars, followers, users) may differ by up to 5% because they change daily.\n\n"
        f"Title: {item['title']}\n\nFacts:\n" + "\n".join(f"{n}. {f['claim']}" for n, f in enumerate(facts)) +
        f"\n\nPage text:\n{page[:30000]}",
        {"type": "object", "properties": {
            "title_supported": {"type": "boolean"},
            "safe_title": {"type": "string", "description": "the title rewritten to use only supported facts"},
            "facts": {"type": "array", "items": {"type": "object", "properties": {
                "index": {"type": "integer"}, "supported": {"type": "boolean"}},
                "required": ["index", "supported"], "additionalProperties": False}},
            "reason": {"type": "string"}},
         "required": ["title_supported", "safe_title", "facts", "reason"], "additionalProperties": False})
    judged = {v["index"]: v["supported"] for v in verdict["facts"]}
    kept = [f for n, f in enumerate(facts) if exact[n] or judged.get(n)]
    if not kept:  # rejected: keep the item as researched so it can be reviewed
        return False, f"0/{len(facts)} facts supported; {verdict['reason']}"[:300]
    item["facts"] = kept
    if not verdict["title_supported"] and verdict["safe_title"].strip():
        item["title"] = verdict["safe_title"].strip()  # keep the item, minus the claim the page doesn't back
    ok = True
    return ok, f"{len(kept)}/{len(facts)} facts kept; {verdict['reason']}"[:300]


def _expiry(value) -> str | None:
    try:
        return datetime.fromisoformat(str(value)).date().isoformat() if value else None
    except ValueError:
        return None


def run(tracks: dict | None = None) -> dict:
    client = anthropic.Anthropic(api_key=env("ANTHROPIC_API_KEY"))
    winners, known = winner_topics(), known_titles()
    week = date.today().isoformat()
    items, cost, errors = [], 0.0, []
    for track, brief in (tracks or TRACKS).items():
        try:
            found, c = research_track(client, track, brief, winners, known)
            items += found
            cost += c
            known += [i["title"] for i in found]
            print(f"{track}: {len(found)} items (${c:.2f})")
        except Exception as e:  # one failing track never stops the others
            errors.append(f"{track}: {type(e).__name__}: {str(e)[:150]}")
            print(f"{track} failed: {e}")
        time.sleep(2)

    saved, verified, save_errors = save(items, week)
    errors += save_errors
    return {"found": len(items), "saved": saved, "verified": verified, "cost": round(cost, 2), "errors": errors}


def save(items: list[dict], week: str) -> tuple[int, int, list[str]]:
    """Verifies (unless already checked) and stores items; failures are kept as 'rejected' for review."""
    errors = []
    saved = verified = 0
    today = date.today().isoformat()
    for item in items:
        expires = _expiry(item.get("expires_at"))
        if expires and expires < today:
            continue
        if "_ok" in item:
            ok, note = item["_ok"], item["_note"]
        else:
            try:
                ok, note = verify(item)
            except Exception as e:
                ok, note = False, f"verify failed: {type(e).__name__}"
        tags = sorted({t.strip().lower() for t in item.get("tags") or [] if t.strip()} | {TRACK_TAG[item["_track"].split("_")[0]]})
        row = {"title": item["title"][:300], "body": item["body"], "facts": item.get("facts") or [], "tags": tags,
               "source_url": item.get("source_url"), "source_name": item.get("source_name"),
               "region": (item.get("region") or "global").lower(), "added_by": "ai", "verified": ok,
               "verify_note": note, "status": "active" if ok else "rejected", "expires_at": expires,
               "research_week": week}
        try:
            db.upsert("knowledge", row, on_conflict="source_url,title")
            saved += 1
            verified += ok
        except Exception as e:
            errors.append(f"save '{item['title'][:40]}': {str(e)[:120]}")
    return saved, verified, errors
