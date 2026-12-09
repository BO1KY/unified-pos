import { prisma } from "../../../../../lib/db";
import { ApiError, ok, readJson, requireSession, route } from "../../../../../lib/http";
import { leaveTypeCreateSchema } from "../../../../../lib/hr";
import { can } from "../../../../../lib/rbac";

// Leave types. Everyone signed in sees the active ones so they can request leave.
// ?includeArchived=1 is for managers and admins.
export const GET = route(async (req) => {
  const session = await requireSession();
  const includeArchived = new URL(req.url).searchParams.get("includeArchived") === "1" && can.manageStaffRecords(session.role);
  return ok(
    await prisma.leaveType.findMany({
      where: { businessId: session.businessId, ...(includeArchived ? {} : { isArchived: false }) },
      orderBy: { name: "asc" },
    }),
  );
});

export const POST = route(async (req) => {
  const session = await requireSession();
  if (!can.manageStaffRecords(session.role)) throw new ApiError(403, "Forbidden");
  const body = leaveTypeCreateSchema.parse(await readJson(req));
  return ok(await prisma.leaveType.create({ data: { businessId: session.businessId, name: body.name, daysPerYear: body.daysPerYear } }), 201);
});
