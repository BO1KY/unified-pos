import { ApiError, ok, requireSession, route } from "../../../../../../lib/http";
import { reverseEntry } from "../../../../../../lib/accounting";
import { can } from "../../../../../../lib/rbac";

type Ctx = { params: Promise<{ id: string }> };

// Posts the mirror image of an entry today. The original stays as it was.
export const POST = route<Ctx>(async (_req, { params }) => {
  const session = await requireSession();
  if (!can.manageAccounts(session.role)) throw new ApiError(403, "Forbidden");
  const { id } = await params;
  return ok(await reverseEntry(session.businessId, session.sub, id), 201);
});
