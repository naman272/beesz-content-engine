"use server";
import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { allowed, authClient } from "@/lib/auth";

export async function sendLink(form: FormData) {
  const email = String(form.get("email") || "").trim().toLowerCase();
  // Same reply either way, so the page doesn't reveal who has access
  if (allowed(email)) {
    const h = await headers();
    const origin = `${h.get("x-forwarded-proto") || "https"}://${h.get("host")}`;
    await (await authClient()).auth.signInWithOtp({ email, options: { emailRedirectTo: `${origin}/auth/callback`, shouldCreateUser: true } });
  }
  redirect("/login?sent=1");
}
