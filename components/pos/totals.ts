import { cartDiscountShares, lineDiscountBeforeCart, type CustomerDiscount } from "../../lib/discounts";

export type { CustomerDiscount } from "../../lib/discounts";

export type CartLine = {
  productId: string;
  sku: string;
  name: string;
  unitPrice: number;       // cents
  taxRate: number;         // percent
  quantity: number;
  discount: number;        // cents off the line. Never set together with discountPercent.
  discountPercent: number; // hundredths of a percent off the line (1000 = 10%)
};

// The cart-level discount. Only one of the two is set at a time.
export type CartDiscount = { cartDiscount: number; cartDiscountPercent: number };

// Mirrors the server calculation in lib/pricing.ts, using the same code (lib/discounts.ts), so the cashier
// sees the total the server will record.
export function computeTotals(lines: CartLine[], cart: CartDiscount, customer: CustomerDiscount) {
  const grosses = lines.map((l) => l.unitPrice * l.quantity);
  const lineDiscounts = lines.map((l, i) => lineDiscountBeforeCart(grosses[i], l.quantity, l, customer));
  const nets = grosses.map((g, i) => g - lineDiscounts[i]);
  const { shares } = cartDiscountShares(nets, cart);
  const rows = lines.map((l, i) => {
    const net = nets[i] - shares[i];
    const tax = Math.round((net * l.taxRate) / 100);
    return { line: l, net, tax, total: net + tax, discount: lineDiscounts[i] + shares[i] };
  });
  const subtotal = rows.reduce((s, r) => s + r.net, 0);
  const tax = rows.reduce((s, r) => s + r.tax, 0);
  const discount = rows.reduce((s, r) => s + r.discount, 0);
  return { rows, subtotal, tax, discount, total: subtotal + tax };
}

// The items of a sale request. Online, the server applies the customer default and works out percentages
// from its own prices. Offline, the server cannot look up the customer's settings, and it prices the sale
// from the till's unit prices. So a percentage is sent as it is, and a line with no discount of its own
// is sent with the customer default already in cents.
export function saleItems(lines: CartLine[], customer: CustomerDiscount, offline: boolean) {
  return lines.map((l) => {
    const base = { productId: l.productId, quantity: l.quantity, unitPrice: l.unitPrice };
    if (!offline) return { ...base, discount: l.discount, discountPercent: l.discountPercent };
    if (l.discountPercent > 0) return { ...base, discount: 0, discountPercent: l.discountPercent };
    const gross = l.unitPrice * l.quantity;
    return { ...base, discount: lineDiscountBeforeCart(gross, l.quantity, l, customer), discountPercent: 0 };
  });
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
