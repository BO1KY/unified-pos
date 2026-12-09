import { prisma } from "../../../../../../lib/db";
import { ApiError, ok, requireSession, route } from "../../../../../../lib/http";
import { currentOpenShift } from "../../../../../../lib/sales";
import { shiftReport } from "../../../../../../lib/shifts";

// X report: the open shift's figures so far, read without closing it.
// Cashiers get sales counts and totals and their cash movements, but not the cash breakdown,
// expected cash or variance. Otherwise they could work out the drawer total and skip the count.
export const GET = route(async () => {
  const session = await requireSession();
  const shift = await currentOpenShift(session.branchId);
  if (!shift) throw new ApiError(409, "No open shift on this register");
  const report = await prisma.$transaction((tx) => shiftReport(tx, shift));
  if (session.role === "CASHIER") {
    return ok({
      shiftId: report.shiftId,
      status: report.status,
      openedAt: report.openedAt,
      openingFloat: report.openingFloat,
      sales: report.sales,
      refunds: { count: report.refunds.count },
      cashMovements: report.cashMovements,
    });
  }
  return ok(report);
});
