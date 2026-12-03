import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { COOKIE, verify } from "./session";

export const authDisabled = () => process.env.AUTH_DISABLED === "1" && process.env.NODE_ENV !== "production";

/** The signed-in team member's email; sends everyone else to the login page. */
export async function requireUser(): Promise<string> {
  if (authDisabled()) return "local@preview";
  const email = await verify((await cookies()).get(COOKIE)?.value);
  if (!email) redirect("/login");
  return email;
}
