import { prisma } from "../../../../../lib/db";
import { ApiError, ok, requireSession, route } from "../../../../../lib/http";

type Ctx = { params: Promise<{ id: string }> };

export const GET = route<Ctx>(async (_req, { params }) => {
  const session = await requireSession();
  const { id } = await params;
  const sale = await prisma.sale.findFirst({
    where: { id, branchId: session.branchId },
    include: {
      items: true,
      payments: true,
      refunds: true,
      cashier: { select: { name: true } },
      customer: { select: { name: true } },
      branch: { select: { name: true, code: true, address: true, phone: true } },
    },
  });
  if (!sale) throw new ApiError(404, "Sale not found");
  if (session.role === "CASHIER" && sale.cashierId !== session.sub) throw new ApiError(403, "Forbidden");
  return ok(sale);
});
