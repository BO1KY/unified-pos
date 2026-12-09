import { can } from "../../../../lib/rbac";
import { prisma } from "../../../../lib/db";
import { ApiError, ok, readJson, requireSession, route } from "../../../../lib/http";
import { transferCreateSchema } from "../../../../lib/schemas";
import { moveStock, nextBranchNumber } from "../../../../lib/stock";
import { requireStockManager, transferInclude } from "../../../../lib/purchasing";

// Transfers this branch sent or is receiving, newest first.
export const GET = route(async () => {
  const session = await requireSession();
  requireStockManager(session);
  return ok(
    await prisma.stockTransfer.findMany({
      where: { OR: [{ fromBranchId: session.branchId }, { toBranchId: session.branchId }] },
      orderBy: { sentAt: "desc" },
      take: 200,
      include: transferInclude,
    }),
  );
});

// Sends stock from this branch to another. The stock leaves here straight away and is added when the
// receiving branch receives the transfer. Stock cannot go below zero to make a transfer.
export const POST = route(async (req) => {
  const session = await requireSession();
  if (!can.adjustStock(session.role)) throw new ApiError(403, "Forbidden");
  requireStockManager(session);
  const body = transferCreateSchema.parse(await readJson(req));

  const transfer = await prisma.$transaction(async (tx) => {
    const to = await tx.branch.findFirst({ where: { id: body.toBranchId, businessId: session.businessId }, select: { id: true, code: true } });
    if (!to) throw new ApiError(422, "Destination branch not found");
    if (to.id === session.branchId) throw new ApiError(422, "Choose a different branch to send stock to");

    const products = await tx.product.findMany({
      where: { id: { in: body.lines.map((l) => l.productId) }, businessId: session.businessId, isActive: true },
      select: { id: true, name: true, trackInventory: true },
    });
    if (products.length !== body.lines.length) throw new ApiError(422, "A product was not found or is inactive");
    const untracked = products.find((p) => !p.trackInventory);
    if (untracked) throw new ApiError(422, `${untracked.name} does not track inventory, so it cannot be transferred`);

    const number = await nextBranchNumber(tx, session.branchId, "TR");
    const created = await tx.stockTransfer.create({
      data: {
        number,
        fromBranchId: session.branchId,
        toBranchId: to.id,
        notes: body.notes ?? null,
        sentById: session.sub,
        lines: { create: body.lines.map((l) => ({ productId: l.productId, quantity: l.quantity })) },
      },
    });
    for (const line of body.lines) {
      await moveStock(tx, {
        productId: line.productId,
        branchId: session.branchId,
        userId: session.sub,
        change: -line.quantity,
        type: "TRANSFER",
        referenceId: created.id,
        notes: `Sent to ${to.code} on ${number}`,
        strict: true,
        verb: "transfer",
        label: products.find((p) => p.id === line.productId)?.name,
      });
    }
    return tx.stockTransfer.findUniqueOrThrow({ where: { id: created.id }, include: transferInclude });
  });
  return ok(transfer, 201);
});
