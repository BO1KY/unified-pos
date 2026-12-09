import type { Product } from "@prisma/client";
import { ApiError } from "./http";
import {
  cartDiscountShares, lineDiscountBeforeCart, type CustomerDiscount, type LineDiscountInput,
} from "./discounts";

export type { CustomerDiscount } from "./discounts";

export type PricingLine = LineDiscountInput & {
  productId: string;
  quantity: number;
  // Only read when honourUnitPrice is set (offline sync and quotes). Online carts always use the server price.
  unitPrice?: number;
};

export type PricedLine = {
  product: Product;
  quantity: number;
  unit: number;
  // Line discount plus this line's share of the cart discount.
  discountTotal: number;
  // After discounts, before tax.
  net: number;
  tax: number;
  lineTotal: number;
};

export type PricedCart = {
  lines: PricedLine[];
  subtotal: number;
  taxTotal: number;
  discountTotal: number;
  grandTotal: number;
};

// A discount is either a percentage or an amount, never both. Checked for lines and for the cart.
export function assertDiscountInputs(
  items: LineDiscountInput[],
  cart: { cartDiscount?: number; cartDiscountPercent?: number } = {},
): void {
  if (items.some((i) => (i.discount ?? 0) > 0 && (i.discountPercent ?? 0) > 0)) {
    throw new ApiError(422, "A line discount is either a percentage or an amount, not both");
  }
  if ((cart.cartDiscount ?? 0) > 0 && (cart.cartDiscountPercent ?? 0) > 0) {
    throw new ApiError(422, "The cart discount is either a percentage or an amount, not both");
  }
}

// Prices a cart the same way for completed sales and for quotes, so the two always agree.
// Tax is worked out per line and rounded to the cent. Line discounts come first, then the cart discount.
export function priceCart(
  items: PricingLine[],
  byId: Map<string, Product>,
  opts: {
    honourUnitPrice: boolean;
    cartDiscount?: number;
    cartDiscountPercent?: number;
    // Set for online sales only. An offline sale's customer default is already in its line discounts.
    customerDiscount?: CustomerDiscount;
  },
): PricedCart {
  assertDiscountInputs(items, opts);
  const lines = items.map((item) => {
    const p = byId.get(item.productId)!;
    if (!Number.isInteger(item.quantity) || item.quantity <= 0) throw new ApiError(422, "Quantity must be a positive integer");
    const unit = opts.honourUnitPrice && item.unitPrice !== undefined ? item.unitPrice : p.sellingPrice;
    const gross = unit * item.quantity;
    const discount = lineDiscountBeforeCart(gross, item.quantity, item, opts.customerDiscount ?? null);
    return { product: p, quantity: item.quantity, unit, discount, net: gross - discount };
  });

  const { shares } = cartDiscountShares(lines.map((l) => l.net), opts);

  const priced: PricedLine[] = lines.map((l, idx) => {
    const net = l.net - shares[idx];
    const tax = Math.round((net * Number(l.product.taxRate)) / 100);
    return {
      product: l.product,
      quantity: l.quantity,
      unit: l.unit,
      discountTotal: l.discount + shares[idx],
      net,
      tax,
      lineTotal: net + tax,
    };
  });

  const subtotal = priced.reduce((s, l) => s + l.net, 0);
  const taxTotal = priced.reduce((s, l) => s + l.tax, 0);
  return {
    lines: priced,
    subtotal,
    taxTotal,
    discountTotal: priced.reduce((s, l) => s + l.discountTotal, 0),
    grandTotal: subtotal + taxTotal,
  };
}

// A customer's discount must be a sane value. A percentage can be at most 100.00%.
export function assertCustomerDiscount(kind: "PERCENT" | "FIXED" | null | undefined, value: number): void {
  if (kind === "PERCENT" && value > 10000) throw new ApiError(422, "A percentage discount cannot be more than 100%");
}
