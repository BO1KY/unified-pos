import { prisma } from "../../../../../lib/db";
import { ApiError, ok, requireSession, route } from "../../../../../lib/http";

type Ctx = { params: Promise<{ id: string }> };

// Throws the parked cart away without selling it.
export const DELETE = route<Ctx>(async (_req, { params }) => {
  const session = await requireSession();
  const { id } = await params;
  const done = await prisma.heldSale.deleteMany({ where: { id, branchId: session.branchId } });
  if (done.count !== 1) throw new ApiError(404, "Held cart not found");
  return ok({ discarded: true });
});
