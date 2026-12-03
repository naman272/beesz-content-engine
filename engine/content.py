"""Builds the AI brief and turns the AI output into post drafts.

The AI decides what a post says plus which background category and music mood fit.
It never picks files; engine.assets does that.
"""
import json

import yaml

from engine import assets
from engine.config import ROOT

TOPICS = {
    "fundraising": "raising money: pre-seed/seed, angels, accelerators, pitch decks, SAFEs, investor outreach",
    "starting_up": "starting a company: validating ideas, incorporation basics, co-founders, first steps, legal basics",
    "finance": "money management: bookkeeping, runway, burn, pricing, unit economics, taxes basics, invoicing",
    "tools_productivity": "tools and workflows: AI tools, meeting assistants, automation, focus, founder routines",
    "growth_sales": "first customers: sales, distribution, marketing on a budget, retention, early traction",
}

HOOK_TYPES = [
    "hot_take", "contrarian", "callout", "myth", "mistake", "warning", "unpopular_opinion",
    "secret", "question", "comparison", "how_to", "list", "story", "checklist", "stat",
]

LIMITS = {
    "carousel": {"hook": 70, "cover_subtitle": 70, "slide_title": 55, "slide_body": 230, "cta": 90, "caption": 1500},
    "reaction": {"hook": 60, "point": 90, "cta": 60, "caption": 1500},
    "flash": {"hook": 70, "cta": 80, "caption": 1800},
    "animated": {"hook": 60, "point": 70, "cta": 60, "caption": 1500},
    "chat": {"hook": 60, "message": 90, "cta": 60, "caption": 1500, "role": 20},
    "myth_fact": {"hook": 60, "myth": 80, "fact": 110, "cta": 60, "caption": 1500},
    "checklist": {"hook": 60, "item": 60, "cta": 60, "caption": 1500},
    "explainer": {"hook": 70, "say": 110, "cta": 70, "caption": 1500, "words": 120},
}

# Every non-carousel format is a Reel
REEL_FORMATS = ("reaction", "flash", "animated", "chat", "myth_fact", "checklist", "explainer")
FORMAT_LABELS = {
    "carousel": "carousel post", "reaction": "reaction Reel script", "flash": "3-second flash Reel", "animated": "animated text Reel script",
    "chat": "animated chat Reel script", "myth_fact": "myth vs fact Reel script", "checklist": "checklist Reel script",
    "explainer": "narrated explainer Reel script",
}

