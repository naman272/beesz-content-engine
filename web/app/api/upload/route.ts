import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { uploadUrl } from "@/lib/r2";

// File types each upload purpose accepts (the bucket is public, so nothing else gets a link)
const ALLOWED: Record<string, string[]> = {
  footage: ["video/"], clip: ["video/"], reaction: ["video/"], hook_clip: ["video/"], background: ["image/"], music: ["audio/"],
  file: ["application/pdf", "image/", "text/", "application/vnd.openxmlformats", "application/json", "application/vnd.ms-excel"],
};

// Returns a short-lived upload link; the browser then PUTs the file straight to R2.
export async function POST(req: Request) {
  await requireUser();
  const { name, type, purpose } = await req.json();
  const p = String(purpose || "file");
  const kind = p.startsWith("library:") ? p.slice(8) : p;
  const allowed = ALLOWED[kind] || ALLOWED.file;
  if (type && !allowed.some((a) => String(type).startsWith(a)))  // some browsers send no type for .mov/.md
    return NextResponse.json({ error: "That file type can't be uploaded here" }, { status: 400 });
  const safe = String(name || "file").toLowerCase().replace(/[^a-z0-9._-]+/g, "-").slice(-80);
  const folder = p === "footage" ? "studio/footage" : p === "clip" ? "clips"
    : p.startsWith("library:") ? `library/raw/${kind.replace(/[^a-z_]/g, "")}` : "uploads";  // clips/ is kept (no 30-day cleanup)
  const key = `${folder}/${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}-${safe}`;
  return NextResponse.json({ key, url: await uploadUrl(key, type || "application/octet-stream") });
}
