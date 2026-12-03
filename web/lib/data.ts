import "server-only";
import { unstable_cache } from "next/cache";
import { db } from "./db";
import { ACCOUNTS } from "./accounts";

/** Every row of a query: Supabase returns at most 1000 rows per request, so counts over that need paging. */
async function everyRow<T>(page: (from: number, to: number) => PromiseLike<{ data: T[] | null; error: unknown }>) {
  const rows: T[] = [];
  for (let from = 0; ; from += 1000) {
    const { data, error } = await page(from, from + 999);
    if (error) return { rows, error };
    rows.push(...(data || []));
    if (!data || data.length < 1000) return { rows, error: null };
  }
}

const DAY = 86_400_000;
const IST = 5.5 * 3_600_000;

/** Calendar day in India for a timestamp, e.g. "2026-12-01". */
export const istDay = (t: string | number | Date) => new Date(new Date(t).getTime() + IST).toISOString().slice(0, 10);
const daysAgo = (n: number) => new Date(Date.now() - n * DAY).toISOString();

type Metric = { post_id: string; views: number | null; skip_rate: number | null; shares: number | null;
  saves: number | null; follows: number | null; captured_at: string };

/** Latest metrics row per post: one query per 150 posts on the latest_metrics view (supabase/008), run in parallel. */
export async function latestMetrics(ids: string[]): Promise<Record<string, Metric>> {
  const out: Record<string, Metric> = {};
  const chunks: string[][] = [];
  for (let i = 0; i < ids.length; i += 150) chunks.push(ids.slice(i, i + 150));
  const results = await Promise.all(chunks.map((c) => db.from("latest_metrics")
    .select("post_id,views,skip_rate,shares,saves,follows,captured_at").in("post_id", c)));
  if (results.some((r) => r.error)) return latestMetricsSlow(ids);  // view not created yet
  for (const r of results) for (const m of r.data as Metric[]) out[m.post_id] = m;
  return out;
}

async function latestMetricsSlow(ids: string[]): Promise<Record<string, Metric>> {
  const out: Record<string, Metric> = {};
  for (let i = 0; i < ids.length; i += 150) {
    for (let from = 0; ; from += 1000) {
      const { data, error } = await db.from("metrics")
        .select("post_id,views,skip_rate,shares,saves,follows,captured_at")
        .in("post_id", ids.slice(i, i + 150)).order("captured_at", { ascending: true }).range(from, from + 999);
      if (error) throw error;
      for (const m of data as Metric[]) out[m.post_id] = m;
      if (data.length < 1000) break;
    }
  }
  return out;
}

export type Activity = { id: number; created_at: string; kind: string; status: string; summary: string;
  account_id: string | null; post_id: string | null };

export async function activity(limit: number, kind?: string): Promise<Activity[]> {
  let q = db.from("activity").select("id,created_at,kind,status,summary,account_id,post_id")
    .order("created_at", { ascending: false }).limit(limit);
  if (kind) q = q.eq("kind", kind);
  const { data } = await q;  // table may not exist yet: show an empty feed rather than fail
  return (data as Activity[]) || [];
}

