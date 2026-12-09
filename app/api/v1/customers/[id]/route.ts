import { prisma } from "../../../../../lib/db";
import { ApiError, ok, readJson, requireSession, route } from "../../../../../lib/http";
import { customerUpdateSchema } from "../../../../../lib/schemas";
import { can } from "../../../../../lib/rbac";
import { assertCustomerDiscount } from "../../../../../lib/pricing";

type Ctx = { params: Promise<{ id: string }> };

// Customer account with recent sales and payments on account, for the statement view.
export const GET = route<Ctx>(async (_req, { params }) => {
  const session = await requireSession();
  const { id } = await params;
  const customer = await prisma.customer.findFirst({
    where: { id, businessId: session.businessId },
    include: {
      sales: { orderBy: { createdAt: "desc" }, take: 20, select: { id: true, receiptNumber: true, createdAt: true, grandTotal: true, status: true } },
      payments: { orderBy: { createdAt: "desc" }, take: 20 },
    },
  });
  if (!customer) throw new ApiError(404, "Customer not found");
  return ok(customer);
});

export const PATCH = route<Ctx>(async (req, { params }) => {
  const session = await requireSession();
  if (!can.manageCustomers(session.role)) throw new ApiError(403, "Forbidden");
  const { id } = await params;
  const body = customerUpdateSchema.parse(await readJson(req));
  const existing = await prisma.customer.findFirst({ where: { id, businessId: session.businessId } });
  if (!existing) throw new ApiError(404, "Customer not found");
  const discountKind = body.discountKind !== undefined ? body.discountKind : existing.discountKind;
  const discountValue = body.discountValue !== undefined ? body.discountValue : existing.discountValue;
  assertCustomerDiscount(discountKind, discountValue);
  if (body.creditLimit !== undefined && body.creditLimit < existing.creditBalance) {
    throw new ApiError(422, "Credit limit cannot be lower than the balance currently owed");
  }
  // A customer who still owes money stays active until the balance is paid, so the debt stays visible.
  if (body.isArchived === true && existing.creditBalance > 0) {
    throw new ApiError(422, "This customer still owes a balance. Record their payment before archiving.", {
      owed: existing.creditBalance,
    });
  }
  return ok(
    await prisma.customer.update({
      where: { id },
      data: {
        name: body.name,
        phone: body.phone,
        email: body.email,
        taxId: body.taxId,
        creditLimit: body.creditLimit,
        discountKind,
        discountValue: discountKind ? discountValue : 0,
        isArchived: body.isArchived,
      },
    }),
  );
});
