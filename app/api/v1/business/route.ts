import { prisma } from "../../../../lib/db";

export const dynamic = "force-dynamic";
import { ApiError, ok, readJson, requireSession, route } from "../../../../lib/http";
import { businessUpdateSchema } from "../../../../lib/schemas";
import { can } from "../../../../lib/rbac";

// Full business profile for signed-in staff (it includes the tax ID and branch details). Admins edit it.
// Visitors and other websites use /api/v1/public/business, which carries only what a customer should see.
export const GET = route(async () => {
  const session = await requireSession();
  const business = await prisma.business.findFirst({
    where: { id: session.businessId },
    include: { branches: { select: { id: true, code: true, name: true, address: true, phone: true } } },
  });
  return ok(business);
});

export const PATCH = route(async (req) => {
  const session = await requireSession();
  if (!can.manageBusiness(session.role)) throw new ApiError(403, "Forbidden");
  const body = businessUpdateSchema.parse(await readJson(req));
  return ok(await prisma.business.update({ where: { id: session.businessId }, data: body }));
});
