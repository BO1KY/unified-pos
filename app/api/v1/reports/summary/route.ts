import { ApiError, ok, requireSession, route } from "../../../../../lib/http";
import { buildSalesReport } from "../../../../../lib/reporting";
import { can } from "../../../../../lib/rbac";

// Sales summary for a date range: totals, daily trend, products, categories, tax by rate,
// payment methods and cashier performance. Managers and admins only.
export const GET = route(async (req) => {
  const session = await requireSession();
  if (!can.seeProfitReports(session.role)) throw new ApiError(403, "Forbidden");
  const p = new URL(req.url).searchParams;
  const from = p.get("from") ? new Date(p.get("from")!) : new Date(new Date().setHours(0, 0, 0, 0));
  const to = p.get("to") ? new Date(p.get("to")!) : new Date();
  if (isNaN(from.getTime()) || isNaN(to.getTime()) || from > to) throw new ApiError(422, "Invalid date range");
  return ok(await buildSalesReport(session.businessId, { from, to, branchId: p.get("branchId") }));
});
