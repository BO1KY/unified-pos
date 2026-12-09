import { ApiError, ok, requireSession, route } from "../../../../../lib/http";
import { createStandardChart } from "../../../../../lib/accounting";
import { can } from "../../../../../lib/rbac";

// Creates the standard chart of accounts. Refused when the business already has accounts.
export const POST = route(async () => {
  const session = await requireSession();
  if (!can.manageAccounts(session.role)) throw new ApiError(403, "Forbidden");
  return ok(await createStandardChart(session.businessId), 201);
});
