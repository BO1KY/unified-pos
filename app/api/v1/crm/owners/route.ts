import { prisma } from "../../../../../lib/db";
import { ApiError, ok, requireSession, route } from "../../../../../lib/http";
import { can } from "../../../../../lib/rbac";

// Active staff who can own a lead or be assigned an activity. Names and roles only, no contact details.
export const GET = route(async () => {
  const session = await requireSession();
  if (!can.manageCrm(session.role)) throw new ApiError(403, "Forbidden");
  return ok(
    await prisma.user.findMany({
      where: { businessId: session.businessId, isActive: true },
      select: { id: true, name: true, role: true },
      orderBy: { name: "asc" },
    }),
  );
});
