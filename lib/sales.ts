import { randomBytes } from "crypto";
import { Prisma, PaymentLineMethod, MovementType, type PrismaClient } from "@prisma/client";
import { prisma } from "./db";
import type { Session } from "./auth";
import { ApiError } from "./http";
import { allocate } from "./money";

type Tx = Parameters<Parameters<PrismaClient["$transaction"]>[0]>[0];

export type SaleLineInput = {
  productId: string;
  quantity: number;
  // Only honoured for offline-created sales (see createSale). Online sales always use server prices.
  unitPrice?: number;
  discount?: number;
};

export type PaymentInput = { method: PaymentLineMethod; amount: number };

export type CreateSaleInput = {
  clientSaleUuid: string;
  shiftId?: string | null;
  customerId?: string | null;
  items: SaleLineInput[];
  payments: PaymentInput[];
  cartDiscount?: number;
  offlineCreatedAt?: Date | null;
};

function receiptNumber(branchCode: string) {
  const d = new Date();
  const stamp = `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, "0")}${String(d.getDate()).padStart(2, "0")}`;
  const rand = randomBytes(3).toString("hex").toUpperCase();
  return `${branchCode}-${stamp}-${rand}`;
}

export async function currentOpenShift(branchId: string) {
  return prisma.posShift.findFirst({ where: { branchId, status: "OPEN" } });
}

// Moves stock out (negative change) or in (positive change), always with a ledger row.
async function moveStock(
  tx: Tx,
  args: { productId: string; branchId: string; userId: string; change: number; type: MovementType; referenceId?: string; notes?: string },
) {
  await tx.stockLedger.create({
    data: {
      productId: args.productId,
      branchId: args.branchId,
      userId: args.userId,
      movementType: args.type,
      quantityChange: args.change,
      referenceId: args.referenceId,
      notes: args.notes,
    },
  });
  await tx.productStock.upsert({
    where: { productId_branchId: { productId: args.productId, branchId: args.branchId } },
    create: { productId: args.productId, branchId: args.branchId, quantity: args.change },
    update: { quantity: { increment: args.change } },
  });
}

