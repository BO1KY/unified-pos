import { prisma } from "../../../../../lib/db";
import { ApiError, ok, requireSession, route } from "../../../../../lib/http";
import { can } from "../../../../../lib/rbac";

// Receipt-level list for a date range, used for the transactions CSV export.
export const GET = route(async (req) => {
  const session = await requireSession();
  if (!can.seeProfitReports(session.role)) throw new ApiError(403, "Forbidden");
  const p = new URL(req.url).searchParams;
  const from = p.get("from") ? new Date(p.get("from")!) : new Date(new Date().setHours(0, 0, 0, 0));
  const to = p.get("to") ? new Date(p.get("to")!) : new Date();
  const sales = await prisma.sale.findMany({
    where: { branch: { businessId: session.businessId }, createdAt: { gte: from, lte: to } },
    include: { cashier: { select: { name: true } }, branch: { select: { code: true } }, customer: { select: { name: true } }, items: true },
    orderBy: { createdAt: "asc" },
    take: 5000,
  });
  return ok(
    sales.map((s) => ({
      receiptNumber: s.receiptNumber,
      createdAt: s.createdAt,
      branch: s.branch.code,
      cashier: s.cashier.name,
      customer: s.customer?.name ?? "",
      items: s.items.reduce((n, i) => n + i.quantity, 0),
      subtotal: s.subtotal,
      tax: s.taxTotal,
      discount: s.discountTotal,
      total: s.grandTotal,
      refunded: s.refundedTotal,
      paymentMethod: s.paymentMethod,
      status: s.status,
    })),
  );
});
