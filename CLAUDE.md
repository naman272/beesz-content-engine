# Beesz Content Engine: notes for Claude sessions

Fully automated faceless Instagram content for early-stage founders (mostly India). The owner wants it to
run hands-off: never add manual steps (reposting, approvals, daily chores). Reports are informational.

## Accounts
5 Instagram creator accounts, config in `config/accounts.yaml`: acc1 founder.world1 (Blunt Operator),
acc2 founder.space1 (Calm Mentor), acc3 founderspace1 (Data Nerd), acc4 foundr.world (Hype Builder),
acc5 foundr_world (Storyteller, real company stories only). Profiles in `config/profiles.yaml`.

## Where things run
- This repo is **public** (unlimited GitHub Actions minutes). Never commit media or secrets.
- Licensed media (stock images, music, purchased reaction clips) lives in the **private** repo
  `naman272/beesz-content-media`, checked out at `media/` (workflows use the `MEDIA_DEPLOY_KEY` secret).
  New media: drop raw files in `assets/backgrounds/<category>/` or `assets/music/<mood>/`, run
  `python -m scripts.prepare_assets`, then commit and push inside `media/`.
- Old private repo with full history: `naman272/beesz-content-engine-archive` (jobs disabled).
- Supabase (posts, metrics, hooks, batches, news_items, ig_tokens, account_stats), Cloudflare R2 (rendered
  media, public r2.dev URL for Instagram), Telegram (reports), Anthropic (Opus 5.5 writes via Batch API,
  Haiku 5.5 filters). Secrets: `.env` locally, GitHub Secrets in CI. `PUBLISHING_ENABLED` repo variable.

## Jobs (.github/workflows)
- `weekly-review` ("Weekly review and plan") Sunday 01:00 IST: scorecard + analysis of the week, learnings saved to
  output/weekly_insights.json (the review works inside the CURRENT FOCUS; its `writer_notes` go into the writer's brief; it compares
  flash vs reaction and openers), then `plan_week` plans and writes Sunday-Saturday in one batch with those
  learnings in the brief. The owner wants planning ONLY on Sundays: no mid-week re-plans or refills.
- `plan-week`: manual only now (same planner).
- Sunday backup (4 Dec 2026): GitHub cron fired the 29 Nov review ~5h late, so the Scheduler runs `scripts/weekly_guard.py` every
  15 min: from Sunday 01:15 IST, if the week has no batch and no weekly-review run is going, it starts one (max 2 runs; Telegram
  warning from 05:00 IST). The workflow skips itself if the week is already planned (a late cron after the backup).
- `scheduler` (since 21 Nov 2026): one ~5.5h job looping `scripts/scheduler.py`: publish every 10 min, collect
  batches every 30 min, news + render (posts due in 8h) hourly, Telegram inbox every 3h. Each run queues its
  successor when it starts (concurrency group `scheduler`); a backup cron restarts a broken chain. Reason: GitHub
  cron dropped to ~3 runs/day from 14 Nov, so posts went out hours late in bursts. `hourly`, `render` and
  `telegram-inbox` workflows are manual-only now (no cron) to avoid double publishing.
- Render: Animated formats use HyperFrames (Node 22).
- `nightly`: metrics (all IG insights), winners (>=1000 views or 3x account median within ~72h), daily
  report, token refresh, media cleanup. Each step isolated.
- Telegram inbox (in the scheduler, every 3h): reads links/videos/notes the owner sends the bot (private chat), analyses
  them with Haiku (frames via yt-dlp/ffmpeg), saves as `hooks` source=reference (fed into the winner share),
  replies to each message. Telegram keeps unread updates only 24h. No webhook by owner's choice.
- `keepalive` weekly: re-enables schedules (public repos pause them after 60 days without commits).

## Content strategy (decided with the owner)
- Reels-first (~85%). Hooks: controversial, written like a real person reacting ("wait you did X??"),
  never AI-template phrasing ("Unpopular opinion:", "POV:"); enforced in `engine/checks.py`.