FORMAT_GUIDES = {
    "carousel": (
        "CAROUSEL: cover (hook + subtitle) -> 4 to 7 value slides (title + body, one idea each) -> CTA slide.\n"
        "Limits (characters): hook {hook}, cover_subtitle {cover_subtitle}, slide title {slide_title}, "
        "slide body {slide_body}, cta {cta}, caption {caption}."
    ),
    "flash": (
        "FLASH REEL (about 3 seconds, loops): only the reaction face with the hook on screen and a small 'details in "
        "caption' tag. People replay it while they read, so the CAPTION carries everything: one line that restates the "
        "hook, then 3-5 short lines (line breaks, no bullets or emojis) with the actual story, steps or numbers, then the "
        "cta as the last line. The hook must be complete and gripping on its own, because it's all they see.\n"
        "Limits (characters): hook {hook}, cta {cta}, caption {caption}."
    ),
    "reaction": (
        "REACTION REEL (about 12-16 seconds): an opener (see OPENING below), then 3 short text scenes (4 at most), then "
        "the cta card. Shorter Reels get watched to the end and replayed, which is what spreads them.\n"
        "Points: one line each, read in about 3 seconds. Together they tell one story that pays off the hook, and each "
        "makes the viewer want the next. They follow on from each other like lines of one conversation: introduce a "
        "company or person once, then refer back to them naturally (they, their, the app) instead of repeating the name.\n"
        "cta: make people send it to someone, e.g. 'send this to the founder who still...' or 'tag your co-founder'.\n"
        "Each point gets its own background category from the menu.\n"
        "OPENING: by default the reaction face, with the hook written over it (leave hook_clip_id empty); this is our "
        "proven opener, use it for most Reels. Pick the face that fits the hook: skeptical = a myth or bad advice being "
        "called out; shocked = a surprising truth or costly mistake; excited = a genuine win or shortcut (it holds "
        "viewers worst, so use it rarely).\n"
        "hook_clip_id (optional): one of our HOOK CLIPS, only when what happens in it fits the post. It plays untouched "
        "with its own sound and any text of its own; our hook line is not shown on it. Point 1 pays it off right away "
        "(e.g. clip text 'look at what's in the water' -> point 1 'zerodha got close to 30% of its accounts from "
        "referrals, with no ad budget'). Because nobody sees the hook, point 1 also introduces who or what the post is "
        "about. Still fill in the hook field: it's the post's one-line summary for our records.\n"
        "person_clip_id (optional): one of the CLIP STOCK clips, played right after the opener with the person's own "
        "voice and subtitles, then 2-3 points. Only when what they actually say backs up the post; never put words in "
        "their mouth, and don't repeat what they say in the points.\n"
        "Limits (characters): hook {hook}, each point {point}, cta {cta}, caption {caption}."
    ),
    "animated": (
        "ANIMATED TEXT REEL: the hook pops in word by word, then exactly 3 points (one punchy line each), then CTA. "
        "Limits: hook {hook}, each point {point}, cta {cta}."
    ),
    "chat": (
        "CHAT REEL: an animated DM thread between 'you' (the founder) and one other person, other_role = a generic "
        "role like Investor, Mentor, Customer or CA (never a real or named person). 5-6 short messages that feel real "
        "and casual, where the other person reveals the lesson; side is 'you' or 'them'. The hook is shown above the "
        "chat. Limits: hook {hook}, each message {message}, other_role {role}, cta {cta}."
    ),
    "myth_fact": (
        "MYTH VS FACT REEL: exactly 2 pairs. Each myth is something many founders genuinely believe; each fact corrects it "
        "with a concrete reason. Limits: hook {hook}, each myth {myth}, each fact {fact}, cta {cta}."
    ),
    "checklist": (
        "CHECKLIST REEL: a clipboard titled with the hook, then 4-5 items that get ticked off one by one; each item "
        "is a concrete action. Limits: hook {hook}, each item {item}, cta {cta}."
    ),
    "explainer": (
        "NARRATED EXPLAINER REEL (30-45 seconds, spoken by a voiceover): the hook is said first, then 5-7 beats, "
        "then the CTA is said. The whole script (hook + every say + cta) must be under 120 words. Each beat 'say' is ONE short natural spoken sentence (how a person talks, contractions "
        "welcome). emphasis = 1-2 words from that sentence to highlight. gesture = the presenter's pose for that beat (point = points at the illustration, point_up = 'here's the thing', mouth = shocked, facepalm = a painful mistake, phone = checking stats/DMs, think, shrug, explain, thumbs, wink = a cheeky tip, celebrate = a win); vary them. visual = "
        "one UI-style illustration that shows the beat: phone_stats (a profile/stats screen: title, value, label), "
        "stamp (a document stamped with value), counter (a big number counting up), chart (a rising line with "
        "value), chat (an AI/chat box typing title), checklist (items), calendar (value like NOW or a day), cards "
        "(items stacked), versus (items = [before, after]), progress (value as a percent), big_text (value), headline "
        "(a 1-3 word phrase typed in big, e.g. EVERY KIND), editor (a video/doc editor timeline with an error toast: title, "
        "value = error), terminal (items = typed commands, value = result), folder (title, value, items = files), comments "
        "(items = comments), browser (a website: title = headline, value = button, label = url), notifications (title = app, "
        "items = notification texts), app_card (title = app name, value = rating text, label), invoice (title = client, items = "
        "line items, value = total), invite (a calendar invite: title, value = day, label), bank (title, value = balance, items = "
        "spends). Prefer the realistic mockups (editor, terminal, folder, comments, browser, notifications, app_card, invoice, "
        "invite, bank) for most beats. scene = the background: paper for most beats, ink (dark) "
        "for the problem or myth section, accent for the payoff; change scene only 2-3 times per Reel. Keep "
        "visual text very short (value max 12 chars, items max 6 words). Vary the visuals across beats. "
        "Limits: hook {hook}, each say {say}, cta {cta}."
    )
}

