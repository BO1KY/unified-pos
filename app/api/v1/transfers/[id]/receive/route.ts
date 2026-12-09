import { can } from "../../../../../../lib/rbac";
import { prisma } from "../../../../../../lib/db";
import { ApiError, ok, requireSession, route } from "../../../../../../lib/http";
import { lockTransfer, requireStockManager, transferInclude } from "../../../../../../lib/purchasing";
import { moveStock } from "../../../../../../lib/stock";

type Ctx = { params: Promise<{ id: string }> };

// Receives a transfer at the destination branch. The full quantities arrive here; any shortfall is
// counted with a stocktake afterwards.
export const POST = route<Ctx>(async (_req, { params }) => {
  const session = await requireSession();
  if (!can.adjustStock(session.role)) throw new ApiError(403, "Forbidden");
  requireStockManager(session);
  const { id } = await params;

  const transfer = await prisma.$transaction(async (tx) => {
    const locked = await lockTransfer(tx, id, session.branchId, "to");
    if (!locked) throw new ApiError(404, "Transfer not found for this branch");
    if (locked.status !== "SENT") throw new ApiError(409, "Only a sent transfer can be received");

    const current = await tx.stockTransfer.findUniqueOrThrow({ where: { id }, include: { ...transferInclude } });
    for (const line of current.lines) {
      await moveStock(tx, {
        productId: line.productId,
        branchId: session.branchId,
        userId: session.sub,
        change: line.quantity,
        type: "TRANSFER",
        referenceId: id,
        notes: `Received from ${current.fromBranch.code} on ${current.number}`,
      });
    }
    await tx.stockTransfer.update({
      where: { id },
      data: { status: "RECEIVED", receivedById: session.sub, receivedAt: new Date() },
    });
    return tx.stockTransfer.findUniqueOrThrow({ where: { id }, include: transferInclude });
  });
  return ok(transfer);
});
