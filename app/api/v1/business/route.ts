import { prisma } from "../../../../lib/db";

export const dynamic = "force-dynamic";
import { ApiError, ok, readJson, requireSession, route } from "../../../../lib/http";
import { businessUpdateSchema } from "../../../../lib/schemas";
import { can } from "../../../../lib/rbac";

// Public business profile (used by the website and receipts). Admins edit it.
export const GET = route(async () => {
  const business = await prisma.business.findFirst({
    orderBy: { createdAt: "asc" },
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
