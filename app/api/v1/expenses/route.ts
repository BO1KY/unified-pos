import { prisma } from "../../../../lib/db";
import { ApiError, ok, readJson, requireSession, route } from "../../../../lib/http";
import { can } from "../../../../lib/rbac";
import { expenseCreateSchema } from "../../../../lib/schemas";

// Expenses are stored against the day they were spent (UTC midnight). Filters use the same days.
const DAY = /^\d{4}-\d{2}-\d{2}$/;

// Expenses for this branch, with totals by category for the chosen days.
export const GET = route(async (req) => {
  const session = await requireSession();
  if (!can.recordExpenses(session.role)) throw new ApiError(403, "Forbidden");

  const p = new URL(req.url).searchParams;
  const from = p.get("from");
  const to = p.get("to");
  if ((from && !DAY.test(from)) || (to && !DAY.test(to))) throw new ApiError(422, "Dates must be YYYY-MM-DD");

  const expenseDate: { gte?: Date; lte?: Date } = {};
  if (from) expenseDate.gte = new Date(`${from}T00:00:00.000Z`);
  if (to) expenseDate.lte = new Date(`${to}T23:59:59.999Z`);
  const where = { branchId: session.branchId, ...(from || to ? { expenseDate } : {}) };

  const [items, groups] = await Promise.all([
    prisma.expense.findMany({
      where,
      orderBy: [{ expenseDate: "desc" }, { createdAt: "desc" }],
      take: 300,
      include: { recordedBy: { select: { name: true } } },
    }),
    prisma.expense.groupBy({
      by: ["category"],
      where,
      _sum: { amount: true, taxAmount: true },
      _count: { _all: true },
      orderBy: { category: "asc" },
    }),
  ]);

  const byCategory = groups.map((g) => ({
    category: g.category,
    count: g._count._all,
    amount: g._sum.amount ?? 0,
    taxAmount: g._sum.taxAmount ?? 0,
  }));
  return ok({
    items,
    byCategory,
    total: byCategory.reduce((s, g) => s + g.amount, 0),
    taxTotal: byCategory.reduce((s, g) => s + g.taxAmount, 0),
  });
});

// Logs an expense. The amount includes tax, which is recorded separately so it can be reported.
export const POST = route(async (req) => {
  const session = await requireSession();
  if (!can.recordExpenses(session.role)) throw new ApiError(403, "Forbidden");
  const body = expenseCreateSchema.parse(await readJson(req));
  const day = body.expenseDate ?? new Date().toISOString().slice(0, 10);
  const expense = await prisma.expense.create({
    data: {
      branchId: session.branchId,
      recordedById: session.sub,
      category: body.category,
      description: body.description ?? null,
      amount: body.amount,
      taxAmount: body.taxAmount ?? 0,
      paidBy: body.paidBy,
      expenseDate: new Date(`${day}T00:00:00.000Z`),
    },
    include: { recordedBy: { select: { name: true } } },
  });
  return ok(expense, 201);
});
