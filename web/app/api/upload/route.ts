import { NextResponse } from "next/server";
import { requireUser } from "@/lib/auth";
import { uploadUrl } from "@/lib/r2";

// Returns a short-lived upload link; the browser then PUTs the file straight to R2.
export async function POST(req: Request) {
  await requireUser();
  const { name, type, purpose } = await req.json();
  const safe = String(name || "file").toLowerCase().replace(/[^a-z0-9._-]+/g, "-").slice(-80);
  const folder = purpose === "footage" ? "studio/footage" : purpose === "clip" ? "clips"
    : String(purpose).startsWith("library:") ? `library/raw/${String(purpose).slice(8).replace(/[^a-z_]/g, "")}` : "uploads";  // clips/ is kept (no 30-day cleanup)
  const key = `${folder}/${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}-${safe}`;
  return NextResponse.json({ key, url: await uploadUrl(key, type || "application/octet-stream") });
}
