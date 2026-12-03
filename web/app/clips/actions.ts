"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { freshVideoUrl } from "@/lib/instagram";
import { putObject } from "@/lib/r2";

const text = (form: FormData, k: string) => String(form.get(k) || "").trim();
const num = (form: FormData, k: string) => (text(form, k) === "" ? null : Number(text(form, k)));
const tags = (form: FormData) => text(form, "tags").split(",").map((t) => t.trim().toLowerCase()).filter(Boolean);

/** "Save to clip stock" on a competitor Reel: download the video through the official API and keep it on R2. */
export async function saveReelToStock(form: FormData): Promise<void> {
  const email = await requireUser();
  const id = text(form, "id");
  const { data } = await db.from("competitor_reels").select("handle,permalink").eq("id", id).limit(1);
  const reel = data?.[0];
  if (!reel) return;
  const back = (msg: string) => redirect(`/competitors/${reel.handle}?clip_error=${encodeURIComponent(msg)}&clip_id=${id}#${id}`);
  const existing = await db.from("clips").select("id").eq("source_url", reel.permalink).eq("status", "active").limit(1);
  if (existing.data?.length) redirect(`/clips#${existing.data[0].id}`);
  const url = await freshVideoUrl(reel.handle, id).catch(() => null);
  if (!url) back("Instagram doesn't give out this video (usually licensed music). Download it another way and upload it on the Clip stock page.");
  const res = await fetch(url!);
  if (!res.ok) back("Couldn't download the video from Instagram, try again in a minute.");
  const clipId = crypto.randomUUID();
  const key = `clips/${clipId}.mp4`;
  await putObject(key, new Uint8Array(await res.arrayBuffer()), "video/mp4");
  const { error } = await db.from("clips").insert({ id: clipId, added_by: email, file_key: key, source_url: reel.permalink,
    source_handle: reel.handle, credit: `@${reel.handle}` });
  if (error) throw new Error(error.message);
  await db.from("activity").insert({ kind: "clips", summary: `${email} saved a clip from @${reel.handle}` });
  revalidatePath("/clips");
  redirect(`/clips#${clipId}`);
}

/** A clip the team uploaded (already on R2 under clips/). */
export async function addUploadedClip(key: string, name: string): Promise<{ id?: string; error?: string }> {
  const email = await requireUser();
  if (!key.startsWith("clips/")) return { error: "Bad upload" };
  const { data, error } = await db.from("clips").insert({ added_by: email, file_key: key, notes: `uploaded: ${name}` }).select("id");
  if (error) return { error: `Couldn't save: ${error.message}` };
  await db.from("activity").insert({ kind: "clips", summary: `${email} uploaded a clip: ${name}` });
  revalidatePath("/clips");
  return { id: data![0].id };
}

export async function updateClip(form: FormData): Promise<void> {
  await requireUser();
  const { error } = await db.from("clips").update({ speaker: text(form, "speaker") || null, credit: text(form, "credit") || null,
    tags: tags(form), start_s: num(form, "start_s"), end_s: num(form, "end_s"), notes: text(form, "notes") || null })
    .eq("id", text(form, "id"));
  if (error) throw new Error(error.message);
  revalidatePath("/clips");
}

export async function removeClip(form: FormData): Promise<void> {
  const email = await requireUser();
  await db.from("clips").update({ status: "removed" }).eq("id", text(form, "id"));
  await db.from("activity").insert({ kind: "clips", summary: `${email} removed a clip from the stock` });
  revalidatePath("/clips");
}
