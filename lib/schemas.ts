import { z } from "zod";
import { isHexColor, isReadableWithWhite } from "./color";

const cents = z.number().int().nonnegative();
// Hundredths of a percent: 1000 = 10%, 10000 = 100%.
const percent = z.number().int().nonnegative().max(10000);

export const loginSchema = z.object({
  email: z.string().email(),
  password: z.string().min(1),
});

export const pinSchema = z.object({ pin: z.string().regex(/^\d{4,6}$/, "PIN must be 4-6 digits") });

export const productCreateSchema = z.object({
  sku: z.string().min(1).max(64),
  barcode: z.string().max(64).optional().nullable(),
  name: z.string().min(1).max(200),
  description: z.string().max(2000).optional().nullable(),
  categoryId: z.string().optional().nullable(),
  costPrice: cents.default(0),
  sellingPrice: cents,
  taxRate: z.number().min(0).max(100).default(0),
  trackInventory: z.boolean().default(true),
  isPublicOnWebsite: z.boolean().default(false),
  imageUrl: z.string().url().optional().nullable(),
  isActive: z.boolean().default(true),
  lowStockThreshold: z.number().int().min(0).default(5),
});
export const productUpdateSchema = productCreateSchema.partial();

export const stockAdjustSchema = z
  .object({
    productId: z.string(),
    quantity: z.number().int().refine((q) => q !== 0, "Quantity cannot be zero"),
    movementType: z.enum(["ADJUSTMENT", "DAMAGE", "PURCHASE_RECEIPT"]),
    unitCost: cents.optional(),
    supplierId: z.string().optional(),
    notes: z.string().trim().min(3, "A reason note is required"),
  })
  .refine((v) => v.movementType !== "PURCHASE_RECEIPT" || (v.quantity > 0 && v.unitCost !== undefined), {
    message: "Receiving stock needs a positive quantity and a unit cost",
  })
  .refine((v) => v.movementType !== "DAMAGE" || v.quantity < 0, { message: "Damage must reduce stock" });

export const saleLineSchema = z.object({
  productId: z.string(),
  quantity: z.number().int().positive(),
  unitPrice: cents.optional(),
  discount: cents.optional(),
  discountPercent: percent.optional(),
});

export const paymentSchema = z.object({
  method: z.enum(["CASH", "CARD", "MOBILE_MONEY", "CREDIT"]),
  amount: z.number().int().positive(),
});

export const saleCreateSchema = z.object({
  clientSaleUuid: z.string().min(8).max(64),
  shiftId: z.string().nullable().optional(),
  customerId: z.string().nullable().optional(),
  items: z.array(saleLineSchema).min(1).max(200),
  payments: z.array(paymentSchema).min(1).max(10),
  cartDiscount: cents.optional(),
  cartDiscountPercent: percent.optional(),
  offlineCreatedAt: z.coerce.date().nullable().optional(),
  // Offline sales only: the cashier who was switched to on the till, and the receipt number
  // taken from the till's reserved block. The server checks both before using them.
  cashierId: z.string().max(64).nullable().optional(),
  offlineReceiptNumber: z.string().max(40).nullable().optional(),
  // Online only: the open quote this sale completes. It is marked converted in the same transaction.
  quoteId: z.string().max(64).nullable().optional(),
});

// Held carts, quotes and expenses. Prices are never accepted from the client here: the server prices the cart.
const cartLineSchema = z.object({
  productId: z.string().min(1),
  quantity: z.number().int().positive().max(1_000_000),
  discount: cents.optional(),
  discountPercent: percent.optional(),
});
const cartItems = z
  .array(cartLineSchema)
  .min(1)
  .max(200)
  .refine((lines) => new Set(lines.map((l) => l.productId)).size === lines.length, "Each product can appear only once");

export const heldSaleSchema = z.object({
  label: z.string().trim().max(60).optional().nullable(),
  items: cartItems,
  cartDiscount: cents.optional(),
  cartDiscountPercent: percent.optional(),
  customerId: z.string().nullable().optional(),
});

