"use server";
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { ACCOUNTS } from "@/lib/accounts";
import { fetchCreator } from "@/lib/instagram";
import { redirect } from "next/navigation";

const text = (form: FormData, k: string) => String(form.get(k) || "").trim();
const now = () => new Date().toISOString();
const HANDLE = /^[a-z0-9._]{1,30}$/;
/** Back to the page with a message the team can read (a thrown error shows only a generic error page). */
const fail = (path: string, msg: string): never => redirect(`${path}${path.includes("?") ? "&" : "?"}error=${encodeURIComponent(msg)}`);

/** Team's analysis of one Reel, saved whether or not it gets recreated. */
export async function saveAnalysis(form: FormData): Promise<void> {
  const email = await requireUser();
  const { data, error } = await db.from("competitor_reels").update({
    about: text(form, "about"), what_worked: text(form, "what_worked"), what_didnt_work: text(form, "what_didnt_work"),
    what_to_copy: text(form, "what_to_copy"), analysed_by: email, analysed_at: now(), updated_at: now(),
  }).eq("id", text(form, "id")).select("handle");
  if (error) throw new Error(error.message);
  revalidatePath(`/competitors/${data?.[0]?.handle}`);
  revalidatePath("/competitors");
}

/** Team's summary of a creator: patterns that win and patterns that flop across their Reels. */
export async function saveSummary(form: FormData): Promise<void> {
  const email = await requireUser();
  const handle = text(form, "handle");
  const { error } = await db.from("creators").update({ wins: text(form, "wins"), flops: text(form, "flops"),
    summary_by: email, summary_at: now() }).eq("handle", handle);
  if (error) fail(`/competitors/${handle}`, `Couldn't save: ${error.message}`);
  revalidatePath(`/competitors/${handle}`);
  revalidatePath("/competitors");
}

/** Recreate an analysed Reel on the chosen accounts: the engine builds it within the hour. */
export async function recreate(form: FormData): Promise<void> {
  const email = await requireUser();
  const id = text(form, "id");
  const accounts = ACCOUNTS.map((a) => a.id).filter((a) => form.get(`acc_${a}`));
  const { data: rows } = await db.from("competitor_reels").select("handle,analysed_at").eq("id", id).limit(1);
  if (!rows?.[0]) fail("/competitors", "That Reel is gone");
  const back = `/competitors/${rows![0].handle}`;
  if (!accounts.length) fail(back, "Pick at least one account to post it on");
  if (!rows![0].analysed_at) fail(back, "Save the analysis first: the engine recreates the Reel from it");
  const { error } = await db.from("competitor_reels").update({ status: "copy", account_ids: accounts, marked_by: email,
    marked_at: now(), error: null, updated_at: now() }).eq("id", id);
  if (error) fail(back, `Couldn't save: ${error.message}`);
  await db.from("activity").insert({ kind: "competitors",
    summary: `${email} asked to recreate @${rows![0].handle}'s Reel on ${accounts.length} account(s)` });
  revalidatePath(back);
  revalidatePath("/competitors");
}

export async function retry(form: FormData): Promise<void> {
  await requireUser();
  await db.from("competitor_reels").update({ status: "copy", error: null, updated_at: now() })
    .eq("id", text(form, "id")).eq("status", "failed");
  revalidatePath("/competitors");
}

export async function addCreator(form: FormData): Promise<void> {
  const email = await requireUser();
  const handle = text(form, "handle").replace(/^@/, "").replace(/^https?:\/\/(www\.)?instagram\.com\//, "")
    .replace(/[/?].*$/, "").toLowerCase();
  if (!HANDLE.test(handle)) fail("/competitors", "That doesn't look like an Instagram handle");
  const { error } = await db.from("creators").upsert({ handle, why: text(form, "why") || null, added_by: email,
    status: "active", error: null, last_checked: null }, { onConflict: "handle" });
  if (error) fail("/competitors", `Couldn't add: ${error.message}`);
  await db.from("activity").insert({ kind: "competitors", summary: `${email} added creator @${handle}` });
  await fetchCreator(handle).catch(() => 0);  // the hourly job retries if Instagram fails now
  revalidatePath("/competitors");
  redirect(`/competitors/${handle}`);
}

/** "Fetch Reels now" on a creator's page. */
export async function refreshCreator(form: FormData): Promise<void> {
  await requireUser();
  const handle = text(form, "handle").toLowerCase();
  const { data: known } = await db.from("creators").select("handle").eq("handle", handle).limit(1);
  if (!HANDLE.test(handle) || !known?.length) fail("/competitors", "Unknown creator");
  let problem = "";
  try {
    await fetchCreator(handle);
  } catch (e) {
    problem = e instanceof Error ? e.message : "Instagram lookup failed";
  }
  if (problem) fail(`/competitors/${handle}`, `Couldn't fetch Reels: ${problem}`);
  revalidatePath(`/competitors/${handle}`);
  revalidatePath("/competitors");
}

export async function removeCreator(form: FormData): Promise<void> {
  const email = await requireUser();
  const handle = text(form, "handle");
  await db.from("creators").update({ status: "removed" }).eq("handle", handle);
  await db.from("activity").insert({ kind: "competitors", summary: `${email} stopped tracking @${handle}` });
  revalidatePath("/competitors");
}
