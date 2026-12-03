"use server";
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { ACCOUNTS } from "@/lib/accounts";
import { fetchCreator } from "@/lib/instagram";
import { redirect } from "next/navigation";

const text = (form: FormData, k: string) => String(form.get(k) || "").trim();
const now = () => new Date().toISOString();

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
  if (error) throw new Error(error.message);
  revalidatePath(`/competitors/${handle}`);
  revalidatePath("/competitors");
}

/** Recreate an analysed Reel on the chosen accounts: the engine builds it within the hour. */
export async function recreate(form: FormData): Promise<void> {
  const email = await requireUser();
  const id = text(form, "id");
  const accounts = ACCOUNTS.map((a) => a.id).filter((a) => form.get(`acc_${a}`));
  if (!accounts.length) throw new Error("Pick at least one account to post it on");
  const { data: rows } = await db.from("competitor_reels").select("handle,analysed_at").eq("id", id).limit(1);
  if (!rows?.[0]?.analysed_at) throw new Error("Save the analysis first: the engine recreates the Reel from it");
  const { error } = await db.from("competitor_reels").update({ status: "copy", account_ids: accounts, marked_by: email,
    marked_at: now(), error: null, updated_at: now() }).eq("id", id);
  if (error) throw new Error(error.message);
  await db.from("activity").insert({ kind: "competitors",
    summary: `${email} asked to recreate @${rows[0].handle}'s Reel on ${accounts.length} account(s)` });
  revalidatePath(`/competitors/${rows[0].handle}`);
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
  if (!/^[a-z0-9._]{1,30}$/.test(handle)) throw new Error("That doesn't look like an Instagram handle");
  const { error } = await db.from("creators").upsert({ handle, why: text(form, "why") || null, added_by: email,
    status: "active", error: null, last_checked: null }, { onConflict: "handle" });
  if (error) throw new Error(error.message);
  await db.from("activity").insert({ kind: "competitors", summary: `${email} added creator @${handle}` });
  await fetchCreator(handle).catch(() => 0);  // the hourly job retries if Instagram fails now
  revalidatePath("/competitors");
  redirect(`/competitors/${handle}`);
}

/** "Fetch Reels now" on a creator's page. */
export async function refreshCreator(form: FormData): Promise<void> {
  await requireUser();
  const handle = text(form, "handle");
  await fetchCreator(handle);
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