export const quoteCreateSchema = z.object({
  items: cartItems,
  cartDiscount: cents.optional(),
  cartDiscountPercent: percent.optional(),
  customerId: z.string().nullable().optional(),
  notes: z.string().trim().max(500).optional().nullable(),
});

export const expenseCreateSchema = z
  .object({
    category: z.string().trim().min(1).max(60),
    description: z.string().trim().max(200).optional().nullable(),
    amount: z.number().int().positive().max(100_000_000),
    taxAmount: cents.optional(),
    paidBy: z.enum(["CASH", "CARD", "MOBILE_MONEY"]),
    // The day the money was spent, as YYYY-MM-DD. Defaults to today.
    expenseDate: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use the date as YYYY-MM-DD").optional(),
  })
  .refine((v) => (v.taxAmount ?? 0) <= v.amount, { message: "Tax cannot be more than the amount", path: ["taxAmount"] });

export const receiptBlockSchema = z.object({
  size: z.number().int().min(1).max(100).optional(),
});

export const syncSchema = z.object({
  sales: z.array(saleCreateSchema).min(1).max(200),
});

export const refundSchema = z.object({
  items: z.array(z.object({ saleItemId: z.string(), quantity: z.number().int().positive() })).min(1),
  method: z.enum(["CASH", "CARD", "MOBILE_MONEY", "CREDIT"]).default("CASH"),
  reason: z.string().trim().min(3),
});

export const voidSchema = z.object({ reason: z.string().trim().min(3) });

export const shiftOpenSchema = z.object({ openingFloat: cents });
export const shiftCloseSchema = z.object({ actualCash: cents });
// Cash taken out of or put into the drawer. The amount is always positive; the kind gives the direction.
export const cashMovementSchema = z.object({
  kind: z.enum(["PAID_IN", "PAID_OUT"]),
  amount: z.number().int().positive().max(10_000_000),
  reason: z.string().trim().min(2).max(200),
});

// Purchasing and stock. A product can appear once per document.
const quantityInt = z.number().int().positive().max(1_000_000);
const oncePerProduct = (lines: { productId: string }[]) => new Set(lines.map((l) => l.productId)).size === lines.length;

export const purchaseOrderCreateSchema = z.object({
  supplierId: z.string().min(1),
  notes: z.string().trim().max(500).optional().nullable(),
  lines: z
    .array(z.object({ productId: z.string().min(1), quantity: quantityInt, unitCost: cents }))
    .min(1)
    .max(200)
    .refine(oncePerProduct, "Each product can appear only once"),
});
export const purchaseOrderReceiveSchema = z.object({
  lines: z.array(z.object({ lineId: z.string().min(1), quantity: quantityInt })).min(1).max(200),
});
export const stocktakeStartSchema = z.object({ name: z.string().trim().min(2).max(100) });
export const stocktakeCountsSchema = z.object({
  counts: z
    .array(z.object({ productId: z.string().min(1), countedQuantity: z.number().int().nonnegative().max(1_000_000) }))
    .min(1)
    .max(500)
    .refine(oncePerProduct, "Each product can be counted only once"),
});
export const transferCreateSchema = z.object({
  toBranchId: z.string().min(1),
  notes: z.string().trim().max(500).optional().nullable(),
  lines: z
    .array(z.object({ productId: z.string().min(1), quantity: quantityInt }))
    .min(1)
    .max(200)
    .refine(oncePerProduct, "Each product can appear only once"),
});

export const userCreateSchema = z.object({
  name: z.string().min(1).max(100),
  email: z.string().email(),
  password: z.string().min(8),
  role: z.enum(["ADMIN", "MANAGER", "CASHIER"]),
  branchId: z.string(),
  pin: z.string().regex(/^\d{4,6}$/).optional(),
});
export const userUpdateSchema = z.object({
  name: z.string().min(1).max(100).optional(),
  role: z.enum(["ADMIN", "MANAGER", "CASHIER"]).optional(),
  branchId: z.string().optional(),
  isActive: z.boolean().optional(),
  password: z.string().min(8).optional(),
  pin: z.string().regex(/^\d{4,6}$/).optional(),
});

