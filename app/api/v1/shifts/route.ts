import { prisma } from "../../../../lib/db";
import { ApiError, ok, readJson, requireSession, route } from "../../../../lib/http";
import { shiftOpenSchema } from "../../../../lib/schemas";
import { currentOpenShift } from "../../../../lib/sales";

export const GET = route(async () => {
  const session = await requireSession(["ADMIN", "MANAGER"]);
  return ok(await prisma.posShift.findMany({ where: { branchId: session.branchId }, orderBy: { openedAt: "desc" }, take: 100 }));
});

// Opens a register shift. Sales cannot be processed without one.
export const POST = route(async (req) => {
  const session = await requireSession();
  const { openingFloat } = shiftOpenSchema.parse(await readJson(req));
  if (await currentOpenShift(session.branchId)) throw new ApiError(409, "A shift is already open on this register");
  const shift = await prisma.posShift.create({
    data: { branchId: session.branchId, openedById: session.sub, openingFloat },
  });
  return ok(shift, 201);
});
