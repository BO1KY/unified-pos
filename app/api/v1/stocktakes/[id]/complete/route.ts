import { can } from "../../../../../../lib/rbac";
import { prisma } from "../../../../../../lib/db";
import { ApiError, ok, requireSession, route } from "../../../../../../lib/http";
import { lockStocktake, requireStockManager } from "../../../../../../lib/purchasing";
import { moveStock } from "../../../../../../lib/stock";

type Ctx = { params: Promise<{ id: string }> };

// Makes on-hand stock match the counts. Each counted product gets one ADJUSTMENT row for the difference
// between its count and the quantity on hand at completion. Products that were not counted are left alone.
export const POST = route<Ctx>(async (_req, { params }) => {
  const session = await requireSession();
  if (!can.adjustStock(session.role)) throw new ApiError(403, "Forbidden");
  requireStockManager(session);
  const { id } = await params;

  const result = await prisma.$transaction(async (tx) => {
    const locked = await lockStocktake(tx, id, session.branchId);
    if (!locked) throw new ApiError(404, "Stocktake not found");
    if (locked.status !== "OPEN") throw new ApiError(409, "This stocktake is no longer open");

    const counted = await tx.stocktakeLine.findMany({
      where: { stocktakeId: id, countedQuantity: { not: null } },
      include: { product: { select: { name: true } } },
    });
    if (counted.length === 0) throw new ApiError(422, "Count at least one product before completing the stocktake");
    const total = await tx.stocktakeLine.count({ where: { stocktakeId: id } });
    const stocktake = await tx.stocktake.findUniqueOrThrow({ where: { id }, select: { name: true } });

    const changes = [];
    for (const line of counted) {
      const countedQuantity = line.countedQuantity!;
      // Lock the stock row so a sale cannot land between reading on-hand and writing the difference.
      const [row] = await tx.$queryRaw<{ quantity: number }[]>`SELECT "quantity" FROM "product_stock" WHERE "product_id" = ${line.productId} AND "branch_id" = ${session.branchId} FOR UPDATE`;
      const onHand = row?.quantity ?? 0;
      const change = countedQuantity - onHand;
      if (change !== 0) {
        await moveStock(tx, {
          productId: line.productId,
          branchId: session.branchId,
          userId: session.sub,
          change,
          type: "ADJUSTMENT",
          referenceId: id,
          notes: `Stocktake: ${stocktake.name}`,
        });
      }
      changes.push({
        productId: line.productId,
        name: line.product.name,
        expected: line.expectedQuantity,
        counted: countedQuantity,
        onHand,
        change,
      });
    }

    await tx.stocktake.update({
      where: { id },
      data: { status: "COMPLETED", completedById: session.sub, completedAt: new Date() },
    });
    return { adjusted: changes.filter((c) => c.change !== 0).length, notCounted: total - counted.length, changes };
  });
  return ok(result);
});
