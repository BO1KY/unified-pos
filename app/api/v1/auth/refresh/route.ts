import { NextResponse } from "next/server";
import { ok, route } from "../../../../../lib/http";
import { getRefreshCookie } from "../../../../../lib/auth";
import { clearSessionCookies, issueSession, rotateRefreshToken } from "../../../../../lib/sessions";

// Exchanges the refresh cookie for a new access token and a rotated refresh token.
export const POST = route(async () => {
  const raw = await getRefreshCookie();
  const user = raw ? await rotateRefreshToken(raw) : null;
  if (!user) {
    return clearSessionCookies(NextResponse.json({ error: { message: "Session expired" } }, { status: 401 }));
  }
  return issueSession(ok({ id: user.id, name: user.name, role: user.role }), user);
});
