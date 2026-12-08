import { prisma } from "../../../../../lib/db";
import { ApiError, ok, readJson, requireSession, route } from "../../../../../lib/http";
import { shiftCloseSchema } from "../../../../../lib/schemas";
import { currentOpenShift } from "../../../../../lib/sales";

// Blind count: the cashier enters actual cash; expected is computed server-side.
// Expected = float + cash sales - cash refunds + cash received on account.
export const POST = route(async (req) => {
  const session = await requireSession();
  const { actualCash } = shiftCloseSchema.parse(await readJson(req));
  const shift = await currentOpenShift(session.branchId);
  if (!shift) throw new ApiError(409, "No open shift to close");

  const [cashSales, cashRefunds, cashOnAccount] = await Promise.all([
    prisma.salePayment.aggregate({
      where: { method: "CASH", sale: { shiftId: shift.id, status: { not: "VOIDED" } } },
      _sum: { amountApplied: true },
    }),
    prisma.refund.aggregate({ where: { shiftId: shift.id, method: "CASH" }, _sum: { amount: true } }),
    prisma.customerPayment.aggregate({ where: { shiftId: shift.id, method: "CASH" }, _sum: { amount: true } }),
  ]);
  const expectedCash =
    shift.openingFloat +
    (cashSales._sum.amountApplied ?? 0) -
    (cashRefunds._sum.amount ?? 0) +
    (cashOnAccount._sum.amount ?? 0);

  const closed = await prisma.posShift.update({
    where: { id: shift.id },
    data: {
      status: "CLOSED",
      closedById: session.sub,
      closedAt: new Date(),
      expectedCash,
      actualCash,
      variance: actualCash - expectedCash,
    },
  });
  return ok(closed);
});
