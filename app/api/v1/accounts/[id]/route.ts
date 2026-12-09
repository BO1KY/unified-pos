import { prisma } from "../../../../../lib/db";
import { ApiError, ok, readJson, requireSession, route } from "../../../../../lib/http";
import { accountUpdateSchema } from "../../../../../lib/accounting";
import { can } from "../../../../../lib/rbac";

type Ctx = { params: Promise<{ id: string }> };

// Rename or archive an account. The code and type stay fixed once an account exists, because
// journal lines are read through them. Archive instead of deleting.
export const PATCH = route<Ctx>(async (req, { params }) => {
  const session = await requireSession();
  if (!can.manageAccounts(session.role)) throw new ApiError(403, "Forbidden");
  const { id } = await params;
  const body = accountUpdateSchema.parse(await readJson(req));
  const account = await prisma.account.findFirst({ where: { id, businessId: session.businessId } });
  if (!account) throw new ApiError(404, "Account not found");
  return ok(await prisma.account.update({ where: { id: account.id }, data: body }));
});
