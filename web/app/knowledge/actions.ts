"use server";
import { revalidatePath } from "next/cache";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";

export async function addItem(form: FormData) {
  const email = await requireUser();
  const text = (k: string) => String(form.get(k) || "").trim();
  const title = text("title");
  if (!title) return;
  const facts = text("facts").split("\n").map((l) => l.replace(/^[-•*]\s*/, "").trim()).filter(Boolean)
    .map((claim) => ({ claim }));
  const tags = text("tags").split(",").map((t) => t.trim().toLowerCase()).filter(Boolean);
  const url = text("source_url");
  // Items people add are trusted as given (no verification step)
  const { error } = await db.from("knowledge").insert({
    title, body: text("body") || title, facts, tags, source_url: url || null,
    source_name: url ? new URL(url).hostname.replace(/^www\./, "") : null, region: text("region") || "global",
    added_by: email, verified: true, verify_note: "added by a person", expires_at: text("expires_at") || null,
  });
  if (error) throw new Error(error.message);
  await db.from("activity").insert({ kind: "knowledge", summary: `${email} added: ${title}` });
  revalidatePath("/knowledge");
}

export async function removeItem(form: FormData) {
  const email = await requireUser();
  const id = Number(form.get("id"));
  const { data } = await db.from("knowledge").update({ status: "deleted" }).eq("id", id).select("title");
  await db.from("activity").insert({ kind: "knowledge", summary: `${email} removed: ${data?.[0]?.title || id}` });
  revalidatePath("/knowledge");
}