async function dashboardData() {
  const since30 = daysAgo(30);
  const [{ data: best }, { data: stats }, { data: posts }, { count: bankWeek }, feed] = await Promise.all([
    db.from("hooks").select("hook,views,account_id,post_id").eq("source", "winner")
      .order("views", { ascending: false, nullsFirst: false }).limit(1),
    db.from("account_stats").select("account_id,followers,captured_at").gte("captured_at", since30)
      .order("captured_at", { ascending: true }).limit(2000),
    db.from("posts").select("id,account_id,hook,format,published_at,permalink").eq("status", "published")
      .gte("published_at", since30).order("published_at", { ascending: false }).limit(2000),
    db.from("knowledge").select("id", { count: "exact", head: true }).eq("status", "active").gte("created_at", daysAgo(7)),
    activity(15),
  ]);

  // Followers: the last snapshot of each day per account
  const followersByDay: Record<string, Record<string, number>> = {};
  for (const s of stats || []) (followersByDay[istDay(s.captured_at)] ||= {})[s.account_id] = s.followers;
  const followerDays = Object.keys(followersByDay).sort();
  const followerSeries = followerDays.map((d) => ({ day: d, ...followersByDay[d] }));
  const total = (row?: Record<string, number>) => (row ? ACCOUNTS.reduce((t, a) => t + (row[a.id] || 0), 0) : 0);
  const latest = followersByDay[followerDays.at(-1) || ""];
  const weekAgoDay = followerDays.filter((d) => d <= istDay(daysAgo(7))).at(-1);
  const followersNow = total(latest);
  const followersWeekAgo = weekAgoDay ? total(followersByDay[weekAgoDay]) : null;

  // Views: each post's latest view count, credited to the day it was published
  const list = posts || [];
  const metrics = await latestMetrics(list.map((p) => p.id));
  const viewsByDay: Record<string, Record<string, number>> = {};
  for (const p of list) {
    const row = (viewsByDay[istDay(p.published_at)] ||= {});
    row[p.account_id] = (row[p.account_id] || 0) + (metrics[p.id]?.views || 0);
  }
  const viewSeries = Object.keys(viewsByDay).sort().map((d) => ({ day: d, ...viewsByDay[d] }));
  const weekAgo = daysAgo(7), twoWeeksAgo = daysAgo(14);
  const sumViews = (from: string, to: string) => list.filter((p) => p.published_at >= from && p.published_at < to)
    .reduce((t, p) => t + (metrics[p.id]?.views || 0), 0);
  const today = istDay(Date.now());

  const top = list.filter((p) => p.published_at >= weekAgo)
    .map((p) => ({ ...p, views: metrics[p.id]?.views || 0, skip: metrics[p.id]?.skip_rate, shares: metrics[p.id]?.shares }))
    .sort((a, b) => b.views - a.views).slice(0, 6);

  return {
    best: best?.[0] || null,
    followersNow, followersWeekAgo,
    viewsWeek: sumViews(weekAgo, new Date().toISOString()), viewsPrevWeek: sumViews(twoWeeksAgo, weekAgo),
    postsToday: list.filter((p) => istDay(p.published_at) === today).length,
    bankWeek: bankWeek || 0,
    followerSeries, viewSeries, top, feed,
  };
}

/** Dashboard numbers change at most hourly (publishing) and nightly (metrics): cached for 5 minutes. */
export const dashboard = unstable_cache(dashboardData, ["dashboard"], { revalidate: 300 });

export type PostRow = { id: string; account_id: string; format: string; kind: string; hook: string; status: string;
  scheduled_at: string; published_at: string | null; permalink: string | null; media_keys: string[] | null;
  error: string | null; content: { caption?: string; facts_used?: string[] } | null;
  post_knowledge: { knowledge: { id: number; title: string } | null }[] };

export async function posts(view: "published" | "queued" | "failed", account?: string) {
  let q = db.from("posts").select(
    "id,account_id,format,kind,hook,status,scheduled_at,published_at,permalink,media_keys,error,content," +
    "post_knowledge(knowledge(id,title))").limit(150);
  if (view === "published") q = q.eq("status", "published").order("published_at", { ascending: false });
  else if (view === "queued") q = q.in("status", ["planned", "ready"]).order("scheduled_at", { ascending: true });
  else q = q.eq("status", "failed").order("scheduled_at", { ascending: false });
  if (account) q = q.eq("account_id", account);
  const first = await q;
  let data: unknown[] | null = first.data;
  if (first.error) {  // knowledge tables not created yet: same list without the bank column
    let r = db.from("posts").select("id,account_id,format,kind,hook,status,scheduled_at,published_at,permalink,media_keys,error,content").limit(150);
    if (view === "published") r = r.eq("status", "published").order("published_at", { ascending: false });
    else if (view === "queued") r = r.in("status", ["planned", "ready"]).order("scheduled_at", { ascending: true });
    else r = r.eq("status", "failed").order("scheduled_at", { ascending: false });
    if (account) r = r.eq("account_id", account);
    data = ((await r).data || []).map((p) => ({ ...(p as object), post_knowledge: [] }));
  }
  const rows = (data || []) as unknown as PostRow[];
  const metrics = view === "published" ? await latestMetrics(rows.map((p) => p.id)) : {};
  return rows.map((p) => ({ ...p, m: metrics[p.id] }));
}

