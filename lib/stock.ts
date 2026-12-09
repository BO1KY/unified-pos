import type { MovementType, PrismaClient } from "@prisma/client";
import { prisma } from "./db";
import { ApiError } from "./http";

export type Tx = Parameters<Parameters<PrismaClient["$transaction"]>[0]>[0];

// Every stock change goes through here: a ledger row and the cached quantity, inside the caller's transaction.
export async function moveStock(
  tx: Tx,
  args: {
    productId: string;
    branchId: string;
    userId: string;
    change: number;
    type: MovementType;
    referenceId?: string;
    notes?: string;
    label?: string;
    strict?: boolean;
    unitCost?: number;
    // Word used in the refusal message, so a transfer does not say "to sell". Defaults to "sell".
    verb?: string;
  },
) {
  const key = { productId_branchId: { productId: args.productId, branchId: args.branchId } };
  if (args.strict && args.change < 0) {
    const done = await tx.productStock.updateMany({
      where: { productId: args.productId, branchId: args.branchId, quantity: { gte: -args.change } },
      data: { quantity: { decrement: -args.change } },
    });
    if (done.count !== 1) {
      const current = await tx.productStock.findUnique({ where: key });
      throw new ApiError(422, `Not enough stock to ${args.verb ?? "sell"} ${args.label ?? "this item"}`, { onHand: current?.quantity ?? 0 });
    }
    await tx.stockLedger.create({
      data: {
        productId: args.productId,
        branchId: args.branchId,
        userId: args.userId,
        movementType: args.type,
        quantityChange: args.change,
        referenceId: args.referenceId,
        unitCost: args.unitCost ?? null,
        notes: args.notes,
      },
    });
    return;
  }
  await tx.stockLedger.create({
    data: {
      productId: args.productId,
      branchId: args.branchId,
      userId: args.userId,
      movementType: args.type,
      quantityChange: args.change,
      referenceId: args.referenceId,
      unitCost: args.unitCost ?? null,
      notes: args.notes,
    },
  });
  await tx.productStock.upsert({
    where: key,
    create: { productId: args.productId, branchId: args.branchId, quantity: args.change },
    update: { quantity: { increment: args.change } },
  });
}

// Next document number for a branch: PO-MAIN-000001 for purchase orders, TR-MAIN-000001 for transfers,
// QT-MAIN-000001 for quotes and INV-MAIN-000001 for invoices.
// The counter is bumped in the same statement that reads it, so two documents cannot share a number.
export async function nextBranchNumber(tx: Tx, branchId: string, kind: "PO" | "TR" | "QT" | "INV"): Promise<string> {
  let rows: { seq: number }[];
  switch (kind) {
    case "PO":
      rows = await tx.$queryRaw<{ seq: number }[]>`UPDATE "branches" SET "purchase_order_seq" = "purchase_order_seq" + 1 WHERE "id" = ${branchId} RETURNING "purchase_order_seq" AS seq`;
      break;
    case "TR":
      rows = await tx.$queryRaw<{ seq: number }[]>`UPDATE "branches" SET "transfer_seq" = "transfer_seq" + 1 WHERE "id" = ${branchId} RETURNING "transfer_seq" AS seq`;
      break;
    case "QT":
      rows = await tx.$queryRaw<{ seq: number }[]>`UPDATE "branches" SET "quote_seq" = "quote_seq" + 1 WHERE "id" = ${branchId} RETURNING "quote_seq" AS seq`;
      break;
    case "INV":
      rows = await tx.$queryRaw<{ seq: number }[]>`UPDATE "branches" SET "invoice_seq" = "invoice_seq" + 1 WHERE "id" = ${branchId} RETURNING "invoice_seq" AS seq`;
      break;
  }
  const branch = await tx.branch.findUniqueOrThrow({ where: { id: branchId }, select: { code: true } });
  return `${kind}-${branch.code}-${String(Number(rows[0].seq)).padStart(6, "0")}`;
}

// Holds a lock on the branch row until the transaction ends. Used where two requests must not both
// pass a check, such as starting a stocktake while another one is open.
export async function lockBranch(tx: Tx, branchId: string): Promise<void> {
  await tx.$queryRaw`SELECT "id" FROM "branches" WHERE "id" = ${branchId} FOR UPDATE`;
}
