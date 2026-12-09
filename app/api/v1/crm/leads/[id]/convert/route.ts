import { ApiError, ok, requireSession, route } from "../../../../../../../lib/http";
import { can } from "../../../../../../../lib/rbac";
import { convertLead } from "../../../../../../../lib/crm";

type Ctx = { params: Promise<{ id: string }> };

// Creates a customer account from the lead and links them. Refused when the lead is already a customer.
export const POST = route<Ctx>(async (_req, { params }) => {
  const session = await requireSession();
  if (!can.manageCrm(session.role) || !can.manageCustomers(session.role)) throw new ApiError(403, "Forbidden");
  const { id } = await params;
  return ok(await convertLead(session.businessId, id), 201);
});