export type Knowledge = { id: number; title: string; body: string; facts: { claim: string; quote?: string }[];
  tags: string[]; source_url: string | null; source_name: string | null; region: string | null; added_by: string;
  verified: boolean; verify_note: string | null; status: string; expires_at: string | null; used_count: number;
  created_at: string };

export async function knowledge(opts: { q?: string; tag?: string; show?: string }) {
  let q = db.from("knowledge").select("*").order("created_at", { ascending: false }).limit(300);
  q = opts.show === "rejected" ? q.eq("status", "rejected") : q.eq("status", "active");
  if (opts.tag) q = q.contains("tags", [opts.tag]);
  if (opts.q) {
    const term = opts.q.replace(/[%,()"\\*]/g, " ");
    q = q.or(`title.ilike.%${term}%,body.ilike.%${term}%`);
  }
  const { data, error } = await q;
  const { rows: tagRows } = await everyRow<{ tags: string[] }>((a, b) =>
    db.from("knowledge").select("tags").eq("status", "active").order("id").range(a, b));
  const counts: Record<string, number> = {};
  for (const r of tagRows) for (const t of r.tags || []) counts[t] = (counts[t] || 0) + 1;
  const tags = Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 30);
  return { items: (data || []) as Knowledge[], tags, missing: !!error };
}

export type Winner = { id: string; account_id: string; hook: string; hook_type: string | null; kind: string;
  published_at: string | null; permalink: string | null; views: number; points: string[]; cta: string; caption: string;
  face: string; style: string; m?: Metric };

const styleOf = (hook: string) => {
  const h = hook.toLowerCase();
  if (h.startsWith("who told you")) return "who told you";
  if (/^(wait|wdym|no way)\b/.test(h) || h.endsWith("??")) return "wait…??";
  return "other";
};

/** Every post that became a winner (1,000+ views or 3x its page's usual), with its full script. */
export async function winners(): Promise<Winner[]> {
  const { data: hooks } = await db.from("hooks").select("post_id,views").eq("source", "winner").not("post_id", "is", null)
    .order("views", { ascending: false, nullsFirst: false }).limit(200);
  const ids = (hooks || []).map((h) => h.post_id as string);
  if (!ids.length) return [];
  const { data: rows } = await db.from("posts")
    .select("id,account_id,hook,hook_type,kind,published_at,permalink,content,assets").in("id", ids);
  const metrics = await latestMetrics(ids);
  const byId = Object.fromEntries((rows || []).map((p) => [p.id, p]));
  return (hooks || []).filter((h) => byId[h.post_id]).map((h) => {
    const p = byId[h.post_id];
    const c = p.content || {};
    const points: string[] = (c.points || []).map((x: { text: string }) => x.text);
    const slides: string[] = (c.slides || []).map((s: { title: string; body: string }) => `${s.title}: ${s.body}`);
    const face = String(p.assets?.reaction || c.reaction || "").split("_")[0];
    return { id: p.id, account_id: p.account_id, hook: p.hook, hook_type: p.hook_type, kind: p.kind,
      published_at: p.published_at, permalink: p.permalink, views: metrics[p.id]?.views || h.views || 0,
      points: points.length ? points : slides, cta: c.cta || "", caption: c.caption || "", face,
      style: styleOf(p.hook), m: metrics[p.id] };
  }).sort((a, b) => b.views - a.views);
}

export type Creator = { handle: string; name: string | null; followers: number | null; why: string | null; added_by: string;
  status: string; error: string | null; last_checked: string | null; created_at: string; wins: string | null;
  flops: string | null; summary_by: string | null; summary_at: string | null };
export type CompetitorReel = { id: string; handle: string; permalink: string; caption: string | null; views: number | null;
  likes: number | null; comments: number | null; median_views: number | null; ratio: number | null; posted_at: string | null;
  thumb_url: string | null; status: string; about: string | null; what_worked: string | null; what_didnt_work: string | null;
  what_to_copy: string | null; analysed_by: string | null; analysed_at: string | null; account_ids: string[];
  marked_by: string | null; marked_at: string | null; post_ids: string[]; error: string | null; updated_at: string };

/** Creators with how far the team's analysis has got, plus the Reels being recreated. */
export async function competitorOverview() {
  const { data: creators, error } = await db.from("creators").select("*").neq("status", "removed")
    .order("created_at", { ascending: true });
  if (error) return { missing: true, creators: [], queue: [] as CompetitorReel[] };
  const { rows: reels } = await everyRow<{ handle: string; analysed_at: string | null }>((a, b) =>
    db.from("competitor_reels").select("handle,analysed_at").order("id").range(a, b));
  const stats: Record<string, { reels: number; analysed: number }> = {};
  for (const r of reels) {
    const s = (stats[r.handle] ||= { reels: 0, analysed: 0 });
    s.reels += 1;
    if (r.analysed_at) s.analysed += 1;
  }
  const { data: queue } = await db.from("competitor_reels").select("*").in("status", ["copy", "building", "built", "failed"])
    .order("updated_at", { ascending: false }).limit(30);
  return { missing: false, queue: (queue || []) as CompetitorReel[],
    creators: ((creators || []) as Creator[]).map((c) => ({ ...c, ...(stats[c.handle] || { reels: 0, analysed: 0 }) })) };
}

export async function creatorDetail(handle: string) {
  const { data } = await db.from("creators").select("*").eq("handle", handle).limit(1);
  const { data: reels } = await db.from("competitor_reels").select("*").eq("handle", handle)
    .order("views", { ascending: false, nullsFirst: false }).limit(50);
  return { creator: (data?.[0] || null) as Creator | null, reels: (reels || []) as CompetitorReel[] };
}

export type Clip = { id: string; created_at: string; added_by: string; file_key: string; source_url: string | null;
  source_handle: string | null; speaker: string | null; credit: string | null; tags: string[]; transcript: string | null;
  seconds: number | null; start_s: number | null; end_s: number | null; notes: string | null; status: string; used_count: number };

export async function clips(q?: string, tag?: string) {
  let query = db.from("clips").select("*").eq("status", "active").order("created_at", { ascending: false }).limit(200);
  if (tag) query = query.contains("tags", [tag]);
  if (q) {
    const term = q.replace(/[%,()"\\*]/g, " ");
    query = query.or(`transcript.ilike.%${term}%,speaker.ilike.%${term}%,credit.ilike.%${term}%`);
  }
  const { data, error } = await query;
  const { rows: tagRows } = await everyRow<{ tags: string[] }>((a, b) =>
    db.from("clips").select("tags").eq("status", "active").order("id").range(a, b));
  const counts: Record<string, number> = {};
  for (const r of tagRows) for (const t of r.tags || []) counts[t] = (counts[t] || 0) + 1;
  return { items: (data || []) as Clip[], missing: !!error, tags: Object.entries(counts).sort((a, b) => b[1] - a[1]).slice(0, 30) };
}

/** Permalinks of a creator's Reels that are already in the clip stock. */
export async function clippedFrom(handle: string): Promise<Set<string>> {
  const { data } = await db.from("clips").select("source_url").eq("source_handle", handle).eq("status", "active");
  return new Set((data || []).map((c) => c.source_url as string));
}

export type MediaItem = { id: string; created_at: string; added_by: string; kind: string; category: string; name: string | null;
  description: string | null;
  file_key: string | null; file_v_key: string | null; meta: Record<string, unknown>; status: string; error: string | null };

// The bundled library's categories (media/library, media/reactions), so the upload form can offer them
export const BUILT_IN: Record<string, string[]> = {
  background: ["abstract-texture", "city-travel", "laptop-desk", "money", "office"],
  music: ["calm", "dramatic", "happy", "inspirational"],
  reaction: ["excited", "shocked", "skeptical"],
  hook_clip: [],
};

export async function mediaLibrary(kind: string, category?: string) {
  const { rows: all, error } = await everyRow<{ kind: string; category: string; status: string }>((a, b) =>
    db.from("media_items").select("kind,category,status").neq("status", "removed").order("id").range(a, b));
  const counts: Record<string, Record<string, number>> = {};
  for (const r of all) if (r.status === "ready") (counts[r.kind] ||= {})[r.category] = ((counts[r.kind] || {})[r.category] || 0) + 1;
  let q = db.from("media_items").select("*").eq("kind", kind).neq("status", "removed").order("created_at", { ascending: false }).limit(120);
  if (category) q = q.eq("category", category);
  const { data } = await q;
  const pending = all.filter((r) => r.status === "processing").length;
  return { missing: !!error, counts, pending, items: (data || []) as MediaItem[] };
}
