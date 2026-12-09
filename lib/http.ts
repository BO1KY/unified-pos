import { NextResponse } from "next/server";
import { ZodError } from "zod";
import { Prisma } from "@prisma/client";
import { getSessionFromCookies, type Role, type Session } from "./auth";

export class ApiError extends Error {
  constructor(public status: number, message: string, public details?: unknown) {
    super(message);
  }
}

export function ok<T>(data: T, status = 200) {
  return NextResponse.json({ data }, { status });
}

export function fail(status: number, message: string, details?: unknown) {
  return NextResponse.json({ error: { message, details } }, { status });
}

export async function requireSession(roles?: Role[]): Promise<Session> {
  const session = await getSessionFromCookies();
  if (!session) throw new ApiError(401, "Not authenticated");
  if (roles && !roles.includes(session.role)) throw new ApiError(403, "Forbidden");
  return session;
}

type Handler<C> = (req: Request, ctx: C) => Promise<NextResponse>;

// Public endpoints are called by other websites (the storefront, the embed widget, a merged site).
// They use no cookies and return only public data, so any origin may read them.
export const PUBLIC_CORS: Record<string, string> = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type",
  "Access-Control-Max-Age": "600",
};

// Answers the browser's preflight check for a public endpoint.
export function publicPreflight() {
  return new NextResponse(null, { status: 204, headers: PUBLIC_CORS });
}

function errorResponse(err: unknown): NextResponse {
  if (err instanceof ApiError) return fail(err.status, err.message, err.details);
  if (err instanceof ZodError) return fail(422, "Validation failed", err.flatten());
  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    if (err.code === "P2002") return fail(409, "A record with this value already exists");
    if (err.code === "P2025") return fail(404, "Record not found");
  }
  console.error("[api]", err);
  return fail(500, "Internal server error");
}

// Wraps a route handler so thrown errors become consistent JSON responses.
// With { cors: true } every response, errors included, carries the public CORS headers, so another
// site's script can read the message instead of a network error.
export function route<C = unknown>(handler: Handler<C>, opts: { cors?: boolean } = {}): Handler<C> {
  return async (req, ctx) => {
    let res: NextResponse;
    try {
      res = await handler(req, ctx);
    } catch (err) {
      res = errorResponse(err);
    }
    if (opts.cors) for (const [k, v] of Object.entries(PUBLIC_CORS)) res.headers.set(k, v);
    return res;
  };
}

export async function readJson<T = unknown>(req: Request): Promise<T> {
  try {
    return (await req.json()) as T;
  } catch {
    throw new ApiError(400, "Request body must be valid JSON");
  }
}
