import { prisma } from "../../../../../../lib/db";
import { ApiError, ok, requireSession, route } from "../../../../../../lib/http";

type Ctx = { params: Promise<{ id: string }> };

// Takes a parked cart back to the till. It is removed as it is returned, so two tills cannot both pick it up.
export const POST = route<Ctx>(async (_req, { params }) => {
  const session = await requireSession();
  const { id } = await params;
  const cart = await prisma.$transaction(async (tx) => {
    const row = await tx.heldSale.findFirst({ where: { id, branchId: session.branchId } });
    if (!row) throw new ApiError(404, "Held cart not found");
    const done = await tx.heldSale.deleteMany({ where: { id, branchId: session.branchId } });
    if (done.count !== 1) throw new ApiError(409, "This cart was already picked up");
    return row;
  });
  return ok(cart);
});
