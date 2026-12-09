import { can } from "../../../../lib/rbac";
import { prisma } from "../../../../lib/db";
import { ApiError, ok, readJson, requireSession, route } from "../../../../lib/http";
import { stocktakeStartSchema } from "../../../../lib/schemas";
import { lockBranch } from "../../../../lib/stock";
import { requireStockManager, stocktakeInclude } from "../../../../lib/purchasing";

// Stocktakes for this branch, newest first.
export const GET = route(async () => {
  const session = await requireSession();
  requireStockManager(session);
  return ok(
    await prisma.stocktake.findMany({
      where: { branchId: session.branchId },
      orderBy: { startedAt: "desc" },
      take: 50,
      include: { _count: { select: { lines: true } } },
    }),
  );
});

// Starts a count. Every active tracked product is listed with its on-hand quantity at this moment.
// Only one count can be open per branch.
export const POST = route(async (req) => {
  const session = await requireSession();
  if (!can.adjustStock(session.role)) throw new ApiError(403, "Forbidden");
  requireStockManager(session);
  const body = stocktakeStartSchema.parse(await readJson(req));

  const stocktake = await prisma.$transaction(async (tx) => {
    await lockBranch(tx, session.branchId);
    const open = await tx.stocktake.findFirst({ where: { branchId: session.branchId, status: "OPEN" }, select: { id: true } });
    if (open) throw new ApiError(409, "A stocktake is already open for this branch. Complete or cancel it first.");

    const products = await tx.product.findMany({
      where: { businessId: session.businessId, isActive: true, trackInventory: true },
      select: { id: true },
    });
    const stock = await tx.productStock.findMany({ where: { branchId: session.branchId }, select: { productId: true, quantity: true } });
    const onHand = new Map(stock.map((s) => [s.productId, s.quantity]));

    return tx.stocktake.create({
      data: {
        branchId: session.branchId,
        name: body.name,
        startedById: session.sub,
        lines: {
          create: products.map((p) => ({ productId: p.id, expectedQuantity: onHand.get(p.id) ?? 0 })),
        },
      },
      include: stocktakeInclude,
    });
  });
  return ok(stocktake, 201);
});
