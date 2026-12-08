import { NextResponse } from "next/server";
import { getRefreshCookie } from "../../../../../lib/auth";
import { route } from "../../../../../lib/http";
import { clearSessionCookies, revokeRefreshToken } from "../../../../../lib/sessions";

export const POST = route(async () => {
  await revokeRefreshToken(await getRefreshCookie());
  return clearSessionCookies(NextResponse.json({ data: { ok: true } }));
});
