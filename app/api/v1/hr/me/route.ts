import { prisma } from "../../../../../lib/db";
import { ok, requireSession, route } from "../../../../../lib/http";
import { businessTimezone, localYmd, ownEmployee } from "../../../../../lib/hr";
import { noonUtc } from "../../../../../lib/accounting";

// The signed-in person's HR summary: their employee record if their login is linked, and today's attendance.
export const GET = route(async () => {
  const session = await requireSession();
  const today = localYmd(await businessTimezone(session.businessId));
  const employee = await ownEmployee(session.businessId, session.sub);
  const record = employee
    ? await prisma.attendanceRecord.findUnique({ where: { employeeId_date: { employeeId: employee.id, date: noonUtc(today) } } })
    : null;
  return ok({
    today,
    employee: employee ? { id: employee.id, name: employee.name } : null,
    attendance: record ? { checkIn: record.checkIn, checkOut: record.checkOut } : null,
  });
});
