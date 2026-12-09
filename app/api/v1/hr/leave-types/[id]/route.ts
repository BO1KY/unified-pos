import { prisma } from "../../../../../../lib/db";
import { ApiError, ok, readJson, requireSession, route } from "../../../../../../lib/http";
import { leaveTypeUpdateSchema } from "../../../../../../lib/hr";
import { can } from "../../../../../../lib/rbac";

type Ctx = { params: Promise<{ id: string }> };

// Rename, change the yearly allowance, or archive a leave type. Archived types keep their history.
export const PATCH = route<Ctx>(async (req, { params }) => {
  const session = await requireSession();
  if (!can.manageStaffRecords(session.role)) throw new ApiError(403, "Forbidden");
  const { id } = await params;
  const body = leaveTypeUpdateSchema.parse(await readJson(req));
  const type = await prisma.leaveType.findFirst({ where: { id, businessId: session.businessId } });
  if (!type) throw new ApiError(404, "Leave type not found");
  return ok(await prisma.leaveType.update({ where: { id: type.id }, data: body }));
});
