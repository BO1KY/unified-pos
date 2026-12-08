import { prisma } from "../../../../../lib/db";
import { ApiError, ok, readJson, requireSession, route } from "../../../../../lib/http";
import { stockAdjustSchema } from "../../../../../lib/schemas";
import { can } from "../../../../../lib/rbac";

// Every stock change writes a ledger row and updates the cached quantity in one transaction.
export const POST = route(async (req) => {
  const session = await requireSession();
  if (!can.adjustStock(session.role)) throw new ApiError(403, "Forbidden");
  const body = stockAdjustSchema.parse(await readJson(req));

  const result = await prisma.$transaction(async (tx) => {
    const product = await tx.product.findFirst({ where: { id: body.productId, businessId: session.businessId } });
    if (!product) throw new ApiError(404, "Product not found");
    if (!product.trackInventory) throw new ApiError(422, "This product does not track inventory");

    const current = await tx.productStock.findUnique({
      where: { productId_branchId: { productId: product.id, branchId: session.branchId } },
    });
    const onHand = current?.quantity ?? 0;
    if (onHand + body.quantity < 0) throw new ApiError(422, "Adjustment would make stock negative", { onHand });

    if (body.movementType === "PURCHASE_RECEIPT" && body.unitCost !== undefined) {
      // Receiving updates the cost price so margin reports stay accurate.
      await tx.product.update({ where: { id: product.id }, data: { costPrice: body.unitCost } });
    }

    const ledger = await tx.stockLedger.create({
      data: {
        productId: product.id,
        branchId: session.branchId,
        userId: session.sub,
        movementType: body.movementType,
        quantityChange: body.quantity,
        unitCost: body.unitCost ?? null,
        referenceId: body.supplierId ?? null,
        notes: body.notes,
      },
    });
    const stock = await tx.productStock.upsert({
      where: { productId_branchId: { productId: product.id, branchId: session.branchId } },
      create: { productId: product.id, branchId: session.branchId, quantity: body.quantity },
      update: { quantity: { increment: body.quantity } },
    });
    return { ledger, onHand: stock.quantity };
  });
  return ok(result, 201);
});