SYSTEM_RULES = """You write short Instagram Reels (and the occasional carousel) for faceless accounts that help founders.

AUDIENCE
Early-stage and aspiring founders, mostly in India: idea stage to seed, often solo or first-time, short on time
and money. Use Indian context where it fits (UPI, GST, DPIIT, Indian companies and cities), but keep it useful anywhere.
Always write for founders, never for a general audience.

WHAT GOOD LOOKS LIKE
- One specific, surprising, useful idea per post that a founder can learn from or act on.
- Written like a sharp founder telling a friend about it: natural, plain words, short sentences. It should read
  like a person wrote it, not a template: vary how lines start, refer back to people and companies naturally
  instead of repeating their names, give every number its context (what, when), no filler, no jargon without a
  quick explanation.
- On-screen text stays clean: no hashtags, no source lines, no emojis.

HARD RULES
- Names (companies, people, investors, funds, programs) and numbers (money, percentages, statistics, dates) may
  ONLY come from the FACT SHEET below, or from the source material given in the task, which then replaces it.
  List the fact ids you used in facts_used. With nothing relevant, keep it general: no names, no statistics, no
  money figures. Counting numbers like "3 mistakes" or "step 2" are fine.
- NEVER invent stories, people, founders, companies, case studies, quotes or testimonials. No made-up
  characters ("Imagine Maya...").
- No guarantees ("guaranteed", "will get you funded", "100%").
- No disclaimers telling people to confirm, verify or check with a CA, lawyer, portal or expert. Give the practical
  answer directly.
- Never mention any product or company of ours.

CAPTION
2-4 short lines that add context the video didn't have room for (the decision, the why, the lesson), then a
question founders will want to answer in the comments. If the post uses facts from a named source (the fact sheet
or the task's source), end with one line "Source: <name>". Flash Reels follow their own caption rule below. Then 3
to 8 hashtags in the hashtags field (lowercase, no '#'), never in the caption.

FORMATS
{formats}

HOOKS
The hook is the line a real person would type or say when they hear a surprising founder truth: casual, lowercase,
a bit messy, like a text message or a reaction-video caption. It challenges something founders believe, and the
post must genuinely back it up.
What our data says (16 of our 17 Reels with 1,000+ views had a skip rate under 45%, and two styles dominate them;
use one of them for most posts):
1. "who told you <a belief founders hold>" (skeptical face), e.g. "who told you investors sign NDAs before the
   pitch", "who told you a bigger market means more customers".
2. "wait <famous company / you> <one shocking, specific fact>??" (shocked face), e.g. "wait oyo lost almost as much
   as it earned in one year??", "wait you're paying vendors before customers pay you??".
Other voices that work: "wdym it's not necessary to incorporate from day 1??", "bro stop building and go sell it
first", "why did nobody tell me investors don't read the deck".
Never: "Unpopular opinion:", "Hot take:", "POV:", "Here's why", "Let's talk about", "The truth about",
"game-changer", "In today's world", colons splitting the hook, Title Case, em dashes. No false claims, no
fear-mongering about money or health, no attacks on real people, companies, groups or professions, no politics or
religion. hook_type is only a label for our records: {hook_types}

ASSET MENU
background (image category): {backgrounds}
- office: workplaces, teams, presenting  - money: cash, coins, savings, growth
- laptop-desk: laptops, desks, studying  - city-travel: skylines, streets, ambition
- abstract-texture: neutral shapes and textures, fits any topic
music_mood (Reels only): {moods}
- calm: advice, how-to  - dramatic: mistakes, warnings, myths  - inspirational: stories, wins  - happy: tools, quick wins
reaction face (reaction and flash Reels): {reactions}
{openers}

FACT SHEET
{facts}
"""


def load_facts() -> list[dict]:
    """The hand-kept fact sheet plus the knowledge bank (verified research and items people added)."""
    from engine import knowledge
    from engine.config import load_accounts
    data = yaml.safe_load((ROOT / "config" / "facts.yaml").read_text()) or {}
    bank = knowledge.as_facts() if load_accounts().get("knowledge_in_posts") else []
    return (data.get("facts") or []) + bank


