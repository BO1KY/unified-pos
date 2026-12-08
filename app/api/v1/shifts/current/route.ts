import { ok, requireSession, route } from "../../../../../lib/http";
import { currentOpenShift } from "../../../../../lib/sales";

export const GET = route(async () => {
  const session = await requireSession();
  return ok(await currentOpenShift(session.branchId));
});
