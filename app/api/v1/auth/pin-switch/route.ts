import bcrypt from "bcryptjs";
import { prisma } from "../../../../../lib/db";
import { ApiError, ok, readJson, requireSession, route } from "../../../../../lib/http";
import { pinSchema } from "../../../../../lib/schemas";
import { getRefreshCookie } from "../../../../../lib/auth";
import { issueSession } from "../../../../../lib/sessions";
import { clearLoginFailures, loginBlocked, recordLoginFailure } from "../../../../../lib/ratelimit";

// Fast cashier switch on a POS terminal already logged in for this branch.
// The terminal's refresh token is replaced, so the session now belongs to the new cashier.
// Wrong PINs are throttled per branch and client address, the same limit as sign-in.
export const POST = route(async (req) => {
  const current = await requireSession();
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0].trim() || "local";
  const key = `pin|${current.branchId}|${ip}`;
  if (await loginBlocked(key)) throw new ApiError(429, "Too many wrong PINs. Wait 15 minutes, or sign in with a password.");

  const { pin } = pinSchema.parse(await readJson(req));
  const candidates = await prisma.user.findMany({
    where: { branchId: current.branchId, isActive: true, pinCodeHash: { not: null } },
  });
  let match = null;
  for (const u of candidates) {
    if (u.pinCodeHash && (await bcrypt.compare(pin, u.pinCodeHash))) {
      match = u;
      break;
    }
  }
  if (!match) {
    await recordLoginFailure(key);
    throw new ApiError(401, "PIN not recognised");
  }
  await clearLoginFailures(key);
  return issueSession(ok({ id: match.id, name: match.name, role: match.role }), match, await getRefreshCookie());
});
