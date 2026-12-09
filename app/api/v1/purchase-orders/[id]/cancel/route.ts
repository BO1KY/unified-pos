import { can } from "../../../../../../lib/rbac";
import { prisma } from "../../../../../../lib/db";
import { ApiError, ok, requireSession, route } from "../../../../../../lib/http";
import { lockPurchaseOrder, purchaseOrderInclude, requireStockManager } from "../../../../../../lib/purchasing";

type Ctx = { params: Promise<{ id: string }> };

// Cancels a draft or sent order that has nothing received. Once stock has arrived, close the order instead.
export const POST = route<Ctx>(async (_req, { params }) => {
  const session = await requireSession();
  if (!can.managePurchasing(session.role)) throw new ApiError(403, "Forbidden");
  requireStockManager(session);
  const { id } = await params;

  const order = await prisma.$transaction(async (tx) => {
    const locked = await lockPurchaseOrder(tx, id, session.branchId);
    if (!locked) throw new ApiError(404, "Purchase order not found");
    if (locked.status !== "DRAFT" && locked.status !== "ORDERED") {
      throw new ApiError(409, "Only a draft or sent order can be cancelled");
    }
    const received = await tx.purchaseOrderLine.count({ where: { purchaseOrderId: id, quantityReceived: { gt: 0 } } });
    if (received > 0) throw new ApiError(409, "Stock has already been received on this order. Close it instead.");
    return tx.purchaseOrder.update({
      where: { id },
      data: { status: "CANCELLED", closedAt: new Date() },
      include: purchaseOrderInclude,
    });
  });
  return ok(order);
});
