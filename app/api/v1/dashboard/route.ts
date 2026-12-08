import { prisma } from "../../../../lib/db";
import { ok, requireSession, route } from "../../../../lib/http";
import { buildSalesReport } from "../../../../lib/reporting";
import { currentOpenShift } from "../../../../lib/sales";

export const GET = route(async () => {
  const session = await requireSession();
  const start = new Date();
  start.setHours(0, 0, 0, 0);

  const [report, shift, stock] = await Promise.all([
    buildSalesReport(session.businessId, { from: start, to: new Date(), branchId: session.branchId }),
    currentOpenShift(session.branchId),
    prisma.productStock.findMany({
      where: { branchId: session.branchId, product: { businessId: session.businessId, trackInventory: true, isActive: true } },
      include: { product: { select: { name: true, sku: true, lowStockThreshold: true } } },
    }),
  ]);

  return ok({
    todayRevenue: report.totals.takings,
    todayRevenueExTax: report.totals.revenueExTax,
    todayGrossProfit: report.totals.grossProfit,
    transactionCount: report.totals.transactions,
    topProducts: report.products.slice(0, 5).map((p) => ({ name: p.name, quantity: p.quantity })),
    lowStock: stock
      .filter((s) => s.quantity <= s.product.lowStockThreshold)
      .map((s) => ({ name: s.product.name, sku: s.product.sku, quantity: s.quantity })),
    shift,
  });
});
