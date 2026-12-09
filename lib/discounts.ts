// Discount arithmetic shared by the server (lib/pricing.ts) and the till (components/pos/totals.ts).
// Both sides must use exactly this code, so the total the cashier sees is the total the server records.
// This file has no server imports, so the till can use it.
//
// Units:
//   amount     cents
//   percent    hundredths of a percent (1000 = 10%, 10000 = 100%)
//
// Where a discount sits:
//   line       its own percentage or amount. A line with none takes the customer's default.
//   customer   the default for lines with no discount of their own. FIXED is cents off EACH unit.
//   cart       taken off the net total after line discounts, shared across lines by weight.

import { allocate } from "./money";

export type LineDiscountInput = { discount?: number; discountPercent?: number };

export type CustomerDiscount = { kind: "PERCENT" | "FIXED"; value: number } | null;

export function percentOf(amount: number, hundredths: number): number {
  return Math.round((amount * hundredths) / 10000);
}

// The discount a line sets itself. Zero when it has none.
export function ownLineDiscount(gross: number, item: LineDiscountInput): number {
  if ((item.discountPercent ?? 0) > 0) return Math.min(gross, percentOf(gross, item.discountPercent!));
  return Math.min(item.discount ?? 0, gross);
}

// The customer's default for a line of this gross value and quantity.
export function customerDefaultDiscount(gross: number, quantity: number, customer: CustomerDiscount): number {
  if (!customer || customer.value <= 0) return 0;
  if (customer.kind === "PERCENT") return Math.min(gross, percentOf(gross, customer.value));
  return Math.min(gross, customer.value * quantity);
}

// What comes off a line before the cart discount: its own discount, or the customer default when it has none.
export function lineDiscountBeforeCart(
  gross: number,
  quantity: number,
  item: LineDiscountInput,
  customer: CustomerDiscount,
): number {
  const own = ownLineDiscount(gross, item);
  return own > 0 ? own : customerDefaultDiscount(gross, quantity, customer);
}

// The cart discount, capped at the net total, and each line's share of it.
export function cartDiscountShares(
  nets: number[],
  cart: { cartDiscount?: number; cartDiscountPercent?: number },
): { total: number; shares: number[] } {
  const net = nets.reduce((a, b) => a + b, 0);
  const requested = (cart.cartDiscountPercent ?? 0) > 0
    ? percentOf(net, cart.cartDiscountPercent!)
    : (cart.cartDiscount ?? 0);
  const total = Math.min(requested, net);
  return { total, shares: allocate(total, nets) };
}
