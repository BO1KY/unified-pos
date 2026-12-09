import type { Prisma } from "@prisma/client";
import { prisma } from "../../../../../../lib/db";
import { ApiError, ok, requireSession, route } from "../../../../../../lib/http";
import { nextBranchNumber } from "../../../../../../lib/stock";

type Ctx = { params: Promise<{ id: string }> };

const invoiceInclude = {
  items: { orderBy: { id: "asc" } },
  payments: true,
  cashier: { select: { name: true } },
  customer: { select: { name: true, phone: true, email: true, taxId: true } },
  branch: { select: { name: true, code: true, address: true, phone: true } },
} satisfies Prisma.SaleInclude;

// Prints a completed sale as an invoice. The first print gives it an invoice number (INV-MAIN-000001);
// later prints return the same number. Only completed sales are invoiced, and a completed sale is always paid in full.
export const POST = route<Ctx>(async (_req, { params }) => {
  const session = await requireSession();
  const { id } = await params;
  const invoice = await prisma.$transaction(async (tx) => {
    const sale = await tx.sale.findFirst({
      where: { id, branchId: session.branchId },
      select: { id: true, status: true, cashierId: true, invoiceNumber: true },
    });
    if (!sale) throw new ApiError(404, "Sale not found");
    if (session.role === "CASHIER" && sale.cashierId !== session.sub) throw new ApiError(403, "Forbidden");
    if (sale.status !== "COMPLETED") throw new ApiError(409, "Only completed sales can be invoiced");

    if (!sale.invoiceNumber) {
      const number = await nextBranchNumber(tx, session.branchId, "INV");
      // The condition means two requests cannot both number the same sale.
      await tx.sale.updateMany({
        where: { id: sale.id, invoiceNumber: null },
        data: { invoiceNumber: number, invoicedAt: new Date() },
      });
    }
    return tx.sale.findUniqueOrThrow({ where: { id: sale.id }, include: invoiceInclude });
  });
  return ok(invoice);
});