export async function createSale(session: Session, input: CreateSaleInput) {
  // Idempotency: a retried or re-synced sale returns the original record.
  const existing = await prisma.sale.findUnique({
    where: { clientSaleUuid: input.clientSaleUuid },
    include: { items: true, payments: true },
  });
  if (existing) return { sale: existing, duplicate: true };

  const isOffline = Boolean(input.offlineCreatedAt);
  if (!isOffline) {
    if (!input.shiftId) throw new ApiError(409, "An open shift is required before selling");
    const shift = await prisma.posShift.findFirst({
      where: { id: input.shiftId, branchId: session.branchId, status: "OPEN" },
    });
    if (!shift) throw new ApiError(409, "Shift is not open for this branch");
  }

  const productIds = [...new Set(input.items.map((i) => i.productId))];
  const products = await prisma.product.findMany({
    where: { id: { in: productIds }, businessId: session.businessId, isActive: true },
  });
  if (products.length !== productIds.length) throw new ApiError(422, "One or more products are unavailable");
  const byId = new Map(products.map((p) => [p.id, p]));

  // Price each line. Online: server price. Offline sync: the price the customer was charged.
  const lines = input.items.map((item) => {
    const p = byId.get(item.productId)!;
    if (!Number.isInteger(item.quantity) || item.quantity <= 0) throw new ApiError(422, "Quantity must be a positive integer");
    const unit = isOffline && item.unitPrice !== undefined ? item.unitPrice : p.sellingPrice;
    const gross = unit * item.quantity;
    const discount = Math.min(item.discount ?? 0, gross);
    return { product: p, quantity: item.quantity, unit, gross, discount, net: gross - discount };
  });

  const lineNetTotal = lines.reduce((s, l) => s + l.net, 0);
  const cartDiscount = Math.min(input.cartDiscount ?? 0, lineNetTotal);
  const cartShares = allocate(cartDiscount, lines.map((l) => l.net));
  const finalLines = lines.map((l, idx) => {
    const net = l.net - cartShares[idx];
    const tax = Math.round((net * Number(l.product.taxRate)) / 100);
    return { ...l, discountTotal: l.discount + cartShares[idx], net, tax, lineTotal: net + tax };
  });

  const subtotal = finalLines.reduce((s, l) => s + l.net, 0);
  const taxTotal = finalLines.reduce((s, l) => s + l.tax, 0);
  const discountTotal = finalLines.reduce((s, l) => s + l.discountTotal, 0);
  const grandTotal = subtotal + taxTotal;

  // Apply payments in order. Cash may be tendered above the amount due; the excess is change.
  let due = grandTotal;
  let change = 0;
  let tendered = 0;
  const paymentRows = input.payments.map((p) => {
    if (p.amount <= 0) throw new ApiError(422, "Payment amounts must be positive");
    const applied = Math.min(p.amount, Math.max(due, 0));
    due -= applied;
    tendered += p.amount;
    if (p.method === "CASH") change += p.amount - applied;
    return { method: p.method, amountApplied: applied, amountTendered: p.amount };
  });
  if (due > 0) throw new ApiError(422, "Payment does not cover the total", { balanceDue: due });

  const creditOnSale = paymentRows.filter((p) => p.method === "CREDIT").reduce((s, p) => s + p.amountApplied, 0);
  if (creditOnSale > 0 && !input.customerId) throw new ApiError(422, "A customer is required for credit sales");

  const distinctMethods = new Set(input.payments.map((p) => p.method));
  const paymentMethod = distinctMethods.size > 1 ? "SPLIT" : input.payments[0].method;

  const branch = await prisma.branch.findUniqueOrThrow({ where: { id: session.branchId } });

  try {
    const sale = await prisma.$transaction(async (tx) => {
      if (creditOnSale > 0) {
        const customer = await tx.customer.findFirst({ where: { id: input.customerId!, businessId: session.businessId } });
        if (!customer) throw new ApiError(422, "Customer not found");
        if (customer.creditLimit === 0) throw new ApiError(422, "This customer does not have a credit account");
        if (customer.creditBalance + creditOnSale > customer.creditLimit) {
          throw new ApiError(422, "Credit limit exceeded for this customer", {
            available: Math.max(customer.creditLimit - customer.creditBalance, 0),
          });
        }
        await tx.customer.update({ where: { id: customer.id }, data: { creditBalance: { increment: creditOnSale } } });
      }

      const created = await tx.sale.create({
        data: {
          receiptNumber: receiptNumber(branch.code),
          clientSaleUuid: input.clientSaleUuid,
          branchId: session.branchId,
          shiftId: input.shiftId ?? null,
          cashierId: session.sub,
          customerId: input.customerId ?? null,
          subtotal,
          taxTotal,
          discountTotal,
          grandTotal,
          paymentMethod,
          amountTendered: tendered,
          changeGiven: change,
          offlineCreatedAt: input.offlineCreatedAt ?? null,
          syncedAt: isOffline ? new Date() : null,
          items: {
            create: finalLines.map((l) => ({
              productId: l.product.id,
              productName: l.product.name,
              quantity: l.quantity,
              unitPrice: l.unit,
              costPriceAtSale: l.product.costPrice,
              taxAmount: l.tax,
              discountAmount: l.discountTotal,
              lineTotal: l.lineTotal,
            })),
          },
          payments: { create: paymentRows.filter((p) => p.amountApplied > 0 || p.method === "CASH") },
        },
        include: { items: true, payments: true },
      });

      for (const l of finalLines) {
        if (!l.product.trackInventory) continue;
        await moveStock(tx, {
          productId: l.product.id,
          branchId: session.branchId,
          userId: session.sub,
          change: -l.quantity,
          type: MovementType.SALE,
          referenceId: created.id,
        });
      }
      return created;
    });
    return { sale, duplicate: false };
  } catch (err) {
    // Two devices pushing the same offline UUID at once: the loser returns the winner's sale.
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === "P2002") {
      const sale = await prisma.sale.findUniqueOrThrow({
        where: { clientSaleUuid: input.clientSaleUuid },
        include: { items: true, payments: true },
      });
      return { sale, duplicate: true };
    }
    throw err;
  }
}

// Reduces a customer's credit balance, never below zero (used by credit refunds and voids).
async function reduceCreditBalance(tx: Tx, customerId: string, amount: number) {
  if (amount <= 0) return;
  const customer = await tx.customer.findUniqueOrThrow({ where: { id: customerId } });
  const reduce = Math.min(customer.creditBalance, amount);
  if (reduce > 0) await tx.customer.update({ where: { id: customerId }, data: { creditBalance: { decrement: reduce } } });
}

