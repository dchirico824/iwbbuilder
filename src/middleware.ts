import { NextResponse } from "next/server";
import { auth } from "@/auth";

/** Everything except /login and the auth endpoints requires a Google session. */
export default auth((req) => {
  const { pathname } = req.nextUrl;
  const open = pathname.startsWith("/login") || pathname.startsWith("/api/auth");
  const devBypass = process.env.NODE_ENV !== "production" && !!process.env.DEV_LOGIN_AS;
  if (!open && !req.auth && !devBypass) {
    return NextResponse.redirect(new URL("/login", req.nextUrl));
  }
  return NextResponse.next();
});

export const config = { matcher: ["/((?!_next/static|_next/image|favicon.ico).*)"] };
