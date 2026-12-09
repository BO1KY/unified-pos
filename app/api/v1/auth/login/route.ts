import bcrypt from "bcryptjs";
import { prisma } from "../../../../../lib/db";
import { ApiError, ok, readJson, route } from "../../../../../lib/http";
import { loginSchema } from "../../../../../lib/schemas";
import { issueSession } from "../../../../../lib/sessions";
import { clearLoginFailures, loginBlocked, recordLoginFailure } from "../../../../../lib/ratelimit";

function clientIp(req: Request) {
  return req.headers.get("x-forwarded-for")?.split(",")[0].trim() || "local";
}

export const POST = route(async (req) => {
  const { email, password } = loginSchema.parse(await readJson(req));
  const key = `login|${email.toLowerCase()}|${clientIp(req)}`;
  if (await loginBlocked(key)) throw new ApiError(429, "Too many failed attempts. Try again in 15 minutes.");

  const user = await prisma.user.findUnique({ where: { email: email.toLowerCase() } });
  // Same message for unknown email and wrong password, to avoid account enumeration.
  const valid = user && user.isActive && (await bcrypt.compare(password, user.passwordHash));
  if (!valid) {
    await recordLoginFailure(key);
    throw new ApiError(401, "Invalid email or password");
  }
  await clearLoginFailures(key);
  return issueSession(ok({ id: user.id, name: user.name, role: user.role }), user);
});
