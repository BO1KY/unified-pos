import { prisma } from "../../../../../../lib/db";
import { ApiError, ok, readJson, requireSession, route } from "../../../../../../lib/http";
import { customerPaymentSchema } from "../../../../../../lib/schemas";
import { currentOpenShift } from "../../../../../../lib/sales";

type Ctx = { params: Promise<{ id: string }> };

// Records money received from a credit customer against what they owe. Cannot overpay.
// Requires an open shift so any cash received is counted in the drawer.
export const POST = route<Ctx>(async (req, { params }) => {
  const session = await requireSession();
  const { id } = await params;
  const body = customerPaymentSchema.parse(await readJson(req));
  const shift = await currentOpenShift(session.branchId);
  if (!shift) throw new ApiError(409, "Open a shift before taking payments on account");

  return prisma.$transaction(async (tx) => {
    const customer = await tx.customer.findFirst({ where: { id, businessId: session.businessId } });
    if (!customer) throw new ApiError(404, "Customer not found");
    if (body.amount > customer.creditBalance) {
      throw new ApiError(422, "Payment is more than the balance owed", { owed: customer.creditBalance });
    }
    const updated = await tx.customer.update({
      where: { id },
      data: { creditBalance: { decrement: body.amount } },
    });
    const payment = await tx.customerPayment.create({
      data: {
        customerId: id,
        userId: session.sub,
        shiftId: shift.id,
        amount: body.amount,
        method: body.method,
        notes: body.notes ?? null,
      },
    });
    return ok({ payment, creditBalance: updated.creditBalance }, 201);
  });
});