def openers_menu() -> str:
    hooks = [f"- hook_clip_id {c['id']} ({c['category']}, {c['seconds']:.0f}s): {c['description'] or 'no description'}"
             for c in assets.hook_clips()]
    people = [f"- person_clip_id {c['id']} ({c.get('speaker') or c['credit'] or 'unknown'}, plays {c['end'] - c['start']:.0f}s"
              f"{', tags ' + ', '.join(c['tags']) if c.get('tags') else ''}): \"{c['transcript'][:400]}\""
              for c in assets.stock_clips()[:30]]
    return "\n".join(["HOOK CLIPS (reaction Reels, optional opener):", *(hooks or ["(none yet)"]),
                      "CLIP STOCK (reaction Reels, optional, real people talking):", *(people or ["(none yet)"])])


def active_formats() -> list[str]:
    """Formats in any account's current mix: only their guides go in the brief (fewer, clearer instructions)."""
    from datetime import date
    from engine.config import load_accounts
    cfg = load_accounts()
    switch = cfg.get("format_switch_date")
    use_next = switch and date.today() >= date.fromisoformat(str(switch))
    fmts = set()
    for a in cfg["accounts"]:
        mix = (a.get("format_mix_next") if use_next else None) or a.get("format_mix") or {}
        fmts |= {f for f, share in mix.items() if share}
    return [f for f in FORMAT_GUIDES if f in fmts] or list(FORMAT_GUIDES)


def system_prompt(fmt: str | None = None) -> str:
    """fmt: a format outside the current mix (e.g. a manual preview) gets its guide added."""
    facts = load_facts()
    facts_text = "\n".join(f"[{f['id']}] {f['fact']}" for f in facts) or "(empty - keep posts general)"
    if any(str(f["id"]).startswith("kb-") for f in facts):  # knowledge bank switched on (knowledge_in_posts)
        facts_text = ("Use a fact when it fits the post, copying figures exactly and never stretching it. A fact changes "
                      "what the post says, not how it's written: same hook styles, structure, length and tone as always; "
                      "don't turn a post into a how-to because a fact is available.\n" + facts_text)
    names = active_formats()
    if fmt and fmt not in names:
        names.append(fmt)
    formats = "\n\n".join(FORMAT_GUIDES[f].format(**LIMITS[f]) for f in names)
    return SYSTEM_RULES.format(
        formats=formats,
        hook_types=", ".join(HOOK_TYPES),
        backgrounds=", ".join(assets.background_categories()),
        moods=", ".join(assets.music_moods()),
        reactions=", ".join(assets.reaction_emotions()),
        openers=openers_menu(),
        facts=facts_text,
    )


LEARNINGS: list[str] = []  # set by scripts.plan_week from the Sunday review


def account_brief(account: dict, avoid_hooks: list[str], proven_hooks: list[str]) -> str:
    lines = [
        f"ACCOUNT: @{account['handle']} - {account['persona']}",
        f"VOICE: {account['voice']}",
    ]
    if LEARNINGS:
        lines.append("LAST WEEK'S LEARNINGS (from our own numbers; lean into what worked, fix what didn't):")
        lines += [f"- {x}" for x in LEARNINGS]
    if proven_hooks:
        lines.append("PROVEN HOOKS (performed well; write fresh variations of their pattern, never copies):")
        lines += [f"- {h}" for h in proven_hooks]
    if avoid_hooks:
        lines.append("RECENT HOOKS ACROSS ALL ACCOUNTS (do not repeat or closely paraphrase):")
        lines += [f"- {h}" for h in avoid_hooks]
    return "\n".join(lines)


def _obj(properties: dict) -> dict:
    return {"type": "object", "properties": properties, "required": list(properties), "additionalProperties": False}


