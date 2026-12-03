// Signed login cookie (email + expiry, HMAC-SHA256 with SESSION_SECRET). Web Crypto, so it runs in middleware too.
export const COOKIE = "beesz_session";
export const MAX_AGE = 30 * 24 * 3600;

const enc = new TextEncoder();
const b64 = (buf: ArrayBuffer | Uint8Array) =>
  btoa(String.fromCharCode(...new Uint8Array(buf))).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

async function hmac(data: string): Promise<string> {
  const secret = process.env.SESSION_SECRET;
  if (!secret || secret.length < 32) throw new Error("SESSION_SECRET is missing or too short");
  const key = await crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
  return b64(await crypto.subtle.sign("HMAC", key, enc.encode(data)));
}

export async function sign(email: string): Promise<string> {
  const payload = b64(enc.encode(JSON.stringify({ email, exp: Math.floor(Date.now() / 1000) + MAX_AGE })));
  return `${payload}.${await hmac(payload)}`;
}

/** The email in a valid, unexpired session cookie, else null. */
export async function verify(token: string | undefined): Promise<string | null> {
  if (!token || !token.includes(".")) return null;
  const [payload, sig] = token.split(".");
  try {
    if ((await hmac(payload)) !== sig) return null;
    const data = JSON.parse(atob(payload.replace(/-/g, "+").replace(/_/g, "/")));
    if (!(data.exp > Date.now() / 1000)) return null;
    // Someone taken out of TEAM_LOGINS loses access right away, not when their cookie expires
    const team = teamEmails();
    return team.length && !team.includes(String(data.email).toLowerCase()) ? null : String(data.email);
  } catch {
    return null;
  }
}

function teamEmails(): string[] {
  return (process.env.TEAM_LOGINS || "").split(",").map((p) => p.slice(0, p.indexOf(":")).trim().toLowerCase()).filter(Boolean);
}

/** TEAM_LOGINS="email:password,email:password" (Vercel env). */
export function checkPassword(email: string, password: string): boolean {
  const pairs = (process.env.TEAM_LOGINS || "").split(",").map((p) => p.trim()).filter(Boolean);
  let ok = false;
  for (const pair of pairs) {
    const i = pair.indexOf(":");
    const e = pair.slice(0, i).trim().toLowerCase(), p = pair.slice(i + 1);
    // compare every entry fully so timing doesn't reveal which emails exist
    const same = e === email && p.length === password.length && [...p].every((c, k) => c === password[k]);
    ok = ok || same;
  }
  return ok;
}
