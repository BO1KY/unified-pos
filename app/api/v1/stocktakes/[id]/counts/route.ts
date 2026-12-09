import { can } from "../../../../../../lib/rbac";
import { prisma } from "../../../../../../lib/db";
import { ApiError, ok, readJson, requireSession, route } from "../../../../../../lib/http";
import { stocktakeCountsSchema } from "../../../../../../lib/schemas";
import { requireStockManager, stocktakeInclude } from "../../../../../../lib/purchasing";

type Ctx = { params: Promise<{ id: string }> };

// Records counted quantities on an open stocktake. A product can be counted again until it is completed.
export const PUT = route<Ctx>(async (req, { params }) => {
  const session = await requireSession();
  if (!can.adjustStock(session.role)) throw new ApiError(403, "Forbidden");
  requireStockManager(session);
  const { id } = await params;
  const body = stocktakeCountsSchema.parse(await readJson(req));

  const stocktake = await prisma.stocktake.findFirst({ where: { id, branchId: session.branchId }, select: { id: true, status: true } });
  if (!stocktake) throw new ApiError(404, "Stocktake not found");
  if (stocktake.status !== "OPEN") throw new ApiError(409, "This stocktake is no longer open");

  const lines = await prisma.stocktakeLine.findMany({ where: { stocktakeId: id }, select: { id: true, productId: true } });
  const byProduct = new Map(lines.map((l) => [l.productId, l.id]));
  const unknown = body.counts.filter((c) => !byProduct.has(c.productId));
  if (unknown.length > 0) {
    throw new ApiError(422, "Some products are not part of this stocktake", { productIds: unknown.map((c) => c.productId) });
  }

  await prisma.$transaction(
    body.counts.map((c) =>
      prisma.stocktakeLine.update({ where: { id: byProduct.get(c.productId)! }, data: { countedQuantity: c.countedQuantity } }),
    ),
  );
  return ok(await prisma.stocktake.findUniqueOrThrow({ where: { id }, include: stocktakeInclude }));
});
