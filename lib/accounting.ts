import { z } from "zod";
import type { AccountType } from "@prisma/client";
import { prisma } from "./db";
import { ApiError } from "./http";

// Accounting rules: a chart of accounts, balanced journal entries, and reports calculated from
// journal lines. Money is integer cents. Entry dates are stored at noon UTC so a date never shifts
// to the previous or next day when it is read back in most time zones.

export const ACCOUNT_TYPES = ["ASSET", "LIABILITY", "EQUITY", "INCOME", "EXPENSE"] as const;
const DEBIT_NORMAL: AccountType[] = ["ASSET", "EXPENSE"];

// A small standard chart a shop can start from. Codes follow the usual ranges: 1 assets, 2 liabilities,
// 3 equity, 4 income, 5-6 expenses. The owner can rename, add or archive accounts afterwards.
export const STANDARD_CHART: { code: string; name: string; type: AccountType }[] = [
  { code: "1000", name: "Cash on hand", type: "ASSET" },
  { code: "1010", name: "Bank account", type: "ASSET" },
  { code: "1100", name: "Accounts receivable", type: "ASSET" },
  { code: "1200", name: "Inventory", type: "ASSET" },
  { code: "2000", name: "Accounts payable", type: "LIABILITY" },
  { code: "2100", name: "Sales tax payable", type: "LIABILITY" },
  { code: "3000", name: "Owner's capital", type: "EQUITY" },
  { code: "3100", name: "Retained earnings", type: "EQUITY" },
  { code: "4000", name: "Sales revenue", type: "INCOME" },
  { code: "4100", name: "Other income", type: "INCOME" },
  { code: "5000", name: "Cost of goods sold", type: "EXPENSE" },
  { code: "6000", name: "Rent", type: "EXPENSE" },
  { code: "6100", name: "Wages", type: "EXPENSE" },
  { code: "6200", name: "Utilities", type: "EXPENSE" },
  { code: "6900", name: "Other expenses", type: "EXPENSE" },
];

const dateText = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a date like 2026-12-31");
const cents = z.number().int().nonnegative().max(1_000_000_000_000);

export const accountCreateSchema = z.object({
  code: z.string().trim().regex(/^[0-9A-Za-z.-]{1,12}$/, "Codes use letters, digits, dots or dashes (max 12)"),
  name: z.string().trim().min(2).max(120),
  type: z.enum(ACCOUNT_TYPES),
});

export const accountUpdateSchema = z.object({
  name: z.string().trim().min(2).max(120).optional(),
  isArchived: z.boolean().optional(),
});

const journalLineSchema = z
  .object({
    accountId: z.string().min(1),
    debit: cents.default(0),
    credit: cents.default(0),
    memo: z.string().trim().max(200).nullable().optional(),
  })
  .refine((l) => (l.debit > 0) !== (l.credit > 0), "Each line needs a debit or a credit, not both and not neither");

export const journalEntrySchema = z
  .object({
    entryDate: dateText,
    memo: z.string().trim().min(2).max(200),
    lines: z.array(journalLineSchema).min(2, "An entry needs at least two lines"),
  })
  .superRefine((entry, ctx) => {
    const debit = entry.lines.reduce((s, l) => s + l.debit, 0);
    const credit = entry.lines.reduce((s, l) => s + l.credit, 0);
    if (debit !== credit) ctx.addIssue({ code: "custom", message: `Debits and credits differ by ${Math.abs(debit - credit)} cents` });
    if (debit === 0) ctx.addIssue({ code: "custom", message: "An entry needs an amount" });
  });

// Parses a yyyy-mm-dd date at noon UTC, the stored form of an entry date.
export const noonUtc = (ymd: string) => new Date(`${ymd}T12:00:00.000Z`);

// Start and end of a yyyy-mm-dd range in UTC, inclusive.
export function dayRange(from: string, to: string) {
  return { gte: new Date(`${from}T00:00:00.000Z`), lte: new Date(`${to}T23:59:59.999Z`) };
}

