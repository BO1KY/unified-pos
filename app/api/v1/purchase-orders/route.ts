import { can } from "../../../../lib/rbac";
import { prisma } from "../../../../lib/db";
import { ApiError, ok, readJson, requireSession, route } from "../../../../lib/http";
import { purchaseOrderCreateSchema } from "../../../../lib/schemas";
import { nextBranchNumber } from "../../../../lib/stock";
import { purchaseOrderInclude, requireStockManager } from "../../../../lib/purchasing";

// Purchase orders for this branch, newest first.
export const GET = route(async () => {
  const session = await requireSession();
  requireStockManager(session);
  return ok(
    await prisma.purchaseOrder.findMany({
      where: { branchId: session.branchId },
      orderBy: { createdAt: "desc" },
      take: 200,
      include: purchaseOrderInclude,
    }),
  );
});

// Creates a draft order. Nothing is received or costed until the order is sent and stock arrives.
export const POST = route(async (req) => {
  const session = await requireSession();
  if (!can.managePurchasing(session.role)) throw new ApiError(403, "Forbidden");
  requireStockManager(session);
  const body = purchaseOrderCreateSchema.parse(await readJson(req));

  const order = await prisma.$transaction(async (tx) => {
    const supplier = await tx.supplier.findFirst({
      where: { id: body.supplierId, businessId: session.businessId, isArchived: false },
    });
    if (!supplier) throw new ApiError(422, "Supplier not found or archived");

    const products = await tx.product.findMany({
      where: { id: { in: body.lines.map((l) => l.productId) }, businessId: session.businessId, isActive: true },
      select: { id: true, name: true, trackInventory: true },
    });
    if (products.length !== body.lines.length) throw new ApiError(422, "A product was not found or is inactive");
    const untracked = products.find((p) => !p.trackInventory);
    if (untracked) throw new ApiError(422, `${untracked.name} does not track inventory, so it cannot be ordered`);

    const number = await nextBranchNumber(tx, session.branchId, "PO");
    return tx.purchaseOrder.create({
      data: {
        number,
        branchId: session.branchId,
        supplierId: supplier.id,
        notes: body.notes ?? null,
        createdById: session.sub,
        lines: {
          create: body.lines.map((l) => ({ productId: l.productId, quantityOrdered: l.quantity, unitCost: l.unitCost })),
        },
      },
      include: purchaseOrderInclude,
    });
  });
  return ok(order, 201);
});
