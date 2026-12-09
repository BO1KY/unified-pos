import { prisma } from "../../../../../lib/db";
import { ApiError, ok, requireSession, route } from "../../../../../lib/http";
import { requireStockManager, stocktakeInclude } from "../../../../../lib/purchasing";

type Ctx = { params: Promise<{ id: string }> };

export const GET = route<Ctx>(async (_req, { params }) => {
  const session = await requireSession();
  requireStockManager(session);
  const { id } = await params;
  const stocktake = await prisma.stocktake.findFirst({ where: { id, branchId: session.branchId }, include: stocktakeInclude });
  if (!stocktake) throw new ApiError(404, "Stocktake not found");
  return ok(stocktake);
});
