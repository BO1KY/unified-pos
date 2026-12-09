import { can } from "../../../../../../lib/rbac";
import { prisma } from "../../../../../../lib/db";
import { ApiError, ok, readJson, requireSession, route } from "../../../../../../lib/http";
import { purchaseOrderReceiveSchema } from "../../../../../../lib/schemas";
import { lockPurchaseOrder, purchaseOrderInclude, requireStockManager } from "../../../../../../lib/purchasing";
import { moveStock } from "../../../../../../lib/stock";

type Ctx = { params: Promise<{ id: string }> };

// Receives stock against an ordered (or partly received) purchase order. Each line adds stock to
// this branch with a PURCHASE_RECEIPT ledger row at the order's unit cost. Over-receiving is refused.
export const POST = route<Ctx>(async (req, { params }) => {
  const session = await requireSession();
  if (!can.managePurchasing(session.role)) throw new ApiError(403, "Forbidden");
  requireStockManager(session);
  const { id } = await params;
  const body = purchaseOrderReceiveSchema.parse(await readJson(req));

  const order = await prisma.$transaction(async (tx) => {
    const locked = await lockPurchaseOrder(tx, id, session.branchId);
    if (!locked) throw new ApiError(404, "Purchase order not found");
    if (locked.status !== "ORDERED" && locked.status !== "PARTIAL") {
      throw new ApiError(409, "Only an ordered purchase order can be received");
    }

    const current = await tx.purchaseOrder.findUniqueOrThrow({ where: { id }, include: { lines: true } });
    const lines = new Map(current.lines.map((l) => [l.id, l]));

    // Add up what is being received per line, then check every line before any stock moves.
    const incoming = new Map<string, number>();
    for (const r of body.lines) {
      if (!lines.has(r.lineId)) throw new ApiError(422, "A line does not belong to this order");
      incoming.set(r.lineId, (incoming.get(r.lineId) ?? 0) + r.quantity);
    }
    for (const [lineId, quantity] of incoming) {
      const line = lines.get(lineId)!;
      const outstanding = line.quantityOrdered - line.quantityReceived;
      if (quantity > outstanding) {
        throw new ApiError(422, "More is being received than is still outstanding on this order", { lineId, outstanding });
      }
    }

    for (const [lineId, quantity] of incoming) {
      const line = lines.get(lineId)!;
      await tx.purchaseOrderLine.update({ where: { id: lineId }, data: { quantityReceived: { increment: quantity } } });
      await moveStock(tx, {
        productId: line.productId,
        branchId: session.branchId,
        userId: session.sub,
        change: quantity,
        type: "PURCHASE_RECEIPT",
        referenceId: current.id,
        notes: `Received on ${current.number}`,
        unitCost: line.unitCost,
      });
      // Receiving updates the cost price so margin reports use what the shop last paid.
      await tx.product.update({ where: { id: line.productId }, data: { costPrice: line.unitCost } });
    }

    const after = await tx.purchaseOrderLine.findMany({ where: { purchaseOrderId: id } });
    const complete = after.every((l) => l.quantityReceived >= l.quantityOrdered);
    await tx.purchaseOrder.update({
      where: { id },
      data: complete ? { status: "RECEIVED", closedAt: new Date() } : { status: "PARTIAL" },
    });
    return tx.purchaseOrder.findUniqueOrThrow({ where: { id }, include: purchaseOrderInclude });
  });
  return ok(order);
});
