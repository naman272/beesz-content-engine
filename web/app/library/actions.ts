"use server";
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";

const KINDS = ["background", "music", "reaction", "hook_clip"];
const cleanCategory = (c: string) => c.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40);

/** Files already uploaded to R2 (library/raw/...): the engine prepares them within ~10 minutes. */
export async function registerMedia(kind: string, category: string, files: { key: string; name: string }[],
  description = "", ownText = false): Promise<number> {
  const email = await requireUser();
  const cat = cleanCategory(category);
  if (!KINDS.includes(kind) || !cat) throw new Error("Pick a type and a category");
  if (kind === "hook_clip" && !description.trim()) throw new Error("Describe what happens in the hook clip");
  const rows = files.filter((f) => f.key.startsWith(`library/raw/${kind}/`))
    .map((f) => ({ added_by: email, kind, category: cat, name: f.name, raw_key: f.key,
      description: kind === "hook_clip" ? description.trim() : null, meta: kind === "hook_clip" ? { own_text: ownText } : {} }));
  const { error } = await db.from("media_items").insert(rows);
  if (error) throw new Error(error.message);
  await db.from("activity").insert({ kind: "library", summary: `${email} uploaded ${rows.length} ${kind.replace("_", " ")} file(s) to "${cat}"` });
  revalidatePath("/library");
  return rows.length;
}

export async function removeMedia(form: FormData): Promise<void> {
  await requireUser();
  await db.from("media_items").update({ status: "removed" }).eq("id", String(form.get("id")));
  revalidatePath("/library");
}

export async function describeMedia(form: FormData): Promise<void> {
  await requireUser();
  const id = String(form.get("id"));
  const { data } = await db.from("media_items").select("meta").eq("id", id).limit(1);
  await db.from("media_items").update({ description: String(form.get("description") || "").trim() || null,
    meta: { ...(data?.[0]?.meta || {}), own_text: form.get("own_text") === "on" } }).eq("id", id);
  revalidatePath("/library");
}
