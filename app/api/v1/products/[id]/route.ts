import { prisma } from "../../../../../lib/db";
import { ApiError, ok, readJson, requireSession, route } from "../../../../../lib/http";
import { productUpdateSchema } from "../../../../../lib/schemas";
import { productDto } from "../../../../../lib/dto";
import { can } from "../../../../../lib/rbac";

type Ctx = { params: Promise<{ id: string }> };

export const PATCH = route<Ctx>(async (req, { params }) => {
  const session = await requireSession();
  if (!can.manageProducts(session.role)) throw new ApiError(403, "Forbidden");
  const { id } = await params;
  const body = productUpdateSchema.parse(await readJson(req));
  const existing = await prisma.product.findFirst({ where: { id, businessId: session.businessId } });
  if (!existing) throw new ApiError(404, "Product not found");
  const product = await prisma.product.update({ where: { id }, data: body });
  return ok(productDto(product, session.role));
});