def post_schema(fmt: str) -> dict:
    common = {
        "topic": {"type": "string", "enum": list(TOPICS)},
        "hook_type": {"type": "string", "enum": HOOK_TYPES},
        "hook": {"type": "string"},
    }
    tail = {
        "cta": {"type": "string"},
        "caption": {"type": "string"},
        "hashtags": {"type": "array", "items": {"type": "string"}},
        "facts_used": {"type": "array", "items": {"type": "string"}},
    }
    backgrounds = {"type": "string", "enum": assets.background_categories()}
    if fmt == "carousel":
        slide = _obj({"title": {"type": "string"}, "body": {"type": "string"}})
        post = _obj({
            **common,
            "cover_subtitle": {"type": "string"},
            "slides": {"type": "array", "items": slide},
            "background": backgrounds,
            **tail,
        })
    elif fmt == "reaction":
        point = _obj({"text": {"type": "string"}, "background": backgrounds})
        post = _obj({
            **common,
            "reaction": {"type": "string", "enum": assets.reaction_emotions()},
            "hook_clip_id": {"type": "string"},
            "person_clip_id": {"type": "string"},
            "points": {"type": "array", "items": point},
            "music_mood": {"type": "string", "enum": assets.music_moods()},
            **tail,
        })
    elif fmt == "flash":
        post = _obj({
            **common,
            "reaction": {"type": "string", "enum": assets.reaction_emotions()},
            "music_mood": {"type": "string", "enum": assets.music_moods()},
            **tail,
        })
    elif fmt == "animated":
        point = _obj({"text": {"type": "string"}, "background": backgrounds})
        post = _obj({**common, "points": {"type": "array", "items": point},
                     "music_mood": {"type": "string", "enum": assets.music_moods()}, **tail})
    elif fmt == "chat":
        msg = _obj({"side": {"type": "string", "enum": ["you", "them"]}, "text": {"type": "string"}})
        post = _obj({**common, "other_role": {"type": "string"}, "messages": {"type": "array", "items": msg},
                     "music_mood": {"type": "string", "enum": assets.music_moods()}, **tail})
    elif fmt == "myth_fact":
        pair = _obj({"myth": {"type": "string"}, "fact": {"type": "string"}})
        post = _obj({**common, "pairs": {"type": "array", "items": pair},
                     "music_mood": {"type": "string", "enum": assets.music_moods()}, **tail})
    elif fmt == "explainer":
        from engine.render.explainer import GESTURES, SCENES, VISUALS
        vis = _obj({"type": {"type": "string", "enum": list(VISUALS)}, "title": {"type": "string"},
                    "value": {"type": "string"}, "label": {"type": "string"},
                    "items": {"type": "array", "items": {"type": "string"}}})
        beat = _obj({"say": {"type": "string"}, "emphasis": {"type": "string"},
                     "gesture": {"type": "string", "enum": list(GESTURES)}, "scene": {"type": "string", "enum": list(SCENES)},
                     "visual": vis})
        post = _obj({**common, "beats": {"type": "array", "items": beat},
                     "music_mood": {"type": "string", "enum": assets.music_moods()}, **tail})
    elif fmt == "checklist":
        post = _obj({**common, "items": {"type": "array", "items": {"type": "string"}},
                     "music_mood": {"type": "string", "enum": assets.music_moods()}, **tail})
    else:
        raise ValueError(f"unknown format {fmt}")
    return _obj({"posts": {"type": "array", "items": post}})


def request_params(model: str, account: dict, topic: str, count: int, fmt: str = "carousel",
                   avoid_hooks: list[str] = (), proven_hooks: list[str] = (),
                   angles: list[str] = (), fix_notes: str = "", explore_away_from: list[str] = ()) -> dict:
    """Messages API params for one (account, topic, format) request. Shared system rules come first so they cache."""
    label = FORMAT_LABELS[fmt] + "(s)"
    if angles:
        listed = "\n".join(f"{i}. {a}" for i, a in enumerate(angles, 1))
        task = (f"Write {len(angles)} {label} for this account on the topic '{topic}' ({TOPICS[topic]}), "
                f"one per angle below, in the same order. Vary hook types.\n{listed}")
    else:
        task = (f"Write {count} {label} for this account on the topic '{topic}' "
                f"({TOPICS[topic]}). Each one needs a different angle and, where possible, a different hook type.")
    task += f"\nSet topic to '{topic}' on every post."
    if explore_away_from:
        listed = "\n".join(f"- {h}" for h in explore_away_from)
        task += ("\nEXPLORE: these posts are currently winning. Keep the same hook voice, but deliberately cover a "
                 "DIFFERENT kind of insight than them (e.g. a framework, comparison, tool, how-to, myth, number or "
                 f"behind-the-scenes, rather than another mistake callout):\n{listed}")
    if fix_notes:
        task += f"\nA previous attempt failed automatic checks: {fix_notes}. Avoid these problems."
    return {
        "model": model,
        "max_tokens": 32000,
        "output_config": {"effort": "medium", "format": {"type": "json_schema", "schema": post_schema(fmt)}},
        "system": [
            {"type": "text", "text": system_prompt(fmt), "cache_control": {"type": "ephemeral"}},
            {"type": "text", "text": account_brief(account, list(avoid_hooks), list(proven_hooks))},
        ],
        "messages": [{"role": "user", "content": task}],
    }


