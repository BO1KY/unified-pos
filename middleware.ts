import { NextResponse, type NextRequest } from "next/server";
import { jwtVerify } from "jose";

const SESSION_COOKIE = "pos_session";
const REFRESH_COOKIE = "pos_refresh";

// Gate for /app/*. A valid access token passes. An expired one still passes when a refresh
// cookie exists: the page then refreshes silently on its first API call. Real authorisation
// happens in every API route, so this is only a UX gate.
export async function middleware(req: NextRequest) {
  const access = req.cookies.get(SESSION_COOKIE)?.value;
  const hasRefresh = Boolean(req.cookies.get(REFRESH_COOKIE)?.value);
  let accessValid = false;
  if (access && process.env.JWT_SECRET) {
    try {
      await jwtVerify(access, new TextEncoder().encode(process.env.JWT_SECRET));
      accessValid = true;
    } catch {
      accessValid = false;
    }
  }
  if (!accessValid && !hasRefresh) {
    const url = new URL("/login", req.url);
    url.searchParams.set("next", req.nextUrl.pathname);
    return NextResponse.redirect(url);
  }
  return NextResponse.next();
}

export const config = { matcher: ["/app/:path*"] };
