import { z } from "zod";
import type { LeaveStatus } from "@prisma/client";
import { prisma } from "./db";
import { ApiError } from "./http";
import { dayRange, noonUtc } from "./accounting";

// HR rules: employee records, attendance on the business's local day, leave types and requests.
// Leave days are calendar days counted inclusively (a Monday to Wednesday request is 3 days).
// A leave balance counts the approved requests that start in the calendar year.

const ymd = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a date like 2026-12-31");
const optionalText = (max: number) => z.string().trim().max(max).nullable().optional();

export const employeeCreateSchema = z.object({
  name: z.string().trim().min(2).max(120),
  // A blank email from a form means "none", so "" is accepted alongside a real address.
  email: z.union([z.literal(""), z.string().trim().email().max(200)]).nullable().optional(),
  phone: optionalText(40),
  jobTitle: optionalText(120),
  department: optionalText(120),
  startDate: ymd.nullable().optional(),
  userId: z.string().min(1).nullable().optional(),
  isActive: z.boolean().optional(),
});
export const employeeUpdateSchema = employeeCreateSchema.partial();

export const leaveTypeCreateSchema = z.object({
  name: z.string().trim().min(2).max(60),
  daysPerYear: z.number().int().min(0).max(366),
});
export const leaveTypeUpdateSchema = z.object({
  name: z.string().trim().min(2).max(60).optional(),
  daysPerYear: z.number().int().min(0).max(366).optional(),
  isArchived: z.boolean().optional(),
});

export const leaveRequestSchema = z
  .object({
    leaveTypeId: z.string().min(1),
    startDate: ymd,
    endDate: ymd,
    reason: optionalText(500),
    // Managers can request leave for someone else. Everyone else requests for their own record.
    employeeId: z.string().min(1).optional(),
  })
  .refine((v) => v.endDate >= v.startDate, { message: "The end date is before the start date", path: ["endDate"] });

export const leaveDecisionSchema = z
  .object({
    decision: z.enum(["APPROVE", "REFUSE", "CANCEL"]),
    note: optionalText(500),
  })
  .refine((v) => v.decision !== "REFUSE" || (v.note ?? "").length >= 2, { message: "Give a reason for refusing", path: ["note"] });

// The business's local calendar day as yyyy-mm-dd, for attendance.
export function localYmd(timeZone: string, at: Date = new Date()): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone, year: "numeric", month: "2-digit", day: "2-digit" }).format(at);
}

// Inclusive count of calendar days between two yyyy-mm-dd dates.
export function inclusiveDays(start: string, end: string): number {
  const a = Date.parse(`${start}T00:00:00Z`);
  const b = Date.parse(`${end}T00:00:00Z`);
  return Math.round((b - a) / 86_400_000) + 1;
}

export async function businessTimezone(businessId: string): Promise<string> {
  const biz = await prisma.business.findUnique({ where: { id: businessId }, select: { timezone: true } });
  return biz?.timezone || "UTC";
}

// The employee record linked to the signed-in login, or null when the login has none.
export async function ownEmployee(businessId: string, userId: string) {
  return prisma.employee.findFirst({ where: { businessId, userId, isActive: true } });
}

// Refuses the request when another approved or pending request for the same person overlaps it.
export async function assertNoOverlap(
  businessId: string,
  employeeId: string,
  start: string,
  end: string,
  statuses: LeaveStatus[],
  exceptId?: string,
) {
  const clash = await prisma.leaveRequest.findFirst({
    where: {
      businessId,
      employeeId,
      status: { in: statuses },
      startDate: { lte: noonUtc(end) },
      endDate: { gte: noonUtc(start) },
      ...(exceptId ? { id: { not: exceptId } } : {}),
    },
    select: { id: true, startDate: true, endDate: true },
  });
  if (clash) throw new ApiError(409, "These dates overlap another leave request for this person");
}

// Allowance for the year, what has been approved for requests starting in it, and what is pending.
export async function balanceFor(businessId: string, employeeId: string, leaveTypeId: string, year: string) {
  const type = await prisma.leaveType.findFirst({ where: { id: leaveTypeId, businessId } });
  if (!type) throw new ApiError(404, "Leave type not found");
  const yearRange = { startDate: dayRange(`${year}-01-01`, `${year}-12-31`) };
  const [approved, pending] = await Promise.all([
    prisma.leaveRequest.aggregate({ where: { businessId, employeeId, leaveTypeId, status: "APPROVED", ...yearRange }, _sum: { days: true } }),
    prisma.leaveRequest.aggregate({ where: { businessId, employeeId, leaveTypeId, status: "PENDING", ...yearRange }, _sum: { days: true } }),
  ]);
  const taken = approved._sum.days ?? 0;
  const pendingDays = pending._sum.days ?? 0;
  return { allowance: type.daysPerYear, taken, pending: pendingDays, remaining: type.daysPerYear - taken };
}

// A login can be linked to one employee record. The login must belong to this business and be active.
export async function assertLinkable(businessId: string, userId: string | null, employeeId: string | null) {
  if (!userId) return;
  const user = await prisma.user.findFirst({ where: { id: userId, businessId, isActive: true }, select: { id: true } });
  if (!user) throw new ApiError(422, "Choose an active login from this business");
  const taken = await prisma.employee.findFirst({
    where: { userId, ...(employeeId ? { id: { not: employeeId } } : {}) },
    select: { id: true },
  });
  if (taken) throw new ApiError(409, "That login is already linked to another employee");
}
