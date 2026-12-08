import { createHash, randomBytes } from "crypto";
import type { NextResponse } from "next/server";
import type { User } from "@prisma/client";
import { prisma } from "./db";
import {
  signSession,
  SESSION_COOKIE,
  REFRESH_COOKIE,
  REFRESH_TTL_DAYS,
  accessCookieOptions,
  refreshCookieOptions,
} from "./auth";

const hashToken = (raw: string) => createHash("sha256").update(raw).digest("hex");

async function createRefreshToken(userId: string): Promise<string> {
  const raw = randomBytes(32).toString("base64url");
  await prisma.refreshToken.create({
    data: {
      userId,
      tokenHash: hashToken(raw),
      expiresAt: new Date(Date.now() + REFRESH_TTL_DAYS * 24 * 60 * 60 * 1000),
    },
  });
  return raw;
}

export async function revokeRefreshToken(raw: string | undefined) {
  if (!raw) return;
  await prisma.refreshToken.updateMany({
    where: { tokenHash: hashToken(raw), revokedAt: null },
    data: { revokedAt: new Date() },
  });
}

// Sets both cookies on the response. `previousRefresh` is revoked so a terminal switching
// cashiers cannot keep using the previous identity's refresh token.
export async function issueSession(
  res: NextResponse,
  user: Pick<User, "id" | "name" | "role" | "businessId" | "branchId">,
  previousRefresh?: string,
) {
  await revokeRefreshToken(previousRefresh);
  const access = await signSession({
    sub: user.id,
    name: user.name,
    role: user.role,
    businessId: user.businessId,
    branchId: user.branchId,
  });
  const refresh = await createRefreshToken(user.id);
  res.cookies.set(SESSION_COOKIE, access, accessCookieOptions());
  res.cookies.set(REFRESH_COOKIE, refresh, refreshCookieOptions());
  return res;
}

// Atomically claims a refresh token. Only one caller can win; the loser gets null.
export async function rotateRefreshToken(raw: string): Promise<User | null> {
  const row = await prisma.refreshToken.findUnique({
    where: { tokenHash: hashToken(raw) },
    include: { user: true },
  });
  if (!row || row.revokedAt || row.expiresAt < new Date() || !row.user.isActive) return null;
  const claimed = await prisma.refreshToken.updateMany({
    where: { id: row.id, revokedAt: null },
    data: { revokedAt: new Date() },
  });
  return claimed.count === 1 ? row.user : null;
}

export function clearSessionCookies(res: NextResponse) {
  res.cookies.set(SESSION_COOKIE, "", { path: "/", maxAge: 0 });
  res.cookies.set(REFRESH_COOKIE, "", { path: "/", maxAge: 0 });
  return res;
}
