import { allocate } from "../../lib/money";

export type CartLine = {
  productId: string;
  sku: string;
  name: string;
  unitPrice: number; // cents
  taxRate: number;   // percent
  quantity: number;
  discount: number;  // cents, line-level
};

// Mirrors the server calculation in lib/sales.ts so the cashier sees the same total the server records.
export function computeTotals(lines: CartLine[], cartDiscount: number) {
  const nets = lines.map((l) => Math.max(0, l.unitPrice * l.quantity - Math.min(l.discount, l.unitPrice * l.quantity)));
  const netAll = nets.reduce((a, b) => a + b, 0);
  const cartShare = allocate(Math.min(cartDiscount, netAll), nets);
  const rows = lines.map((l, i) => {
    const net = nets[i] - cartShare[i];
    const tax = Math.round((net * l.taxRate) / 100);
    return { line: l, net, tax, total: net + tax, discount: l.unitPrice * l.quantity - nets[i] + cartShare[i] };
  });
  const subtotal = rows.reduce((s, r) => s + r.net, 0);
  const tax = rows.reduce((s, r) => s + r.tax, 0);
  const discount = rows.reduce((s, r) => s + r.discount, 0);
  return { rows, subtotal, tax, discount, total: subtotal + tax };
}

// Same tender algorithm as the server: payments apply in order, cash excess becomes change.
export function applyPayments(total: number, payments: { method: string; amount: number }[]) {
  let due = total;
  let change = 0;
  let applied = 0;
  for (const p of payments) {
    const a = Math.min(p.amount, Math.max(due, 0));
    due -= a;
    applied += a;
    if (p.method === "CASH") change += p.amount - a;
  }
  return { balanceDue: Math.max(due, 0), change, applied };
}
