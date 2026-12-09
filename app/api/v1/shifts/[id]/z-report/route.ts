import { prisma } from "../../../../../../lib/db";
import { ApiError, ok, requireSession, route } from "../../../../../../lib/http";
import { shiftReport } from "../../../../../../lib/shifts";

type Ctx = { params: Promise<{ id: string }> };

// Z report: the final figures for a closed shift, with expected cash, counted cash and variance.
// Managers and admins only; the X report covers a shift that is still open.
export const GET = route<Ctx>(async (_req, { params }) => {
  const session = await requireSession(["ADMIN", "MANAGER"]);
  const { id } = await params;
  const shift = await prisma.posShift.findFirst({ where: { id, branchId: session.branchId } });
  if (!shift) throw new ApiError(404, "Shift not found");
  if (shift.status !== "CLOSED") throw new ApiError(409, "The shift is still open. Its X report shows the figures so far.");
  return ok(await prisma.$transaction((tx) => shiftReport(tx, shift)));
});
