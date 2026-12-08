import { z } from "zod";
import { prisma } from "../../../../lib/db";
import { ApiError, ok, readJson, requireSession, route } from "../../../../lib/http";
import { can } from "../../../../lib/rbac";

export const GET = route(async () => {
  const session = await requireSession();
  return ok(await prisma.category.findMany({ where: { businessId: session.businessId }, orderBy: { name: "asc" } }));
});

export const POST = route(async (req) => {
  const session = await requireSession();
  if (!can.manageProducts(session.role)) throw new ApiError(403, "Forbidden");
  const { name } = z.object({ name: z.string().min(1).max(100) }).parse(await readJson(req));
  return ok(await prisma.category.create({ data: { name, businessId: session.businessId } }), 201);
});
