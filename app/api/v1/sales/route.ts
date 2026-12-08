import { prisma } from "../../../../lib/db";
import { ok, readJson, requireSession, route } from "../../../../lib/http";
import { saleCreateSchema } from "../../../../lib/schemas";
import { createSale } from "../../../../lib/sales";

export const GET = route(async (req) => {
  const session = await requireSession();
  const p = new URL(req.url).searchParams;
  const from = p.get("from");
  const to = p.get("to");
  const sales = await prisma.sale.findMany({
    where: {
      branchId: session.branchId,
      // Cashiers only see their own receipts; managers and admins see the whole branch.
      ...(session.role === "CASHIER" ? { cashierId: session.sub } : {}),
      ...(p.get("shiftId") ? { shiftId: p.get("shiftId")! } : {}),
      ...(from || to
        ? { createdAt: { ...(from ? { gte: new Date(from) } : {}), ...(to ? { lte: new Date(to) } : {}) } }
        : {}),
    },
    include: { items: true, payments: true, cashier: { select: { name: true } }, customer: { select: { name: true } } },
    orderBy: { createdAt: "desc" },
    take: 200,
  });
  return ok(sales);
});

export const POST = route(async (req) => {
  const session = await requireSession();
  const body = saleCreateSchema.parse(await readJson(req));
  const { sale, duplicate } = await createSale(session, body);
  return ok({ ...sale, duplicate }, duplicate ? 200 : 201);
});
