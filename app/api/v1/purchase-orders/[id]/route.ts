import { prisma } from "../../../../../lib/db";
import { ApiError, ok, requireSession, route } from "../../../../../lib/http";
import { purchaseOrderInclude, requireStockManager } from "../../../../../lib/purchasing";

type Ctx = { params: Promise<{ id: string }> };

export const GET = route<Ctx>(async (_req, { params }) => {
  const session = await requireSession();
  requireStockManager(session);
  const { id } = await params;
  const order = await prisma.purchaseOrder.findFirst({
    where: { id, branchId: session.branchId },
    include: purchaseOrderInclude,
  });
  if (!order) throw new ApiError(404, "Purchase order not found");
  return ok(order);
});
