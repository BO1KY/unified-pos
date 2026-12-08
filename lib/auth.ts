import { SignJWT, jwtVerify } from "jose";
import { cookies } from "next/headers";

export type Role = "ADMIN" | "MANAGER" | "CASHIER";

export type Session = {
  sub: string;
  name: string;
  role: Role;
  businessId: string;
  branchId: string;
};

export const SESSION_COOKIE = "pos_session"; // short-lived access JWT
export const REFRESH_COOKIE = "pos_refresh"; // opaque refresh token (hashed in DB)
export const ACCESS_TTL_SECONDS = 60 * 15;
export const REFRESH_TTL_DAYS = 14;

function secretKey() {
  const secret = process.env.JWT_SECRET;
  if (!secret || secret.length < 32) {
    throw new Error("JWT_SECRET must be set and at least 32 characters long");
  }
  return new TextEncoder().encode(secret);
}

export async function signSession(session: Session): Promise<string> {
  return new SignJWT({ ...session })
    .setProtectedHeader({ alg: "HS256" })
    .setIssuedAt()
    .setExpirationTime(`${ACCESS_TTL_SECONDS}s`)
    .sign(secretKey());
}

export async function readSession(token?: string | null): Promise<Session | null> {
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secretKey());
    return payload as unknown as Session;
  } catch {
    return null;
  }
}

export async function getSessionFromCookies(): Promise<Session | null> {
  const store = await cookies();
  return readSession(store.get(SESSION_COOKIE)?.value);
}

export async function getRefreshCookie(): Promise<string | undefined> {
  const store = await cookies();
  return store.get(REFRESH_COOKIE)?.value;
}

const secure = () => process.env.COOKIE_SECURE === "true";

export const accessCookieOptions = () => ({
  httpOnly: true,
  sameSite: "lax" as const,
  secure: secure(),
  path: "/",
  maxAge: ACCESS_TTL_SECONDS,
});

export const refreshCookieOptions = () => ({
  httpOnly: true,
  sameSite: "lax" as const,
  secure: secure(),
  path: "/",
  maxAge: REFRESH_TTL_DAYS * 24 * 60 * 60,
});
