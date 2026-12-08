import bcrypt from "bcryptjs";
import { prisma } from "../../../../../lib/db";
import { ApiError, ok, readJson, requireSession, route } from "../../../../../lib/http";
import { pinSchema } from "../../../../../lib/schemas";
import { getRefreshCookie } from "../../../../../lib/auth";
import { issueSession } from "../../../../../lib/sessions";

// Fast cashier switch on a POS terminal already logged in for this branch.
// The terminal's refresh token is replaced, so the session now belongs to the new cashier.
export const POST = route(async (req) => {
  const current = await requireSession();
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
  if (!match) throw new ApiError(401, "PIN not recognised");
  return issueSession(ok({ id: match.id, name: match.name, role: match.role }), match, await getRefreshCookie());
});