// Creates the standard chart when the business has no accounts yet. Returns how many were created.
export async function createStandardChart(businessId: string) {
  const existing = await prisma.account.count({ where: { businessId } });
  if (existing > 0) throw new ApiError(409, "This business already has accounts");
  await prisma.account.createMany({ data: STANDARD_CHART.map((a) => ({ ...a, businessId })) });
  return { created: STANDARD_CHART.length };
}

// Posts a balanced entry. Accounts must belong to this business and be active. The entry number
// comes from a counter on the business, incremented in the same transaction.
export async function postEntry(businessId: string, userId: string, body: z.infer<typeof journalEntrySchema>, extra?: { reversesId?: string }) {
  const ids = [...new Set(body.lines.map((l) => l.accountId))];
  const accounts = await prisma.account.findMany({ where: { id: { in: ids }, businessId } });
  if (accounts.length !== ids.length) throw new ApiError(422, "Every line needs an account from this business");
  if (accounts.some((a) => a.isArchived)) throw new ApiError(422, "Archived accounts cannot take new entries");

  return prisma.$transaction(async (tx) => {
    const biz = await tx.business.update({ where: { id: businessId }, data: { journalEntrySeq: { increment: 1 } }, select: { journalEntrySeq: true } });
    return tx.journalEntry.create({
      data: {
        businessId,
        number: biz.journalEntrySeq,
        entryDate: noonUtc(body.entryDate),
        memo: body.memo,
        createdById: userId,
        reversesId: extra?.reversesId ?? null,
        lines: {
          create: body.lines.map((l) => ({ accountId: l.accountId, debit: l.debit, credit: l.credit, memo: l.memo || null })),
        },
      },
      include: { lines: true },
    });
  });
}

// Corrects a posted entry by posting its mirror image on today's date. An entry can be reversed once.
export async function reverseEntry(businessId: string, userId: string, entryId: string) {
  const original = await prisma.journalEntry.findFirst({
    where: { id: entryId, businessId },
    include: { lines: true, reversedBy: { select: { id: true } } },
  });
  if (!original) throw new ApiError(404, "Entry not found");
  if (original.reversesId) throw new ApiError(409, "A reversal cannot be reversed");
  if (original.reversedBy) throw new ApiError(409, "This entry has already been reversed");

  const today = new Date().toISOString().slice(0, 10);
  return postEntry(
    businessId,
    userId,
    {
      entryDate: today,
      memo: `Reversal of JE-${String(original.number).padStart(6, "0")}: ${original.memo}`,
      lines: original.lines.map((l) => ({ accountId: l.accountId, debit: l.credit, credit: l.debit, memo: l.memo })),
    },
    { reversesId: original.id },
  );
}

type Sums = { accountId: string; debit: number; credit: number };

async function sumsByAccount(businessId: string, where: { gte?: Date; lte?: Date; lt?: Date }): Promise<Map<string, Sums>> {
  const rows = await prisma.journalLine.groupBy({
    by: ["accountId"],
    where: { entry: { businessId, entryDate: where } },
    _sum: { debit: true, credit: true },
  });
  return new Map(rows.map((r) => [r.accountId, { accountId: r.accountId, debit: r._sum.debit ?? 0, credit: r._sum.credit ?? 0 }]));
}

// Balance of one account on its normal side: debits for assets and expenses, credits for the rest.
const naturalBalance = (type: AccountType, s: { debit: number; credit: number }) =>
  DEBIT_NORMAL.includes(type) ? s.debit - s.credit : s.credit - s.debit;

export async function trialBalance(businessId: string, from: string, to: string) {
  const sums = await sumsByAccount(businessId, dayRange(from, to));
  const accounts = await prisma.account.findMany({ where: { businessId }, orderBy: { code: "asc" } });
  const rows = accounts
    .map((a) => ({ id: a.id, code: a.code, name: a.name, type: a.type, debit: sums.get(a.id)?.debit ?? 0, credit: sums.get(a.id)?.credit ?? 0 }))
    .filter((r) => r.debit !== 0 || r.credit !== 0);
  const totalDebit = rows.reduce((s, r) => s + r.debit, 0);
  const totalCredit = rows.reduce((s, r) => s + r.credit, 0);
  return { from, to, rows, totalDebit, totalCredit, balanced: totalDebit === totalCredit };
}

