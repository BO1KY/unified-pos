import { prisma } from "../../../../lib/db";
import { ApiError, ok, readJson, requireSession, route } from "../../../../lib/http";
import { quoteInclude } from "../../../../lib/quotes";
import { priceCart, type CustomerDiscount } from "../../../../lib/pricing";
import { quoteCreateSchema } from "../../../../lib/schemas";
import { nextBranchNumber } from "../../../../lib/stock";

// Open and past quotes for this branch, newest first.
export const GET = route(async () => {
  const session = await requireSession();
  return ok(
    await prisma.quote.findMany({
      where: { branchId: session.branchId },
      orderBy: { createdAt: "desc" },
      take: 200,
      include: quoteInclude,
    }),
  );
});

// Prices the cart and records it as an offer. No stock moves. The quote becomes a sale when it is paid.
export const POST = route(async (req) => {
  const session = await requireSession();
  const body = quoteCreateSchema.parse(await readJson(req));

  const quote = await prisma.$transaction(async (tx) => {
    let customerDiscount: CustomerDiscount = null;
    if (body.customerId) {
      const customer = await tx.customer.findFirst({
        where: { id: body.customerId, businessId: session.businessId, isArchived: false },
        select: { id: true, discountKind: true, discountValue: true },
      });
      if (!customer) throw new ApiError(422, "Customer not found or archived");
      customerDiscount = customer.discountKind ? { kind: customer.discountKind, value: customer.discountValue } : null;
    }

    const productIds = [...new Set(body.items.map((i) => i.productId))];
    const products = await tx.product.findMany({
      where: { id: { in: productIds }, businessId: session.businessId, isActive: true },
    });
    if (products.length !== productIds.length) throw new ApiError(422, "One or more products are unavailable");
    const byId = new Map(products.map((p) => [p.id, p]));

    const priced = priceCart(body.items, byId, {
      honourUnitPrice: false,
      cartDiscount: body.cartDiscount,
      cartDiscountPercent: body.cartDiscountPercent,
      customerDiscount,
    });
    const number = await nextBranchNumber(tx, session.branchId, "QT");
    return tx.quote.create({
      data: {
        number,
        branchId: session.branchId,
        createdById: session.sub,
        customerId: body.customerId ?? null,
        notes: body.notes ?? null,
        subtotal: priced.subtotal,
        taxTotal: priced.taxTotal,
        discountTotal: priced.discountTotal,
        grandTotal: priced.grandTotal,
        lines: {
          create: priced.lines.map((l) => ({
            productId: l.product.id,
            productName: l.product.name,
            quantity: l.quantity,
            unitPrice: l.unit,
            discountAmount: l.discountTotal,
            taxAmount: l.tax,
            lineTotal: l.lineTotal,
          })),
        },
      },
      include: quoteInclude,
    });
  });
  return ok(quote, 201);
});
