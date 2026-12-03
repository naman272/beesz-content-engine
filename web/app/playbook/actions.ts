"use server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";
import { asText, fromText, type Playbook, SECTIONS, setPath } from "@/lib/playbook";

async function latest(): Promise<Playbook | null> {
  const { data } = await db.from("playbook_versions").select("content").order("id", { ascending: false }).limit(1);
  return (data?.[0]?.content as Playbook) ?? null;
}

// Errors go back as ?error= (a thrown error's message is hidden in production)
const fail = (msg: string): never => redirect(`/playbook?error=${encodeURIComponent(msg)}`);

export async function savePlaybook(form: FormData): Promise<void> {
  const email = await requireUser();
  const current = await latest();
  if (!current) fail("No playbook saved yet");
  let next = current!;
  const changed: string[] = [];
  for (const s of SECTIONS) {
    const raw = form.get(`s:${s.key}`);
    if (raw === null) continue;
    const value = fromText(s, String(raw));
    if (!value.length) fail(`${s.label} can't be empty`);
    if (asText(current!, s) !== asText(setPath(current!, s.key, value), s)) {
      next = setPath(next, s.key, value);
      changed.push(s.label);
    }
  }
  if (!changed.length) fail("Nothing changed");
  next = { ...next, updated: new Date().toISOString().slice(0, 10) };
  const note = String(form.get("note") || "").trim() || `Changed: ${changed.join(", ")}`;
  const { error } = await db.from("playbook_versions").insert({ created_by: email, note, content: next });
  if (error) fail(`Couldn't save: ${error.message}`);
  await db.from("activity").insert({ kind: "playbook", summary: `${email} updated the playbook (${changed.join(", ")})` });
  revalidatePath("/playbook");
  redirect("/playbook?saved=1");
}

export async function decideProposal(form: FormData): Promise<void> {
  const email = await requireUser();
  const id = Number(form.get("id"));
  const accept = form.get("decision") === "accept";
  const { data: rows } = await db.from("playbook_proposals").select("*").eq("id", id).eq("status", "pending");
  const p = rows?.[0];
  if (!p) fail("That suggestion was already decided");
  if (accept) {
    const s = SECTIONS.find((x) => x.key === p.section);
    const current = await latest();
    if (!s || !current) fail("Can't apply that suggestion");
    const next = { ...setPath(current!, s!.key, fromText(s!, p.proposed)), updated: new Date().toISOString().slice(0, 10) };
    const { error } = await db.from("playbook_versions").insert({
      created_by: email, note: `Accepted from the weekly review: ${s!.label}. ${p.why}`, content: next });
    if (error) fail(`Couldn't save: ${error.message}`);
  }
  await db.from("playbook_proposals").update({ status: accept ? "accepted" : "rejected", decided_by: email,
    decided_at: new Date().toISOString() }).eq("id", id);
  await db.from("activity").insert({ kind: "playbook",
    summary: `${email} ${accept ? "accepted" : "rejected"} a playbook suggestion (${p.section})` });
  revalidatePath("/playbook");
}
