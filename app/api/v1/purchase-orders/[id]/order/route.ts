import { can } from "../../../../../../lib/rbac";
import { prisma } from "../../../../../../lib/db";
import { ApiError, ok, requireSession, route } from "../../../../../../lib/http";
import { purchaseOrderInclude, requireStockManager } from "../../../../../../lib/purchasing";

type Ctx = { params: Promise<{ id: string }> };

// Sends a draft order to the supplier. No stock moves yet.
export const POST = route<Ctx>(async (_req, { params }) => {
  const session = await requireSession();
  if (!can.managePurchasing(session.role)) throw new ApiError(403, "Forbidden");
  requireStockManager(session);
  const { id } = await params;
  const result = await prisma.purchaseOrder.updateMany({
    where: { id, branchId: session.branchId, status: "DRAFT" },
    data: { status: "ORDERED", orderedAt: new Date() },
  });
  if (result.count !== 1) {
    const exists = await prisma.purchaseOrder.findFirst({ where: { id, branchId: session.branchId }, select: { id: true } });
    throw exists ? new ApiError(409, "Only a draft order can be sent to the supplier") : new ApiError(404, "Purchase order not found");
  }
  return ok(await prisma.purchaseOrder.findUniqueOrThrow({ where: { id }, include: purchaseOrderInclude }));
});