export async function profitAndLoss(businessId: string, from: string, to: string) {
  const sums = await sumsByAccount(businessId, dayRange(from, to));
  const accounts = await prisma.account.findMany({ where: { businessId, type: { in: ["INCOME", "EXPENSE"] } }, orderBy: { code: "asc" } });
  const lines = accounts
    .map((a) => ({ id: a.id, code: a.code, name: a.name, type: a.type, amount: naturalBalance(a.type, sums.get(a.id) ?? { debit: 0, credit: 0 }) }))
    .filter((l) => l.amount !== 0);
  const income = lines.filter((l) => l.type === "INCOME");
  const expenses = lines.filter((l) => l.type === "EXPENSE");
  const totalIncome = income.reduce((s, l) => s + l.amount, 0);
  const totalExpenses = expenses.reduce((s, l) => s + l.amount, 0);
  return { from, to, income, expenses, totalIncome, totalExpenses, netProfit: totalIncome - totalExpenses };
}

export async function balanceSheet(businessId: string, asOf: string) {
  const sums = await sumsByAccount(businessId, { lte: dayRange(asOf, asOf).lte });
  const accounts = await prisma.account.findMany({ where: { businessId }, orderBy: { code: "asc" } });
  const pick = (types: AccountType[]) =>
    accounts
      .filter((a) => types.includes(a.type))
      .map((a) => ({ id: a.id, code: a.code, name: a.name, amount: naturalBalance(a.type, sums.get(a.id) ?? { debit: 0, credit: 0 }) }))
      .filter((l) => l.amount !== 0);
  const assets = pick(["ASSET"]);
  const liabilities = pick(["LIABILITY"]);
  const equity = pick(["EQUITY"]);
  // Profit or loss so far is part of equity until the year is closed: income less expenses.
  const currentEarnings = accounts.reduce((s, a) => {
    if (a.type !== "INCOME" && a.type !== "EXPENSE") return s;
    const amount = naturalBalance(a.type, sums.get(a.id) ?? { debit: 0, credit: 0 });
    return a.type === "INCOME" ? s + amount : s - amount;
  }, 0);
  const totalAssets = assets.reduce((s, l) => s + l.amount, 0);
  const totalLiabilities = liabilities.reduce((s, l) => s + l.amount, 0);
  const totalEquity = equity.reduce((s, l) => s + l.amount, 0) + currentEarnings;
  return {
    asOf,
    assets,
    liabilities,
    equity,
    currentEarnings,
    totalAssets,
    totalLiabilities,
    totalEquity,
    balanced: totalAssets === totalLiabilities + totalEquity,
  };
}

// Every line on one account in date order, with a running balance on the account's normal side.
export async function ledger(businessId: string, accountId: string, from: string, to: string) {
  const account = await prisma.account.findFirst({ where: { id: accountId, businessId } });
  if (!account) throw new ApiError(404, "Account not found");
  const before = await prisma.journalLine.aggregate({
    where: { accountId, entry: { businessId, entryDate: { lt: dayRange(from, from).gte } } },
    _sum: { debit: true, credit: true },
  });
  const opening = naturalBalance(account.type, { debit: before._sum.debit ?? 0, credit: before._sum.credit ?? 0 });
  const lines = await prisma.journalLine.findMany({
    where: { accountId, entry: { businessId, entryDate: dayRange(from, to) } },
    include: { entry: { select: { id: true, number: true, entryDate: true, memo: true } } },
    orderBy: [{ entry: { entryDate: "asc" } }, { entry: { number: "asc" } }],
  });
  let running = opening;
  const rows = lines.map((l) => {
    running += naturalBalance(account.type, { debit: l.debit, credit: l.credit });
    return { entryId: l.entry.id, number: l.entry.number, date: l.entry.entryDate, memo: l.entry.memo, lineMemo: l.memo, debit: l.debit, credit: l.credit, balance: running };
  });
  return { account: { id: account.id, code: account.code, name: account.name, type: account.type }, from, to, opening, rows, closing: running };
}
