import { NextResponse, type NextRequest } from "next/server";

/*
 * Optimistic check only: sends visitors without a session cookie straight to
 * the login page. The real check (is the cookie valid? does the admin still
 * exist?) happens in requireAdmin(), next to the data.
 */
export function proxy(request: NextRequest) {
  const { pathname } = request.nextUrl;
  if (pathname.startsWith("/admin/login")) return NextResponse.next();
  if (!request.cookies.has("ml_admin")) {
    return NextResponse.redirect(new URL("/admin/login", request.url));
  }
  return NextResponse.next();
}

export const config = {
  matcher: ["/admin", "/admin/:path*"],
};