SOURCED_GUIDES = {
    "reddit_qa": (
        "FOUNDER QUESTION. A real founder asked this on {where} this week:\n{source}\n\n"
        "Write a post that answers it for everyone with the same problem. The hook is a controversial take on the "
        "question (e.g. 'wait you don't even need a co-founder??'), backed up by the answer. Don't quote the person or mention usernames. "
        "Give concrete, practical steps. Specific names and numbers only if they appear in the question. "
        "In the caption, say it came from a founder question on {where}."
    ),
    "breakdown": (
        "REAL COMPANY BREAKDOWN: {label}. Use ONLY the source below for names, numbers, dates and events; "
        "never invent quotes, figures or events. The audience is early-stage founders (mostly India): tell the "
        "story through the founder DECISION behind it (pricing, distribution, fundraising, hiring, product, "
        "pivots, cash) so a founder learns something they can use. Our biggest Reels were 'wait oyo lost almost "
        "as much as it earned in one year??' and 'wait ola tried food delivery TWICE and shut it both times??'.\n"
        "Hook: name the company + the most jaw-dropping, checkable fact about that decision (a number, a "
        "reversal, an unlikely origin, a failure), reacting like a real person. Never a vague teaser.\n"
        "Points (3-4), each one makes the viewer need the next: the surprising setup -> what they decided and what "
        "happened (with the real number) -> the twist -> the one lesson founders can steal. No filler.\n"
        "CTA: a short debatable founder question people want to answer or send to their co-founder (e.g. 'would "
        "you have shut it down?'). Caption: 2-3 lines on the decision and lesson, then the question, then "
        "'Source: {source_name}'.\n\nSOURCE:\n{source}"
    ),
    "india_admin": (
        "INDIA STARTUP GUIDE: {label}. Use ONLY the sources below; names and figures (amounts, %, limits, dates, "
        "deadlines) must come from them. If sources give different figures for the same thing, leave that figure "
        "out. KEEP IT SHORT: exactly 4 slides or Reel points (what it is, who qualifies, the benefit, how to apply), "
        "each under 140 characters; drop everything else. Hook: a provocative take, e.g. 'wdym the govt just gives startups this money??'. Do not tell readers to verify with a portal or a CA. "
        "Put \"sources\" in facts_used if you use any figure.\n\n{source}"
    ),
    "funding_roundup": (
        "WEEKLY FUNDING ROUNDUP ({label}). From the headlines below, pick the 4-6 most interesting startup "
        "rounds, preferring Indian early-stage companies. One slide per round: company, amount, and what the "
        "headline says they do. Last slide: 2-3 patterns founders can learn from this week (sectors, stages). "
        "Use ONLY facts in the headlines; never add investors or details they don't state. "
        "Put \"sources\" in facts_used.\n\nHEADLINES:\n{source}"
    ),
    "remix": (
        "REMIX OF ONE OF OUR WINNING REELS ({views} views on another of our accounts). Make a fresh version for "
        "this account: the same story or insight and the same facts, but a NEW hook (different words, same "
        "tension) and newly worded points, in this account's voice. Use ONLY facts and numbers that appear in "
        "the original below; add nothing new. Never mention it was posted elsewhere.\n\nORIGINAL:\n{source}"
    ),
    "promo": (
        "PROMO FOR OUR OWN FREE TOOL: {label}. This post promotes it openly; it's ours (built by Beesz), so no fake "
        "testimonials, no invented users, results or numbers. Use ONLY the facts below. ANGLE: {angle}.\n"
        "Hook: a real person reacting, e.g. 'wait the reply guys are the ones getting customers??' (never sound like an ad). "
        "Points: 3-4 lines: the founder problem -> what the tool is -> what counts / why it works -> how to join. "
        "Don't quote live counts or rankings (the video shows the live board). The site is opened on a laptop "
        "(Chrome extension), so the CTA tells people to save this and grab the link in bio, e.g. 'Link in bio. "
        "Save this for your laptop'. Caption: 2-4 short lines, mention {url} and that the link is in the bio. "
        "facts_used: [\"sources\"].\n\nFACTS:\n{source}"
    ),
}


