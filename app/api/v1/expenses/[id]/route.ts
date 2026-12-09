import { prisma } from "../../../../../lib/db";
import { ApiError, ok, requireSession, route } from "../../../../../lib/http";
import { can } from "../../../../../lib/rbac";

type Ctx = { params: Promise<{ id: string }> };

// Removes a mistaken expense. Only admins can do this, so the record of spending cannot be quietly edited away.
export const DELETE = route<Ctx>(async (_req, { params }) => {
  const session = await requireSession();
  if (!can.manageBusiness(session.role)) throw new ApiError(403, "Forbidden");
  const { id } = await params;
  const done = await prisma.expense.deleteMany({ where: { id, branchId: session.branchId } });
  if (done.count !== 1) throw new ApiError(404, "Expense not found");
  return ok({ deleted: true });
});