- No invented stories/characters. Real sources: Reddit founder questions (`config/sources.yaml`, 18 subs),
  company breakdowns (news + Wikipedia), India schemes/grants guides (1 source enough, no "verify with a
  CA" line, short 4 points), weekly funding roundup, breaking news (`config/news.yaml`).
- **40% exploit / 60% explore** (`exploit_share`): 40% of slots reuse the current winning pattern on new
  topics (`kind: winner`), the rest explore other content. Don't let winners homogenize everything.
- Formats: reaction (clips), carousel, and from 2026-11-04 (`format_switch_date`) 2D animated formats:
  chat, myth_fact, checklist, animated (`engine/render/formats2d.py`, `animated.py`, presenter character in `presenter.py`),
  and explainer (narrated, free Kokoro voice at 1.2x, one voice per account; `engine/render/explainer.py`,
  `engine/voice.py`, spec in `docs/explainer-format.md`), 15% of each account's mix.
  Presenter (explainer, myth_fact, checklist): 12 illustrated poses in `media/library/characters/shared/` (raw in
  gitignored `assets/characters/`). Owner makes more poses/characters in ChatGPT on request. Never use the old mascot.
- 25 Nov 2026 (owner): goal is 50k-100k-view Reels. Company breakdowns as Reels are the best angle (median 170,
  4 of top 5 ever), so they're back on every account (foundr_world 60%); "big swing" track = household-name Indian
  brands first in `config/sources.yaml`; breakdown guide: shocking checkable fact about a founder decision in the
  hook, twist, founder lesson, debatable question CTA. Audience is ALWAYS founders, never a general/mass audience. Advice topics weighted to starting_up. Funding roundup off (0 views).
  No "confirm with a CA/lawyer" disclaimers anywhere. Founder questions: Reddit blocks GitHub servers, so the
  scheduler pools Reddit + Ask HN threads hourly on R2 (`pools/reddit.json`) for Sunday's plan.
- **CURRENT FOCUS (owner, 25 Nov 2026): one Reel at 100k views on any account. Everything else is on hold, not
  scrapped.** All accounts: reaction Reels only, content = famous-company breakdowns (50-70%) + 'who told you'
  myth-busts + remixes of winners; India guides, explainers, carousels, promos paused. Hook styles that hold
  viewers: 'who told you <belief>' (skeptical face) and 'wait <company/you> <shocking fact>??' (shocked face).
  Reaction Reels prefer 3 points (~12-16s) and a 'send this to...' CTA. Flash test (owner idea, 25 Nov): 30% of Reels are
  3-second loops (`format: flash`, `reaction.render_flash`): face clip + hook + 'details in caption', all the value in
  the caption, for replays. Compare flash vs reaction in the Sunday review. Face clips are chosen by live median
  skip rate (`engine/clipstats.py`), not rotated. Daily report leads with progress to 100k.
- Winner remixes (`engine/remix.py`, `kind: remix`): each winner from the last 14 days is re-made once on 2 other
  accounts (new hook/wording, same facts, different face clip); they take slots from the winner share; remixes are
  never remixed. `big_swing_account: acc5` gets first pick of breakdown sources (famous names first in the list).
  Breakdowns and India guides reuse the least recently covered source when all were used (with earlier hooks).
- Own-product promos (`config/promos.yaml`, `engine/promos.py`): `kind: promo`, always reaction Reels with a live
  screen capture of the site (`engine/render/site.py`) and a link-in-bio card. Each active promo takes `share`
  (10%) of the weekly plan; facts only from its brief; promos never become winners. Bio links point to the
  promo. Replymaxxing promo ran 12-25 Nov 2026, stopped by the owner (no promo active).
- Changes to content strategy go through the owner; a 1-week hook test ran 28 Oct - 3 Nov.

## Knowledge bank, research and website (from 3 Dec 2026)
- Owner's direction: content was generic; posts should carry real facts and figures. `knowledge` table (supabase/004_knowledge.sql)
  holds anything a founder needs (money open now, playbooks with numbers, tools, free repos, news, anything else; free-form tags).
- `scripts/research_week` (in the Sunday workflow, before the review/plan): Opus + web search in 8 tracks (`engine/research.py`),
  ~50 items/week, global scope, steered by our recent winners' topics. Every AI fact needs a source + exact quote;
  `research.verify` fetches the page (GitHub API for repo stats), drops unsupported facts and rewrites unsupported titles;
  failing items are stored as `rejected`. Human-added items (website) are trusted as given.
- Bank facts in posts are ON (`knowledge_in_posts`), but owner (3 Dec 2026): keep the hooks/scripts that are working, only the
  facts come from the bank (no how-to sections or source lines); script/hook style evolves later. Usable bank items (verified AI or human, not expired) join the fact sheet as `kb-<id>` (`engine/knowledge.py`), so every
  format can cite them; checks require figures to match the cited facts; captions name the source. `post_knowledge` records
  which posts used which items. Posts without a relevant item are written as before.
- `activity` table: every job logs what it did (`engine/activity.py`), shown in the website feed.
- Website tools: Winning scripts page, Script generator and Create post (chat -> `studio_jobs` -> `engine/studio.py` renders,
  download only) were built 3 Dec 2026 and REMOVED from the website the same day by the owner "for now" (restore from git
  commit a7b0236/1fba3ab; `engine/studio.py` kept; its Scheduler task is commented out in `scripts/scheduler.py`). Kept: knowledge bank
  "Add from a file or link" (PDF/Word/Excel/CSV/
  images/web page -> Claude extracts items, trusted as team-given). Browser uploads go straight to R2 with presigned PUTs
  (bucket needs a CORS rule). Website env also needs ANTHROPIC_API_KEY and R2 keys.
- Website: https://beesz-content-engine.vercel.app (deployed 3 Dec 2026). Next.js in `web/` (Vercel, project root `web`, auto-deploys on push to main), pages Dashboard / Posts / Knowledge bank / Activity. Login by email +
  password (owner, 3 Dec 2026): `TEAM_LOGINS` (email:password pairs) and `SESSION_SECRET` in Vercel env, signed cookie (`web/lib/session.ts`); data read server-side with the service key. Local preview:
  `.claude/launch.json` "dashboard" with `AUTH_DISABLED=1` in `web/.env.local`.

## Playbook (from 4 Dec 2026, owner: "a central memory layer" instead of updating prompts)
- Strategy text (goal, focus, audience, writing style, rules, hooks, CTA, caption, breakdowns, angles, news, research)
  lives in ONE place that every AI prompt reads (`engine/playbook.py`): the writer, weekly review, angle planner, news
  scoring, research, Telegram inbox, competitor analysis/copies. Prompts keep only mechanics (format fields, limits).
- Website "Playbook" page edits it; each save is a new row in `playbook_versions` (supabase/011), the latest wins, the
  list is the history. `config/playbook.yaml` is the first version (`python -m engine.playbook seed`) and the fallback;
  once a version is saved, change direction on the website, not in the file. Dials (mixes, posts/day) stay in accounts.yaml.
- The Sunday review may suggest 0-3 changes to non-owner sections (`playbook.PROPOSABLE`) into `playbook_proposals`;
  the team accepts (new version) or rejects them on the Playbook page. Goal/focus/audience/rules are owner-only.
- When the owner changes direction, update the playbook (website), not the prompts.

## Competitor research (from 3 Dec 2026, owner's design)
- The TEAM adds the creators (owner, 3 Dec 2026: AI discovery picked mass-audience creators; audience must be founders);
  `discover_new()` exists but isn't scheduled. Each creator's 10 most-viewed Reels (from their last ~100 posts) refresh daily via Instagram
  Business Discovery (graph.facebook.com, `FB_PAGE_TOKEN` + `FB_IG_USER_ID`: page "Founder world" linked to @foundr.world,
  Meta app "beesz shadow posting"). Covers are copied to R2 `competitors/` (Instagram links expire).
- The TEAM analyses every Reel by hand (owner's choice: no AI analysis) on the creator's page: about / what worked / what
  didn't work / what to copy (saved whether or not it's copied), plus a per-creator summary (patterns that win / flop,
  supabase/007). They click Recreate on the ones worth copying and pick accounts. The Scheduler `competitors` task (hourly) then downloads the video when Instagram gives
  it (not for licensed-music Reels), transcribes it (faster-whisper, local), writes our reaction Reel from the team notes,
  checks it, and gives it that account's next planned slot (the planned post there is dropped), `kind: copy`. Copies are
  allowed mid-week (owner's exception to Sunday-only planning). Own words always; never their footage or caption.
- Facebook's data access on the token lapses every 90 days (first: 3 Mar 2027); Telegram warns 14 days ahead; owner
  regenerates it in Graph API Explorer (User token, permissions instagram_basic, instagram_manage_insights,
  pages_show_list, pages_read_engagement, business_management, then extend) and the page token is re-derived.

## Clip stock (from 3 Dec 2026, owner)
- `clips` table (supabase/009): real people/founders talking, saved from competitor Reels ("Save to clip stock" downloads via
  Business Discovery media_url; not available for licensed-music Reels) or uploaded by the team to R2 `clips/` (never
  auto-deleted). Credit defaults to the page it came from (`@handle`) and must be put in the caption of every post that uses
  the clip (owner's call: podcasts generally welcome clips; on any complaint, Remove from stock). The Scheduler
  `competitors` task transcribes new clips (Whisper). Step 2 (pending owner review): use clips in Reels (hook then clip, or
  the clip as the whole Reel, chosen per post).

## Media library (from 3 Dec 2026, owner)
- Website "Media library" page: team uploads backgrounds, music, reaction faces and hook clips (free categories; hook clips
  need a description of what happens in them, used to match hook lines). Raw files go to R2 `library/raw/<kind>/`, the Scheduler
  `library` task (`engine/library.py`, every 10 min) prepares them into `library/...` and marks `media_items` (supabase/010) ready;
  `engine/assets.py` mixes ready uploads into every pick right away (paths `r2/<key>`, cached in `media_cache/`).
- Openers in reaction Reels (3 Dec 2026, owner: "fine for now, work on it later"): `hook_clip_id` = an uploaded hook clip plays
  untouched with its own sound and any text of its own; our hook line is NEVER drawn on a hook clip (owner, 4 Dec 2026:
  it kills the anticipation and hides the video); point 1 pays it off;
  `person_clip_id` = a clip-stock person plays after the hook with their voice, Whisper subtitles and a "clip: @page" tag,
  caption gets "🎙 Clip: <credit>" (publish_due). The writer picks them only when they fit; the reaction face stays the default.
  Person clips not yet tested with a real clip (stock was empty).

## Known gotchas
- Meta app rate limit: publishing pauses at 75% usage and retries next hour; a post is recorded as
  published as soon as `media_publish` succeeds; retries check for an already-live duplicate.
- IG insights: `reposts` metric is rejected; unsupported metrics are dropped automatically.
- Reddit RSS from GitHub runners needs spacing/retries (handled in `engine/sources.py`).
- HyperFrames: initial state must come from CSS (timeline `set` at t=0 isn't reliable); telemetry disabled.

## Pending / ideas
- X (Twitter) pilot after the test: 2 accounts, pay-per-use API (~$0.015/post, avoid links), unique
  content per account, "Automated" label required.
- More reaction clips from 3-4 creators would reduce face repetition.
