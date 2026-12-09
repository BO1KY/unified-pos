import { can } from "../../../../../../lib/rbac";
import { prisma } from "../../../../../../lib/db";
import { ApiError, ok, requireSession, route } from "../../../../../../lib/http";
import { lockPurchaseOrder, purchaseOrderInclude, requireStockManager } from "../../../../../../lib/purchasing";

type Ctx = { params: Promise<{ id: string }> };

// Closes a partly received order when the rest will not arrive (short delivery). Whatever is still
// outstanding is dropped from the order; the order is then RECEIVED with a closed date.
export const POST = route<Ctx>(async (_req, { params }) => {
  const session = await requireSession();
  if (!can.managePurchasing(session.role)) throw new ApiError(403, "Forbidden");
  requireStockManager(session);
  const { id } = await params;

  const order = await prisma.$transaction(async (tx) => {
    const locked = await lockPurchaseOrder(tx, id, session.branchId);
    if (!locked) throw new ApiError(404, "Purchase order not found");
    if (locked.status !== "PARTIAL") throw new ApiError(409, "Only a partly received order can be closed short");
    return tx.purchaseOrder.update({
      where: { id },
      data: { status: "RECEIVED", closedAt: new Date() },
      include: purchaseOrderInclude,
    });
  });
  return ok(order);
});
