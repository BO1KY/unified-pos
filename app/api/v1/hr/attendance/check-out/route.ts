import { prisma } from "../../../../../../lib/db";
import { ApiError, ok, requireSession, route } from "../../../../../../lib/http";
import { businessTimezone, localYmd, ownEmployee } from "../../../../../../lib/hr";
import { noonUtc } from "../../../../../../lib/accounting";

// Records a check-out for today. Needs a check-in today, and only one check-out.
export const POST = route(async () => {
  const session = await requireSession();
  const employee = await ownEmployee(session.businessId, session.sub);
  if (!employee) throw new ApiError(422, "Your login is not linked to an employee record");
  const today = localYmd(await businessTimezone(session.businessId));
  const record = await prisma.attendanceRecord.findUnique({
    where: { employeeId_date: { employeeId: employee.id, date: noonUtc(today) } },
  });
  if (!record) throw new ApiError(409, "Check in before you check out");
  if (record.checkOut) throw new ApiError(409, "You have already checked out today");
  return ok(await prisma.attendanceRecord.update({ where: { id: record.id }, data: { checkOut: new Date() } }));
});
