import { prisma } from "./db";

// One reporting engine for dashboard and reports, so the numbers always agree.
// Revenue is net of tax. Refunded units are removed from revenue, tax and cost proportionally.
export type ReportRange = { from: Date; to: Date; branchId?: string | null };

const pct = (n: number, d: number) => (d ? Number(((n / d) * 100).toFixed(1)) : 0);

export async function buildSalesReport(businessId: string, range: ReportRange) {
  const business = await prisma.business.findUniqueOrThrow({ where: { id: businessId }, select: { timezone: true } });
  const [sales, products] = await Promise.all([
    prisma.sale.findMany({
      where: {
        branch: { businessId, ...(range.branchId ? { id: range.branchId } : {}) },
        createdAt: { gte: range.from, lte: range.to },
        status: { in: ["COMPLETED", "REFUNDED"] },
      },
      include: { items: true, payments: true, cashier: { select: { name: true } } },
    }),
    prisma.product.findMany({
      where: { businessId },
      select: { id: true, taxRate: true, category: { select: { name: true } } },
    }),
  ]);

  const productById = new Map(products.map((p) => [p.id, p]));
  const dayFmt = new Intl.DateTimeFormat("en-CA", { timeZone: business.timezone, year: "numeric", month: "2-digit", day: "2-digit" });

  const totals = { transactions: sales.length, discounts: 0, refunds: 0, revenue: 0, tax: 0, cost: 0 };
  const byDay = new Map<string, { date: string; transactions: number; revenue: number; tax: number; cost: number }>();
  const byProduct = new Map<string, { name: string; quantity: number; revenue: number; cost: number }>();
  const byCategory = new Map<string, { name: string; quantity: number; revenue: number; cost: number }>();
  const byTaxRate = new Map<number, { rate: number; taxableRevenue: number; tax: number }>();
  const byCashier = new Map<string, { name: string; transactions: number; takings: number }>();
  const byMethod = new Map<string, number>();

  for (const s of sales) {
    totals.discounts += s.discountTotal;
    totals.refunds += s.refundedTotal;
    const day = dayFmt.format(s.createdAt);
    const d = byDay.get(day) ?? { date: day, transactions: 0, revenue: 0, tax: 0, cost: 0 };
    d.transactions += 1;
    const cashier = byCashier.get(s.cashierId) ?? { name: s.cashier.name, transactions: 0, takings: 0 };
    cashier.transactions += 1;

    for (const item of s.items) {
      const liveQty = item.quantity - item.refundedQty;
      const net = item.lineTotal - item.taxAmount;
      const liveNet = Math.round((net * liveQty) / item.quantity);
      const liveTax = Math.round((item.taxAmount * liveQty) / item.quantity);
      const cost = item.costPriceAtSale * liveQty;
      const product = productById.get(item.productId);
      const category = product?.category?.name ?? "Uncategorised";
      const rate = product ? Number(product.taxRate) : 0;

      totals.revenue += liveNet;
      totals.tax += liveTax;
      totals.cost += cost;
      d.revenue += liveNet;
      d.tax += liveTax;
      d.cost += cost;
      cashier.takings += liveNet + liveTax;

      const p = byProduct.get(item.productId) ?? { name: item.productName, quantity: 0, revenue: 0, cost: 0 };
      p.quantity += liveQty; p.revenue += liveNet; p.cost += cost;
      byProduct.set(item.productId, p);

      const c = byCategory.get(category) ?? { name: category, quantity: 0, revenue: 0, cost: 0 };
      c.quantity += liveQty; c.revenue += liveNet; c.cost += cost;
      byCategory.set(category, c);

      const t = byTaxRate.get(rate) ?? { rate, taxableRevenue: 0, tax: 0 };
      t.taxableRevenue += liveNet; t.tax += liveTax;
      byTaxRate.set(rate, t);
    }

    for (const pay of s.payments) byMethod.set(pay.method, (byMethod.get(pay.method) ?? 0) + pay.amountApplied);
    byDay.set(day, d);
    byCashier.set(s.cashierId, cashier);
  }

  const withProfit = <T extends { revenue: number; cost: number }>(row: T) => ({
    ...row,
    profit: row.revenue - row.cost,
    marginPct: pct(row.revenue - row.cost, row.revenue),
  });

  return {
    range: { from: range.from, to: range.to },
    timezone: business.timezone,
    totals: {
      transactions: totals.transactions,
      discounts: totals.discounts,
      refunds: totals.refunds,
      revenueExTax: totals.revenue,
      tax: totals.tax,
      takings: totals.revenue + totals.tax,
      netTakings: totals.revenue + totals.tax,
      cost: totals.cost,
      grossProfit: totals.revenue - totals.cost,
      marginPct: pct(totals.revenue - totals.cost, totals.revenue),
    },
    byDay: [...byDay.values()].sort((a, b) => a.date.localeCompare(b.date)).map(withProfit),
    products: [...byProduct.entries()].map(([id, r]) => ({ productId: id, ...withProfit(r) })).sort((a, b) => b.revenue - a.revenue),
    categories: [...byCategory.values()].map(withProfit).sort((a, b) => b.revenue - a.revenue),
    taxByRate: [...byTaxRate.values()].sort((a, b) => a.rate - b.rate),
    paymentMethods: [...byMethod.entries()].map(([method, amount]) => ({ method, amount })),
    cashiers: [...byCashier.values()].sort((a, b) => b.takings - a.takings),
  };
}
