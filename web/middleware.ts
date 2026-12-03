import { NextResponse, type NextRequest } from "next/server";
import { COOKIE, verify } from "@/lib/session";

// Sends signed-out visitors to /login
export async function middleware(request: NextRequest) {
  if (process.env.AUTH_DISABLED === "1" && process.env.NODE_ENV !== "production") return NextResponse.next();
  if (request.nextUrl.pathname.startsWith("/login")) return NextResponse.next();
  if (await verify(request.cookies.get(COOKIE)?.value)) return NextResponse.next();
  return NextResponse.redirect(new URL("/login", request.url));
}

export const config = { matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"] };
