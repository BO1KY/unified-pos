import type { Prisma } from "@prisma/client";
import { ApiError } from "./http";
import { can } from "./rbac";
import type { Session } from "./auth";
import type { Tx } from "./stock";

// Purchasing, stocktakes and transfers change stock and cost, so they follow the stock permission.
export function requireStockManager(session: Session) {
  if (!can.adjustStock(session.role)) throw new ApiError(403, "Forbidden");
}

export const purchaseOrderInclude = {
  supplier: { select: { id: true, name: true } },
  lines: { orderBy: { id: "asc" }, include: { product: { select: { name: true, sku: true } } } },
} satisfies Prisma.PurchaseOrderInclude;

export const stocktakeInclude = {
  lines: {
    orderBy: { product: { name: "asc" } },
    include: { product: { select: { name: true, sku: true, barcode: true } } },
  },
} satisfies Prisma.StocktakeInclude;

export const transferInclude = {
  fromBranch: { select: { id: true, code: true, name: true } },
  toBranch: { select: { id: true, code: true, name: true } },
  lines: { orderBy: { id: "asc" }, include: { product: { select: { name: true, sku: true } } } },
} satisfies Prisma.StockTransferInclude;

// Locks one document row for the rest of the transaction, so two requests cannot both move it on.
// Returns the row's status, or null when no document in this branch has that id.
export async function lockPurchaseOrder(tx: Tx, id: string, branchId: string) {
  const rows = await tx.$queryRaw<{ status: string }[]>`SELECT "status" FROM "purchase_orders" WHERE "id" = ${id} AND "branch_id" = ${branchId} FOR UPDATE`;
  return rows[0] ?? null;
}

export async function lockStocktake(tx: Tx, id: string, branchId: string) {
  const rows = await tx.$queryRaw<{ status: string }[]>`SELECT "status" FROM "stocktakes" WHERE "id" = ${id} AND "branch_id" = ${branchId} FOR UPDATE`;
  return rows[0] ?? null;
}

export async function lockTransfer(tx: Tx, id: string, branchId: string, side: "from" | "to") {
  const rows =
    side === "from"
      ? await tx.$queryRaw<{ status: string }[]>`SELECT "status" FROM "stock_transfers" WHERE "id" = ${id} AND "from_branch_id" = ${branchId} FOR UPDATE`
      : await tx.$queryRaw<{ status: string }[]>`SELECT "status" FROM "stock_transfers" WHERE "id" = ${id} AND "to_branch_id" = ${branchId} FOR UPDATE`;
  return rows[0] ?? null;
}
