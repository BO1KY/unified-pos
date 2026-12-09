import { Prisma } from "@prisma/client";
import { prisma } from "./db";
import type { Session } from "./auth";
import { ApiError } from "./http";

// Receipt numbers are "<branch code>-<six digit sequence>", issued in order for each branch.
// A till that goes offline is given a block of numbers to use. Numbers in a block are unique,
// so offline receipts keep the number that was printed. Unused numbers in a block show as gaps.

export const RECEIPT_BLOCK_DEFAULT = 25;

type Tx = Prisma.TransactionClient;

export function formatReceiptNumber(code: string, seq: number): string {
  return `${code}-${String(seq).padStart(6, "0")}`;
}

// Returns the sequence in "CODE-000123" for this branch code, or null when the number is not ours.
export function parseReceiptNumber(code: string, receipt: string): number | null {
  const prefix = `${code}-`;
  if (!receipt.startsWith(prefix)) return null;
  const digits = receipt.slice(prefix.length);
  if (!/^\d{1,9}$/.test(digits)) return null;
  return Number(digits);
}

// Moves the branch counter forward by `count` and returns the last number reserved.
// The UPDATE is atomic, so two tills can never be given the same number.
async function advanceSequence(tx: Tx, branchId: string, count: number): Promise<number> {
  const rows = await tx.$queryRaw<{ seq: number }[]>`
    UPDATE "branches" SET "receipt_seq" = "receipt_seq" + ${count}
    WHERE "id" = ${branchId}
    RETURNING "receipt_seq" AS seq`;
  if (rows.length !== 1) throw new ApiError(404, "Branch not found");
  return Number(rows[0].seq);
}

export async function nextReceiptNumber(tx: Tx, branch: { id: string; code: string }): Promise<string> {
  return formatReceiptNumber(branch.code, await advanceSequence(tx, branch.id, 1));
}

// Reserves a block of numbers for a till to use while offline.
export async function reserveReceiptBlock(session: Session, size: number = RECEIPT_BLOCK_DEFAULT) {
  const branch = await prisma.branch.findFirst({ where: { id: session.branchId, businessId: session.businessId } });
  if (!branch) throw new ApiError(404, "Branch not found");
  return prisma.$transaction(async (tx) => {
    const last = await advanceSequence(tx, branch.id, size);
    const from = last - size + 1;
    const block = await tx.receiptBlock.create({ data: { branchId: branch.id, fromSeq: from, toSeq: last } });
    return { blockId: block.id, prefix: branch.code, from, to: last };
  });
}

// An offline sale keeps the number the till printed when that number lies in a block this branch
// reserved and no sale has taken it. Otherwise the caller falls back to a fresh number.
export async function acceptOfflineReceiptNumber(tx: Tx, branch: { id: string; code: string }, candidate: string): Promise<string | null> {
  const seq = parseReceiptNumber(branch.code, candidate);
  if (seq === null) return null;
  const block = await tx.receiptBlock.findFirst({
    where: { branchId: branch.id, fromSeq: { lte: seq }, toSeq: { gte: seq } },
    select: { id: true },
  });
  if (!block) return null;
  const taken = await tx.sale.findUnique({ where: { receiptNumber: candidate }, select: { id: true } });
  return taken ? null : candidate;
}
