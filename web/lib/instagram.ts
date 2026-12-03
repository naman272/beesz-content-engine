import "server-only";
import { db } from "./db";
import { putObject } from "./r2";

// Same as engine/competitors.py sync_creator(): a creator's 10 most-viewed Reels from their last ~100 posts, via
// Instagram Business Discovery (FB_PAGE_TOKEN + FB_IG_USER_ID), covers copied to R2 because Instagram's links expire.
const GRAPH = "https://graph.facebook.com/v26.0";
const FIELDS = "id,caption,like_count,comments_count,view_count,media_type,media_product_type,media_url,thumbnail_url,permalink,timestamp";
const TOP = 10;

type Media = { id: string; caption?: string; like_count?: number; comments_count?: number; view_count?: number;
  media_type?: string; media_product_type?: string; thumbnail_url?: string; media_url?: string; permalink: string; timestamp?: string };

async function graph(fields: string) {
  const token = process.env.FB_PAGE_TOKEN, user = process.env.FB_IG_USER_ID;
  if (!token || !user) throw new Error("FB_PAGE_TOKEN / FB_IG_USER_ID aren't set on Vercel");
  const res = await fetch(`${GRAPH}/${user}?${new URLSearchParams({ fields, access_token: token })}`, { cache: "no-store" });
  const data = await res.json();
  if (data.error) throw new Error(data.error.message || "Instagram error");
  return data.business_discovery;
}

async function thumb(m: Media): Promise<string | null> {
  const url = m.thumbnail_url || (m.media_type === "IMAGE" ? m.media_url : undefined);
  if (!url) return null;
  try {
    const r = await fetch(url);
    if (!r.ok) return null;
    return await putObject(`competitors/${m.id}.jpg`, new Uint8Array(await r.arrayBuffer()), "image/jpeg");
  } catch {
    return null;
  }
}

/** Returns how many Reels were saved; marks the creator invalid when Instagram can't read the account. */
export async function fetchCreator(handle: string): Promise<number> {
  const now = new Date().toISOString();
  let b;
  try {
    b = await graph(`business_discovery.username(${handle}){username,name,followers_count,media.limit(50){${FIELDS}}}`);
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    if (/token|session/i.test(msg)) throw e;
    await db.from("creators").update({ status: "invalid", error: msg.slice(0, 300), last_checked: now }).eq("handle", handle);
    return 0;
  }
  let media: Media[] = b.media?.data || [];
  const after = b.media?.paging?.cursors?.after;
  if (after) {
    const more = await graph(`business_discovery.username(${handle}){media.after(${after}).limit(50){${FIELDS}}}`);
    media = media.concat(more.media?.data || []);
  }
  await db.from("creators").update({ name: b.name, followers: b.followers_count, error: null, status: "active", last_checked: now })
    .eq("handle", handle);

  const reels = media.filter((m) => m.media_product_type === "REELS" && m.view_count != null);
  if (reels.length < 5) return 0;
  const sorted = reels.map((m) => m.view_count!).sort((x, y) => x - y);
  const mid = Math.floor(sorted.length / 2);
  const median = (sorted.length % 2 ? sorted[mid] : (sorted[mid - 1] + sorted[mid]) / 2) || 1;
  const top = reels.sort((x, y) => y.view_count! - x.view_count!).slice(0, TOP);

  const { data: known } = await db.from("competitor_reels").select("id,thumb_url").in("id", top.map((m) => m.id));
  const thumbs = new Map((known || []).filter((k) => k.thumb_url).map((k) => [k.id, k.thumb_url as string]));
  const rows = await Promise.all(top.map(async (m) => ({
    id: m.id, handle, permalink: m.permalink, caption: m.caption ?? null, views: m.view_count, likes: m.like_count ?? null,
    comments: m.comments_count ?? null, median_views: Math.round(median), ratio: Math.round((m.view_count! / median) * 10) / 10,
    posted_at: m.timestamp ?? null, updated_at: now,
    thumb_url: thumbs.get(m.id) ?? await thumb(m),  // every row sends the same columns (a bulk upsert nulls missing ones)
  })));
  // upsert only touches the columns we send, so the team's analysis and status stay as they are
  const { error } = await db.from("competitor_reels").upsert(rows, { onConflict: "id" });
  if (error) throw new Error(error.message);
  return rows.length;
}

/** Instagram's video links expire, so look the Reel up again among the creator's recent posts. */
export async function freshVideoUrl(handle: string, id: string): Promise<string | null> {
  let after: string | undefined;
  for (let page = 0; page < 4; page++) {
    const media = after ? `media.after(${after}).limit(50){id,media_url}` : "media.limit(50){id,media_url}";
    const b = await graph(`business_discovery.username(${handle}){${media}}`);
    const hit = (b.media?.data || []).find((m: Media) => m.id === id);
    if (hit) return hit.media_url || null;
    after = b.media?.paging?.cursors?.after;
    if (!after) break;
  }
  return null;
}
