import { NextResponse, type NextRequest } from "next/server";
import { COOKIE, verify } from "@/lib/session";

// Sends signed-out visitors to /login
export async function middleware(request: NextRequest) {
  if (process.env.AUTH_DISABLED === "1" && process.env.NODE_ENV !== "production") return NextResponse.next();
  if (request.nextUrl.pathname.startsWith("/login")) return NextResponse.next();
  if (await verify(request.cookies.get(COOKIE)?.value)) return NextResponse.next();
  if (request.nextUrl.pathname.startsWith("/api/"))  // uploads etc.: a clear error instead of an HTML redirect
    return NextResponse.json({ error: "You were logged out. Refresh the page and log in again." }, { status: 401 });
  return NextResponse.redirect(new URL("/login", request.url));
}

export const config = { matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"] };
