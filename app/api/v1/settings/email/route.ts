import { prisma } from "../../../../../lib/db";
import { ApiError, ok, requireSession, route } from "../../../../../lib/http";
import { mailStatus } from "../../../../../lib/mail";
import { can } from "../../../../../lib/rbac";

// Email set-up status for the admin screen. Set-up itself is done in .env, never in the database.
export const GET = route(async () => {
  const session = await requireSession();
  if (!can.manageBusiness(session.role)) throw new ApiError(403, "Forbidden");
  const business = await prisma.business.findFirstOrThrow({ orderBy: { createdAt: "asc" }, select: { email: true } });
  return ok({ ...mailStatus(), defaultRecipient: business.email });
});
