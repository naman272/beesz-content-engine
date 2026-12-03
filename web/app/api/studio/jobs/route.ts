import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { db } from "@/lib/db";

const FORMATS = ["reaction", "flash", "carousel", "chat", "myth_fact", "checklist", "animated", "explainer", "footage"];

export async function GET() {
  await requireUser();
  const { data, error } = await db.from("studio_jobs")
    .select("id,created_at,created_by,status,format,account_id,post,media_urls,error,finished_at")
    .order("created_at", { ascending: false }).limit(30);
  return NextResponse.json({ jobs: data || [], missing: !!error });
}

/** Queues a build; the Scheduler machine picks it up within a minute or two. */
export async function POST(req: Request) {
  const email = await requireUser();
  const { format, account, script, footage } = await req.json();
  if (!FORMATS.includes(format) || !/^acc[1-5]$/.test(account) || !String(script || "").trim()) {
    return NextResponse.json({ error: "Missing format, page or script" }, { status: 400 });
  }
  if (format === "footage" && !footage) return NextResponse.json({ error: "Upload footage first" }, { status: 400 });
  const { data, error } = await db.from("studio_jobs").insert({
    format, account_id: account, brief: script, footage_key: format === "footage" ? footage : null, created_by: email,
  }).select("id").single();
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  await db.from("activity").insert({ kind: "studio", summary: `${email} queued a ${format} post`, account_id: account });
  return NextResponse.json({ id: data.id });
}
