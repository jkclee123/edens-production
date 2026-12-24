import { NextResponse } from "next/server";
import { auth } from "@/auth";

// Routes that don't require authentication
const publicRoutes = ["/login", "/unauthorized", "/api/auth", "/offline", "/guest"];

export default auth((req) => {
  const { pathname } = req.nextUrl;

  // Allow public routes
  if (publicRoutes.some((route) => pathname.startsWith(route))) {
    return NextResponse.next();
  }

  // Check if user is authenticated
  if (!req.auth) {
    if (pathname === "/api/cdf") {
      return NextResponse.json({ error: "請重新登入。" }, { status: 401 });
    }
    const loginUrl = new URL("/login", req.url);
    // Keep the roll-call date if a notification opens an expired session.
    const date = req.nextUrl.searchParams.get("date");
    const callbackUrl =
      pathname === "/cdf/attendance" && date && /^\d{4}-\d{2}-\d{2}$/.test(date)
        ? `${pathname}?date=${date}`
        : pathname;
    loginUrl.searchParams.set("callbackUrl", callbackUrl);
    return NextResponse.redirect(loginUrl);
  }

  return NextResponse.next();
});

export const config = {
  matcher: [
    /*
     * Match all request paths except for the ones starting with:
     * - _next/static (static files)
     * - _next/image (image optimization files)
     * - favicon.ico (favicon file)
     * - sw.js / manifest.json / icons (PWA assets - must never be redirected,
     *   a redirected service worker script breaks registration permanently)
     * - public folder
     */
    "/((?!_next/static|_next/image|favicon.ico|sw.js|manifest.json|icons/|.*\\.(?:svg|png|jpg|jpeg|gif|webp|ico|js|json|webmanifest|txt|xml)$).*)",
  ],
};


