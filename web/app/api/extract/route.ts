import { NextResponse } from "next/server";
import type Anthropic from "@anthropic-ai/sdk";
import ExcelJS from "exceljs";
import mammoth from "mammoth";
import { requireUser } from "@/lib/auth";
import { claude, MODEL, textOf } from "@/lib/claude";
import { db } from "@/lib/db";
import { readObject } from "@/lib/r2";

export const maxDuration = 300;

const SCHEMA = {
  type: "object", additionalProperties: false, required: ["items"],
  properties: { items: { type: "array", items: {
    type: "object", additionalProperties: false,
    required: ["title", "body", "facts", "tags", "region", "expires_at", "source_url"],
    properties: {
      title: { type: "string" }, body: { type: "string" },
      facts: { type: "array", items: { type: "object", additionalProperties: false, required: ["claim"], properties: { claim: { type: "string" } } } },
      tags: { type: "array", items: { type: "string" } }, region: { type: "string" },
      expires_at: { type: ["string", "null"] }, source_url: { type: ["string", "null"] },
    } } } },
};

const PROMPT = `Extract everything in this material that a startup founder would find useful: funding and programs open now,
playbooks with real numbers, tools, free repos, rules and policy changes, benchmarks, templates, anything specific.
One item per distinct thing. Each item: a factual title, 2-4 sentences on what it is and why a founder cares, facts
(short claims with the exact numbers, names and dates as written in the material), free-form tags, region
(global, india, us, ...), expires_at (YYYY-MM-DD deadline or end date, or null), source_url (a link the material gives
for that item, or null). Only what the material says; skip generic advice and anything you can't tie to the material.`;

async function sheetText(buf: Buffer): Promise<string> {
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf as unknown as ArrayBuffer);
  const out: string[] = [];
  wb.eachSheet((ws) => {
    out.push(`## Sheet: ${ws.name}`);
    ws.eachRow((row) => out.push((row.values as unknown[]).slice(1).map((v) => (v == null ? "" : String(typeof v === "object" ? JSON.stringify(v) : v))).join(" | ")));
  });
  return out.join("\n");
}

async function pageText(url: string): Promise<string> {
  const res = await fetch(url, { headers: { "User-Agent": "Mozilla/5.0 (compatible; BeeszKnowledgeBot/1.0)" } });
  if (!res.ok) throw new Error(`The link returned ${res.status}`);
  if ((res.headers.get("content-type") || "").includes("pdf")) return "";
  const html = await res.text();
  return html.replace(/<(script|style|noscript)[^>]*>[\s\S]*?<\/\1>/gi, " ").replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ").replace(/&amp;/g, "&").replace(/\s+/g, " ").slice(0, 150_000);
}

export async function POST(req: Request) {
  const email = await requireUser();
  const { key, name, type, url } = await req.json();
  if (!url && !String(key || "").startsWith("uploads/")) return NextResponse.json({ error: "Bad upload" }, { status: 400 });
  if (url) {
    try { new URL(url); } catch { return NextResponse.json({ error: "That link doesn't look right" }, { status: 400 }); }
  }
  const label = url || name || "file";
  let content: Anthropic.ContentBlockParam[] = [];
  try {
    if (url) {
      const text = await pageText(url);
      if (!text) throw new Error("That link is a PDF: download it and upload the file instead");
      content = [{ type: "text", text: `Page: ${url}\n\n${text}` }];
    } else {
      const buf = await readObject(key);
      const lower = String(name || "").toLowerCase();
      if (type === "application/pdf" || lower.endsWith(".pdf")) {
        content = [{ type: "document", source: { type: "base64", media_type: "application/pdf", data: buf.toString("base64") } }];
      } else if (String(type).startsWith("image/")) {
        const media = (["image/png", "image/jpeg", "image/gif", "image/webp"].includes(type) ? type : "image/png") as "image/png";
        content = [{ type: "image", source: { type: "base64", media_type: media, data: buf.toString("base64") } }];
      } else if (lower.endsWith(".docx")) {
        content = [{ type: "text", text: (await mammoth.extractRawText({ buffer: buf })).value }];
      } else if (lower.endsWith(".xlsx")) {
        content = [{ type: "text", text: await sheetText(buf) }];
      } else {
        content = [{ type: "text", text: buf.toString("utf8").slice(0, 300_000) }];  // csv, txt, md, json
      }
    }
  } catch (e) {
    return NextResponse.json({ error: e instanceof Error ? e.message : "Couldn't read that" }, { status: 400 });
  }

  type Item = { title: string; body: string; facts: { claim: string }[]; tags: string[]; region: string;
    expires_at: string | null; source_url: string | null };
  let items: Item[];
  try {
    const msg = await claude.messages.stream({
      model: MODEL, max_tokens: 32000,
      output_config: { effort: "medium", format: { type: "json_schema", schema: SCHEMA } },
      messages: [{ role: "user", content: [...content, { type: "text", text: `${PROMPT}\n\nMaterial: ${label}` }] }],
    }).finalMessage();
    if (msg.stop_reason === "max_tokens")
      return NextResponse.json({ error: "That file is too long to read in one go. Split it into smaller files." }, { status: 400 });
    items = (JSON.parse(textOf(msg) || "{}").items || []) as Item[];
  } catch (e) {
    const m = e instanceof Error ? e.message : "";
    return NextResponse.json({ error: /too large|too long|exceed/i.test(m) ? "That file is too big. Try a smaller one."
      : "Claude couldn't read that right now. Try again in a minute." }, { status: 502 });
  }
  if (!items.length) return NextResponse.json({ count: 0, titles: [] });

  const host = url ? new URL(url).hostname.replace(/^www\./, "") : null;
  const rows = items.map((i) => ({
    title: i.title.slice(0, 300), body: i.body, facts: i.facts,
    tags: Array.from(new Set([...i.tags.map((t) => t.toLowerCase().trim()).filter(Boolean), "from-file"])),
    source_url: i.source_url || url || null, source_name: host || name || null, region: (i.region || "global").toLowerCase(),
    // The team gave us this material, so its items are trusted as given
    added_by: email, verified: true, verify_note: `extracted from ${label}`,
    expires_at: i.expires_at && /^\d{4}-\d{2}-\d{2}/.test(i.expires_at) ? i.expires_at.slice(0, 10) : null,
  }));
  const { error } = await db.from("knowledge").upsert(rows, { onConflict: "source_url,title", ignoreDuplicates: true });
  if (error) return NextResponse.json({ error: error.message }, { status: 500 });
  await db.from("activity").insert({ kind: "knowledge", summary: `${email} added ${rows.length} items from ${label}` });
  return NextResponse.json({ count: rows.length, titles: rows.map((r) => r.title) });
}
