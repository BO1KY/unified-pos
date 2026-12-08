import { ApiError, ok, readJson, requireSession, route } from "../../../../../../lib/http";
import { voidSchema } from "../../../../../../lib/schemas";
import { voidSale } from "../../../../../../lib/sales";
import { can } from "../../../../../../lib/rbac";

type Ctx = { params: Promise<{ id: string }> };

export const POST = route<Ctx>(async (req, { params }) => {
  const session = await requireSession();
  if (!can.refundOrVoid(session.role)) throw new ApiError(403, "Manager approval required");
  const { id } = await params;
  const { reason } = voidSchema.parse(await readJson(req));
  return ok(await voidSale(session, id, reason));
});
