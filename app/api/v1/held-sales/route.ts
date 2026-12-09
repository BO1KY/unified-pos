import type { Prisma } from "@prisma/client";
import { prisma } from "../../../../lib/db";
import { ApiError, ok, readJson, requireSession, route } from "../../../../lib/http";
import { heldSaleSchema } from "../../../../lib/schemas";
import { assertDiscountInputs } from "../../../../lib/pricing";

// Carts parked at this branch's tills, oldest first so they are picked up in order.
export const GET = route(async () => {
  const session = await requireSession();
  return ok(
    await prisma.heldSale.findMany({
      where: { branchId: session.branchId },
      orderBy: { createdAt: "asc" },
      take: 200,
      include: { createdBy: { select: { name: true } } },
    }),
  );
});

// Parks a cart. Nothing is sold or stocked until the cart is recalled and paid.
export const POST = route(async (req) => {
  const session = await requireSession();
  const body = heldSaleSchema.parse(await readJson(req));

  const productIds = [...new Set(body.items.map((i) => i.productId))];
  const active = await prisma.product.count({
    where: { id: { in: productIds }, businessId: session.businessId, isActive: true },
  });
  if (active !== productIds.length) throw new ApiError(422, "A product in this cart is unavailable");

  if (body.customerId) {
    const customer = await prisma.customer.findFirst({
      where: { id: body.customerId, businessId: session.businessId, isArchived: false },
      select: { id: true },
    });
    if (!customer) throw new ApiError(422, "Customer not found or archived");
  }

  assertDiscountInputs(body.items, body);
  const payload = {
    items: body.items.map((i) => ({
      productId: i.productId,
      quantity: i.quantity,
      discount: i.discount ?? 0,
      discountPercent: i.discountPercent ?? 0,
    })),
    cartDiscount: body.cartDiscount ?? 0,
    cartDiscountPercent: body.cartDiscountPercent ?? 0,
    customerId: body.customerId ?? null,
  };
  const held = await prisma.heldSale.create({
    data: {
      branchId: session.branchId,
      createdById: session.sub,
      label: body.label ?? null,
      payload: payload as unknown as Prisma.InputJsonValue,
    },
    include: { createdBy: { select: { name: true } } },
  });
  return ok(held, 201);
});
