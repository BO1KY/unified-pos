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

// Wraps a route handler so thrown errors become consistent JSON responses.
export function route<C = unknown>(handler: Handler<C>): Handler<C> {
  return async (req, ctx) => {
    try {
      return await handler(req, ctx);
    } catch (err) {
      if (err instanceof ApiError) return fail(err.status, err.message, err.details);
      if (err instanceof ZodError) return fail(422, "Validation failed", err.flatten());
      if (err instanceof Prisma.PrismaClientKnownRequestError) {
        if (err.code === "P2002") return fail(409, "A record with this value already exists");
        if (err.code === "P2025") return fail(404, "Record not found");
      }
      console.error("[api]", err);
      return fail(500, "Internal server error");
    }
  };
}

export async function readJson<T = unknown>(req: Request): Promise<T> {
  try {
    return (await req.json()) as T;
  } catch {
    throw new ApiError(400, "Request body must be valid JSON");
  }
}
