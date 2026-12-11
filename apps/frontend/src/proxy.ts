import { NextResponse, type NextRequest } from "next/server";

/*
 * Sends visitors without a session cookie to /login before the pharmacist
 * pages are served (Next.js 16 calls this file "proxy", formerly "middleware").
 *
 * This is a first, cheap check: it only sees that the "dwa_session" cookie is
 * there, not that it is valid (the API signs it, and the frontend does not
 * hold the secret). The real checks are GET /auth/me in RequireSession and the
 * backend, which answers 401 or 403 to every pharmacist request on its own.
 *
 * The cookie is set by the API, so this only works while the API and the site
 * share a host (localhost in dev, one parent domain in production). If they do
 * not, the cookie is never visible here and RequireSession is the only guard.
 */
const SESSION_COOKIE = "dwa_session";

export function proxy(request: NextRequest) {
  if (request.cookies.has(SESSION_COOKIE)) return NextResponse.next();
  const login = new URL("/login", request.url);
  login.searchParams.set("next", request.nextUrl.pathname + request.nextUrl.search);
  return NextResponse.redirect(login);
}

export const config = { matcher: ["/dashboard/:path*"] };
