import { prisma } from "../../../../../../lib/db";
import { ApiError, ok, readJson, requireSession, route } from "../../../../../../lib/http";
import { cashMovementSchema } from "../../../../../../lib/schemas";
import { lockOpenShift } from "../../../../../../lib/shifts";

// Records cash paid out of the drawer or put into it during the open shift.
export const POST = route(async (req) => {
  const session = await requireSession();
  const input = cashMovementSchema.parse(await readJson(req));

  const movement = await prisma.$transaction(async (tx) => {
    const shift = await lockOpenShift(tx, session.branchId);
    if (!shift) throw new ApiError(409, "Open a shift before recording cash in or out");
    return tx.cashMovement.create({
      data: {
        shiftId: shift.id,
        branchId: session.branchId,
        userId: session.sub,
        kind: input.kind,
        amount: input.amount,
        reason: input.reason,
      },
    });
  });
  return ok(movement, 201);
});
