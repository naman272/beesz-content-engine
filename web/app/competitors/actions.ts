"use server";
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { ACCOUNTS } from "@/lib/accounts";

const text = (form: FormData, k: string) => String(form.get(k) || "").trim();

/** Team marks a Reel to copy: the engine remakes it for the chosen accounts within the hour. */
export async function markCopy(form: FormData): Promise<void> {
  const email = await requireUser();
  const id = text(form, "id");
  const accounts = ACCOUNTS.map((a) => a.id).filter((a) => form.get(`acc_${a}`));
  if (!accounts.length) throw new Error("Pick at least one account to post it on");
  const { data, error } = await db.from("competitor_reels").update({
    status: "copy", about: text(form, "about"), what_worked: text(form, "what_worked"),
    what_to_copy: text(form, "what_to_copy"), account_ids: accounts, marked_by: email,
    marked_at: new Date().toISOString(), error: null, updated_at: new Date().toISOString(),
  }).eq("id", id).select("handle,permalink");
  if (error) throw new Error(error.message);
  await db.from("activity").insert({ kind: "competitors",
    summary: `${email} marked @${data?.[0]?.handle}'s Reel to copy on ${accounts.length} account(s)` });
  revalidatePath("/competitors");
}

export async function setStatus(form: FormData): Promise<void> {
  await requireUser();
  const status = text(form, "status");
  if (!["new", "skipped", "copy"].includes(status)) return;
  await db.from("competitor_reels").update({ status, updated_at: new Date().toISOString() }).eq("id", text(form, "id"));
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
  revalidatePath("/competitors");
}

export async function removeCreator(form: FormData): Promise<void> {
  const email = await requireUser();
  const handle = text(form, "handle");
  await db.from("creators").update({ status: "removed" }).eq("handle", handle);
  await db.from("activity").insert({ kind: "competitors", summary: `${email} stopped tracking @${handle}` });
  revalidatePath("/competitors");
}
