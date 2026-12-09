import { prisma } from "../../../../../lib/db";
import { ApiError, ok, readJson, requireSession, route } from "../../../../../lib/http";
import { shiftCloseSchema } from "../../../../../lib/schemas";
import { lockOpenShift, shiftReport } from "../../../../../lib/shifts";

// Blind count: the cashier enters actual cash; expected is computed server-side (see lib/shifts.ts).
// The response carries the full Z report for the shift as it stands once it is closed.
export const POST = route(async (req) => {
  const session = await requireSession();
  const { actualCash } = shiftCloseSchema.parse(await readJson(req));

  const closed = await prisma.$transaction(async (tx) => {
    const shift = await lockOpenShift(tx, session.branchId);
    if (!shift) throw new ApiError(409, "No open shift to close");
    const { expectedCash } = await shiftReport(tx, shift);
    return tx.posShift.update({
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
  });

  return ok({ ...closed, report: await prisma.$transaction((tx) => shiftReport(tx, closed)) });
});
