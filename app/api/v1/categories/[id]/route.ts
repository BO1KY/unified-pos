import { prisma } from "../../../../../lib/db";
import { ApiError, ok, readJson, requireSession, route } from "../../../../../lib/http";
import { categoryUpdateSchema } from "../../../../../lib/schemas";
import { can } from "../../../../../lib/rbac";

type Ctx = { params: Promise<{ id: string }> };

export const PATCH = route<Ctx>(async (req, { params }) => {
  const session = await requireSession();
  if (!can.manageProducts(session.role)) throw new ApiError(403, "Forbidden");
  const { id } = await params;
  const { name } = categoryUpdateSchema.parse(await readJson(req));
  const existing = await prisma.category.findFirst({ where: { id, businessId: session.businessId } });
  if (!existing) throw new ApiError(404, "Category not found");
  return ok(await prisma.category.update({ where: { id }, data: { name } }));
});

// Categories in use cannot be deleted; move their products first.
export const DELETE = route<Ctx>(async (_req, { params }) => {
  const session = await requireSession();
  if (!can.manageProducts(session.role)) throw new ApiError(403, "Forbidden");
  const { id } = await params;
  const existing = await prisma.category.findFirst({ where: { id, businessId: session.businessId }, include: { _count: { select: { products: true } } } });
  if (!existing) throw new ApiError(404, "Category not found");
  if (existing._count.products > 0) throw new ApiError(409, `Category has ${existing._count.products} product(s). Move them first.`);
  await prisma.category.delete({ where: { id } });
  return ok({ deleted: true });
});
