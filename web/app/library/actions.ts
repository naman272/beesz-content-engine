"use server";
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";

const KINDS = ["background", "music", "reaction", "hook_clip"];
const cleanCategory = (c: string) => c.toLowerCase().trim().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40);

/** Files already uploaded to R2 (library/raw/...): the engine prepares them within ~10 minutes. */
export async function registerMedia(kind: string, category: string, files: { key: string; name: string }[],
  description = ""): Promise<{ count?: number; error?: string }> {
  const email = await requireUser();
  const cat = cleanCategory(category);
  // Returned, not thrown: a thrown error's message is hidden in production
  if (!KINDS.includes(kind) || !cat) return { error: "Pick a type and a category" };
  if (kind === "hook_clip" && !description.trim()) return { error: "Describe what happens in the hook clip" };
  const rows = files.filter((f) => f.key.startsWith(`library/raw/${kind}/`))
    .map((f) => ({ added_by: email, kind, category: cat, name: f.name, raw_key: f.key,
      description: kind === "hook_clip" ? description.trim() : null }));
  const { error } = await db.from("media_items").insert(rows);
  if (error) return { error: `Couldn't save: ${error.message}` };
  await db.from("activity").insert({ kind: "library", summary: `${email} uploaded ${rows.length} ${kind.replace("_", " ")} file(s) to "${cat}"` });
  revalidatePath("/library");
  return { count: rows.length };
}

export async function removeMedia(form: FormData): Promise<void> {
  await requireUser();
  await db.from("media_items").update({ status: "removed" }).eq("id", String(form.get("id")));
  revalidatePath("/library");
}

export async function describeMedia(form: FormData): Promise<void> {
  await requireUser();
  await db.from("media_items").update({ description: String(form.get("description") || "").trim() || null })
    .eq("id", String(form.get("id")));
  revalidatePath("/library");
}