export async function refundSale(
  session: Session,
  saleId: string,
  items: { saleItemId: string; quantity: number }[],
  method: PaymentLineMethod,
  reason?: string,
) {
  const shift = await currentOpenShift(session.branchId);
  if (!shift) throw new ApiError(409, "Open a shift before processing refunds, so cash is counted correctly");

  return prisma.$transaction(async (tx) => {
    const sale = await tx.sale.findFirst({
      where: { id: saleId, branchId: session.branchId },
      include: { items: true },
    });
    if (!sale) throw new ApiError(404, "Sale not found");
    if (sale.status === "VOIDED") throw new ApiError(409, "Voided sales cannot be refunded");

    const requested = new Map<string, number>();
    for (const req of items) {
      if (!Number.isInteger(req.quantity) || req.quantity <= 0) throw new ApiError(422, "Refund quantity must be positive");
      if (requested.has(req.saleItemId)) throw new ApiError(422, "Each item can only appear once per refund");
      requested.set(req.saleItemId, req.quantity);
    }

    let refundAmount = 0;
    for (const [saleItemId, qty] of requested) {
      const item = sale.items.find((i) => i.id === saleItemId);
      if (!item) throw new ApiError(422, "Item does not belong to this sale");
      if (item.refundedQty + qty > item.quantity) throw new ApiError(422, `Refund exceeds the quantity sold for ${item.productName}`);

      // Exact cumulative rounding: refunding every unit returns precisely the line total.
      const before = Math.round((item.lineTotal * item.refundedQty) / item.quantity);
      const after = Math.round((item.lineTotal * (item.refundedQty + qty)) / item.quantity);
      refundAmount += after - before;

      await tx.saleItem.update({ where: { id: item.id }, data: { refundedQty: { increment: qty } } });
      const product = await tx.product.findUnique({ where: { id: item.productId } });
      if (product?.trackInventory) {
        await moveStock(tx, {
          productId: item.productId,
          branchId: session.branchId,
          userId: session.sub,
          change: qty,
          type: MovementType.RETURN,
          referenceId: sale.id,
          notes: reason ?? "Refund",
        });
      }
    }
    if (refundAmount <= 0) throw new ApiError(422, "Nothing to refund");

    const refundedTotal = sale.refundedTotal + refundAmount;
    if (refundedTotal > sale.grandTotal) throw new ApiError(422, "Refund exceeds sale total");
    const fullyRefunded = sale.items.every((i) => i.refundedQty + (requested.get(i.id) ?? 0) >= i.quantity);

    if (method === "CREDIT") {
      if (!sale.customerId) throw new ApiError(422, "Refund to account needs a sale made to a customer");
      await reduceCreditBalance(tx, sale.customerId, refundAmount);
    }

    await tx.refund.create({
      data: {
        saleId: sale.id,
        branchId: session.branchId,
        shiftId: shift.id,
        userId: session.sub,
        amount: refundAmount,
        method,
        reason,
      },
    });
    await tx.sale.update({
      where: { id: sale.id },
      data: { refundedTotal, status: fullyRefunded ? "REFUNDED" : "COMPLETED" },
    });
    return tx.sale.findUniqueOrThrow({
      where: { id: sale.id },
      include: { items: true, payments: true, refunds: true },
    });
  });
}

export async function voidSale(session: Session, saleId: string, reason: string) {
  const shift = await currentOpenShift(session.branchId);
  if (!shift) throw new ApiError(409, "Open a shift before voiding, so cash is counted correctly");

  return prisma.$transaction(async (tx) => {
    const sale = await tx.sale.findFirst({
      where: { id: saleId, branchId: session.branchId },
      include: { items: true, payments: true },
    });
    if (!sale) throw new ApiError(404, "Sale not found");
    if (sale.status !== "COMPLETED") throw new ApiError(409, "Only completed sales can be voided");
    if (sale.refundedTotal > 0) throw new ApiError(409, "Sales with refunds cannot be voided");
    if (sale.shiftId !== shift.id) throw new ApiError(409, "Voids are only allowed within the sale's open shift");

    for (const item of sale.items) {
      const remaining = item.quantity - item.refundedQty;
      if (remaining <= 0) continue;
      const product = await tx.product.findUnique({ where: { id: item.productId } });
      if (!product?.trackInventory) continue;
      await moveStock(tx, {
        productId: item.productId,
        branchId: session.branchId,
        userId: session.sub,
        change: remaining,
        type: MovementType.RETURN,
        referenceId: sale.id,
        notes: `Void: ${reason}`,
      });
    }

    const creditApplied = sale.payments.filter((p) => p.method === "CREDIT").reduce((s, p) => s + p.amountApplied, 0);
    if (sale.customerId && creditApplied > 0) await reduceCreditBalance(tx, sale.customerId, creditApplied);

    return tx.sale.update({
      where: { id: sale.id },
      data: { status: "VOIDED", statusReason: reason },
      include: { items: true, payments: true },
    });
  });
}