export const partySchema = z.object({
  name: z.string().min(1).max(200),
  phone: z.string().max(40).optional().nullable(),
  email: z.string().email().optional().nullable(),
  taxId: z.string().max(60).optional().nullable(),
  contact: z.string().max(200).optional().nullable(),
  creditLimit: cents.optional(),
});

// Customers can have a default discount for lines without their own. Suppliers cannot.
// PERCENT is hundredths of a percent (1000 = 10%); FIXED is cents off each unit. See lib/pricing.ts.
export const customerCreateSchema = partySchema.extend({
  discountKind: z.enum(["PERCENT", "FIXED"]).nullable().optional(),
  discountValue: z.number().int().min(0).max(100_000_000).optional(),
});

export const customerUpdateSchema = customerCreateSchema.partial().extend({
  isArchived: z.boolean().optional(),
});

export const inquirySchema = z.object({
  name: z.string().min(1).max(120),
  email: z.string().email(),
  message: z.string().min(5).max(3000),
});

const isValidTimezone = (tz: string) => {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
};

export const businessUpdateSchema = z.object({
  name: z.string().min(1).max(200).optional(),
  taxId: z.string().max(60).optional().nullable(),
  brandColor: z
    .string()
    .refine(isHexColor, "Use a 6-digit colour such as #0a7fc7")
    .refine(isReadableWithWhite, "Pick a darker colour so the white button text stays readable")
    .optional(),
  currencySymbol: z.string().max(4).optional(),
  receiptHeader: z.string().max(500).optional().nullable(),
  receiptFooter: z.string().max(500).optional().nullable(),
  timezone: z.string().max(60).refine(isValidTimezone, "Unknown timezone").optional(),
  tagline: z.string().max(200).optional().nullable(),
  about: z.string().max(4000).optional().nullable(),
  phone: z.string().max(40).optional().nullable(),
  email: z.string().email().optional().nullable(),
  address: z.string().max(300).optional().nullable(),
  // Either an http(s) link or an uploaded image embedded as a data URL (png, jpeg, webp or gif).
  logoUrl: z
    .string()
    .max(1_500_000)
    .regex(/^(https?:\/\/|data:image\/(png|jpeg|webp|gif);base64,)/, "Logo must be an image link or an uploaded image")
    .optional()
    .nullable(),
  defaultTaxRate: z.number().min(0).max(100).optional(),
  brandFont: z.enum(["system", "serif", "mono"]).optional(),
  receiptFont: z.enum(["mono", "sans", "serif"]).optional(),
  receiptPaperWidth: z.union([z.literal(58), z.literal(80)]).optional(),
  receiptAutoPrint: z.boolean().optional(),
  allowNegativeStock: z.boolean().optional(),
  allowOfflinePinSwitch: z.boolean().optional(),
});

export const partyUpdateSchema = partySchema.partial().extend({
  // Archived parties keep their history and disappear from pickers. Restore with false.
  isArchived: z.boolean().optional(),
});

export const branchCreateSchema = z.object({
  code: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9][A-Z0-9-]{1,11}$/, "Code is 2-12 letters, digits or dashes, e.g. HARBOUR"),
  name: z.string().trim().min(1).max(120),
  address: z.string().max(300).optional().nullable(),
  phone: z.string().max(40).optional().nullable(),
});

export const customerPaymentSchema = z.object({
  amount: z.number().int().positive(),
  method: z.enum(["CASH", "CARD", "MOBILE_MONEY"]),
  notes: z.string().max(200).optional().nullable(),
});

export const categoryUpdateSchema = z.object({ name: z.string().trim().min(1).max(100) });

// Email. A receipt goes to the address the cashier types; a test goes to the given address or the business email.
export const receiptEmailSchema = z.object({ to: z.string().trim().email().max(200) });
export const mailTestSchema = z.object({ to: z.string().trim().email().max(200).optional() });
