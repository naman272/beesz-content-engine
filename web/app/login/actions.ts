"use server";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { checkPassword, COOKIE, MAX_AGE, sign } from "@/lib/session";

export async function login(form: FormData) {
  const email = String(form.get("email") || "").trim().toLowerCase();
  const password = String(form.get("password") || "");
  if (!checkPassword(email, password)) {
    await new Promise((r) => setTimeout(r, 800));  // slow down guessing
    redirect("/login?error=1");
  }
  (await cookies()).set(COOKIE, await sign(email), { httpOnly: true, secure: process.env.NODE_ENV === "production",
    sameSite: "lax", path: "/", maxAge: MAX_AGE });
  redirect("/");
}

export async function logout() {
  (await cookies()).delete(COOKIE);
  redirect("/login");
}
