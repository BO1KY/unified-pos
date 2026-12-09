import type { Product } from "@prisma/client";
import { ApiError } from "./http";
import { allocate } from "./money";

export type PricingLine = {
  productId: string;
  quantity: number;
  // Only read when honourUnitPrice is set (offline sync). Online carts always use the server price.
  unitPrice?: number;
  discount?: number;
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

// Prices a cart the same way for completed sales and for quotes, so the two always agree.
// Tax is worked out per line and rounded to the cent. The cart discount is shared across lines by weight.
export function priceCart(
  items: PricingLine[],
  byId: Map<string, Product>,
  opts: { honourUnitPrice: boolean; cartDiscount?: number },
): PricedCart {
  const lines = items.map((item) => {
    const p = byId.get(item.productId)!;
    if (!Number.isInteger(item.quantity) || item.quantity <= 0) throw new ApiError(422, "Quantity must be a positive integer");
    const unit = opts.honourUnitPrice && item.unitPrice !== undefined ? item.unitPrice : p.sellingPrice;
    const gross = unit * item.quantity;
    const discount = Math.min(item.discount ?? 0, gross);
    return { product: p, quantity: item.quantity, unit, discount, net: gross - discount };
  });

  const lineNetTotal = lines.reduce((s, l) => s + l.net, 0);
  const cartDiscount = Math.min(opts.cartDiscount ?? 0, lineNetTotal);
  const cartShares = allocate(cartDiscount, lines.map((l) => l.net));

  const priced: PricedLine[] = lines.map((l, idx) => {
    const net = l.net - cartShares[idx];
    const tax = Math.round((net * Number(l.product.taxRate)) / 100);
    return {
      product: l.product,
      quantity: l.quantity,
      unit: l.unit,
      discountTotal: l.discount + cartShares[idx],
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
