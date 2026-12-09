import type { LeaveStatus, Prisma } from "@prisma/client";
import { prisma } from "../../../../../lib/db";
import { ApiError, ok, readJson, requireSession, route } from "../../../../../lib/http";
import { assertNoOverlap, inclusiveDays, leaveRequestSchema, ownEmployee } from "../../../../../lib/hr";
import { noonUtc } from "../../../../../lib/accounting";
import { can } from "../../../../../lib/rbac";

const STATUSES = ["PENDING", "APPROVED", "REFUSED", "CANCELLED"] as const;

// Leave requests. Managers see everyone and can filter by status or person. Anyone else sees their own.
export const GET = route(async (req) => {
  const session = await requireSession();
  const p = new URL(req.url).searchParams;
  const status = p.get("status");
  const where: Prisma.LeaveRequestWhereInput = {
    businessId: session.businessId,
    ...(status && (STATUSES as readonly string[]).includes(status) ? { status: status as LeaveStatus } : {}),
  };
  if (can.manageStaffRecords(session.role)) {
    const employeeId = p.get("employeeId");
    if (employeeId) where.employeeId = employeeId;
  } else {
    const own = await ownEmployee(session.businessId, session.sub);
    if (!own) return ok([]);
    where.employeeId = own.id;
  }
  return ok(
    await prisma.leaveRequest.findMany({
      where,
      orderBy: { startDate: "desc" },
      take: 300,
      include: {
        employee: { select: { id: true, name: true } },
        leaveType: { select: { id: true, name: true } },
        decidedBy: { select: { name: true } },
      },
    }),
  );
});

// Files a request as pending. The person can request for themselves; managers can request for anyone.
export const POST = route(async (req) => {
  const session = await requireSession();
  const body = leaveRequestSchema.parse(await readJson(req));
  const manager = can.manageStaffRecords(session.role);
  let employeeId: string;
  if (body.employeeId) {
    if (!manager) throw new ApiError(403, "Only managers can request leave for someone else");
    const employee = await prisma.employee.findFirst({ where: { id: body.employeeId, businessId: session.businessId, isActive: true }, select: { id: true } });
    if (!employee) throw new ApiError(422, "Choose an active employee from this business");
    employeeId = employee.id;
  } else {
    const own = await ownEmployee(session.businessId, session.sub);
    if (!own) throw new ApiError(422, "Your login is not linked to an employee record");
    employeeId = own.id;
  }
  const type = await prisma.leaveType.findFirst({ where: { id: body.leaveTypeId, businessId: session.businessId, isArchived: false }, select: { id: true } });
  if (!type) throw new ApiError(422, "Choose an active leave type");
  await assertNoOverlap(session.businessId, employeeId, body.startDate, body.endDate, ["PENDING", "APPROVED"]);
  return ok(
    await prisma.leaveRequest.create({
      data: {
        businessId: session.businessId,
        employeeId,
        leaveTypeId: type.id,
        startDate: noonUtc(body.startDate),
        endDate: noonUtc(body.endDate),
        days: inclusiveDays(body.startDate, body.endDate),
        reason: body.reason || null,
      },
    }),
    201,
  );
});
