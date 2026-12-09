import { prisma } from "../../../../../lib/db";
import { ApiError, ok, requireSession, route } from "../../../../../lib/http";
import { balanceFor, businessTimezone, localYmd, ownEmployee } from "../../../../../lib/hr";
import { can } from "../../../../../lib/rbac";

// Leave left for each active person and active leave type in a year. Managers see everyone; others see themselves.
export const GET = route(async (req) => {
  const session = await requireSession();
  const tz = await businessTimezone(session.businessId);
  const year = new URL(req.url).searchParams.get("year") ?? localYmd(tz).slice(0, 4);
  if (!/^\d{4}$/.test(year)) throw new ApiError(400, "Choose a year like 2026");

  let employees;
  if (can.manageStaffRecords(session.role)) {
    employees = await prisma.employee.findMany({ where: { businessId: session.businessId, isActive: true }, orderBy: { name: "asc" }, select: { id: true, name: true } });
  } else {
    const own = await ownEmployee(session.businessId, session.sub);
    employees = own ? [{ id: own.id, name: own.name }] : [];
  }
  const types = await prisma.leaveType.findMany({ where: { businessId: session.businessId, isArchived: false }, orderBy: { name: "asc" }, select: { id: true, name: true } });

  const rows = [];
  for (const e of employees) {
    for (const t of types) {
      rows.push({ employeeId: e.id, employeeName: e.name, leaveTypeId: t.id, leaveTypeName: t.name, year, ...(await balanceFor(session.businessId, e.id, t.id, year)) });
    }
  }
  return ok(rows);
});