def sourced_params(model: str, account: dict, fmt: str, doc: dict, fix_notes: str = "") -> dict:
    """Request params for a post written from real source material (no fact sheet, no invention)."""
    params = request_params(model, account, "starting_up", 1, fmt=fmt)
    if len(doc["texts"]) > 1:
        source = "\n\n".join(f"SOURCE {i} ({url}):\n{text}" for i, (url, text)
                              in enumerate(zip(doc["urls"], doc["texts"]), 1))
    else:
        source = doc["texts"][0]
    label = FORMAT_LABELS[fmt]
    task = f"Write 1 {label}. Pick the topic that fits best.\n" + SOURCED_GUIDES[doc["kind"]].format(
        source=source, label=doc.get("label", ""), sub=doc.get("sub", ""),
        source_name=doc.get("source_name", ""), official=doc.get("official", "the official portal"),
        angle=doc.get("angle", ""), url=doc.get("url", ""), views=doc.get("views", ""),
        where=doc.get("where") or f"Reddit (r/{doc.get('sub', '')})")
    if doc.get("previous_hooks"):
        task += ("\n\nWe already posted about this before. Take a clearly DIFFERENT angle and lesson than these:\n"
                 + "\n".join(f"- {h}" for h in doc["previous_hooks"]))
    if fix_notes:
        task += f"\n\nA previous attempt failed automatic checks: {fix_notes}. Avoid these problems."
    params["messages"] = [{"role": "user", "content": task}]
    return params


def winner_params(model: str, account: dict, fmt: str, count: int, winners: list[dict],
                  avoid_hooks: list[str] = (), fix_notes: str = "") -> dict:
    """Posts that reuse the PATTERN behind current winners on new topics (the 'exploit' share of the plan)."""
    params = request_params(model, account, "starting_up", count, fmt=fmt, avoid_hooks=avoid_hooks)
    listed = "\n".join(
        f"- \"{w['hook']}\" ({w.get('hook_type')}, {w.get('topic')}, "
        + ("a reference the owner wants more of)" if w.get("source") == "reference" else f"{w.get('views')} views)")
        for w in winners)
    task = (f"Write {count} {FORMAT_LABELS[fmt]}(s). These are our current winners and the owner's references:\n{listed}\n\n"
            "Work out WHY they won (the kind of insight, the tension in the hook, how specific it is) and apply "
            "that same pattern to NEW topics founders care about. Never reuse their topics or paraphrase their "
            "hooks. Each post a different topic. Pick the topic field that fits each post.")
    if fix_notes:
        task += f"\nA previous attempt failed automatic checks: {fix_notes}. Avoid these problems."
    params["messages"] = [{"role": "user", "content": task}]
    return params


def plan_entry_params(model: str, account: dict, g: dict, avoid: list[str], proven: list[str],
                      fix_notes: str = "", index: int | None = None) -> dict:
    """Request params for one weekly-plan entry (or one post of it, when rewriting after failed checks)."""
    kind = g.get("kind", "evergreen")
    if kind == "winner":
        count = 1 if index is not None else len(g["slots"])
        return winner_params(model, account, g["format"], count, g["winners"], avoid, fix_notes)
    if kind == "evergreen":
        angles = [g["angles"][index]] if index is not None else g["angles"]
        # Advice posts outside the winner share explore other kinds of insight (40% exploit / 60% explore)
        return request_params(model, account, g["topic"], len(angles), fmt=g["format"], avoid_hooks=avoid,
                              angles=angles, fix_notes=fix_notes, explore_away_from=proven[:6])
    return sourced_params(model, account, g["format"], g["doc"], fix_notes=fix_notes)


def parse_posts(message) -> list[dict]:
    text = next((b.text for b in message.content if b.type == "text"), "")
    return json.loads(text)["posts"] if text else []
