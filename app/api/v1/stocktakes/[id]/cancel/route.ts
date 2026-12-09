import { can } from "../../../../../../lib/rbac";
import { prisma } from "../../../../../../lib/db";
import { ApiError, ok, requireSession, route } from "../../../../../../lib/http";
import { lockStocktake, requireStockManager, stocktakeInclude } from "../../../../../../lib/purchasing";

type Ctx = { params: Promise<{ id: string }> };

// Abandons an open count. Nothing is adjusted.
export const POST = route<Ctx>(async (_req, { params }) => {
  const session = await requireSession();
  if (!can.adjustStock(session.role)) throw new ApiError(403, "Forbidden");
  requireStockManager(session);
  const { id } = await params;

  await prisma.$transaction(async (tx) => {
    const locked = await lockStocktake(tx, id, session.branchId);
    if (!locked) throw new ApiError(404, "Stocktake not found");
    if (locked.status !== "OPEN") throw new ApiError(409, "Only an open stocktake can be cancelled");
    await tx.stocktake.update({ where: { id }, data: { status: "CANCELLED", completedById: session.sub, completedAt: new Date() } });
  });
  return ok(await prisma.stocktake.findUniqueOrThrow({ where: { id }, include: stocktakeInclude }));
});
