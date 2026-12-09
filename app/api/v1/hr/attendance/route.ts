import { prisma } from "../../../../../lib/db";
import { ApiError, ok, requireSession, route } from "../../../../../lib/http";
import { ownEmployee } from "../../../../../lib/hr";
import { dayRange } from "../../../../../lib/accounting";
import { can } from "../../../../../lib/rbac";

const ymd = (v: string | null) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);

// Attendance between two dates. Managers see everyone and can filter by employee. Anyone else sees only their own.
export const GET = route(async (req) => {
  const session = await requireSession();
  const p = new URL(req.url).searchParams;
  const from = ymd(p.get("from"));
  const to = ymd(p.get("to"));
  if (!from || !to) throw new ApiError(400, "Choose a from and to date");
  if (from > to) throw new ApiError(400, "The from date is after the to date");

  const manager = can.manageStaffRecords(session.role);
  let employeeId: string | undefined;
  if (manager) {
    employeeId = p.get("employeeId") ?? undefined;
  } else {
    const own = await ownEmployee(session.businessId, session.sub);
    if (!own) return ok([]);
    employeeId = own.id;
  }
  return ok(
    await prisma.attendanceRecord.findMany({
      where: { businessId: session.businessId, date: dayRange(from, to), ...(employeeId ? { employeeId } : {}) },
      orderBy: [{ date: "desc" }, { checkIn: "desc" }],
      take: 500,
      include: { employee: { select: { id: true, name: true } } },
    }),
  );
});
