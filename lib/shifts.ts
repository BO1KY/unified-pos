import { PaymentLineMethod, Prisma, type PosShift } from "@prisma/client";

type Tx = Prisma.TransactionClient;

// Locks this branch's open shift row until the transaction ends. Cash movements and the close both
// take this lock, so a movement cannot land between the expected-cash count and the close.
export async function lockOpenShift(tx: Tx, branchId: string): Promise<PosShift | null> {
  const rows = await tx.$queryRaw<{ id: string }[]>`
    SELECT "id" FROM "pos_shifts"
    WHERE "branch_id" = ${branchId} AND "status" = 'OPEN'
    FOR UPDATE`;
  if (!rows[0]) return null;
  return tx.posShift.findUnique({ where: { id: rows[0].id } });
}

const sum = (xs: number[]) => xs.reduce((a, b) => a + b, 0);

// Everything the X and Z reports show for one shift. Expected cash is the drawer count the
// cashier is asked to match: float, plus cash sales, plus cash received on account, minus cash
// refunds, plus paid in, minus paid out. Voided sales are left out. Once a shift is closed nothing
// can be added to it (sales, refunds, voids and cash movements all need an open shift), so the
// same calculation gives the same answer for a closed shift at any later time.
export async function shiftReport(tx: Tx, shift: PosShift) {
  const [payments, sales, refunds, customerPayments, movements] = await Promise.all([
    tx.salePayment.findMany({
      where: { sale: { shiftId: shift.id, status: { not: "VOIDED" } } },
      select: { method: true, amountApplied: true },
    }),
    tx.sale.findMany({ where: { shiftId: shift.id }, select: { status: true, grandTotal: true, taxTotal: true } }),
    tx.refund.findMany({ where: { shiftId: shift.id }, select: { method: true, amount: true } }),
    tx.customerPayment.findMany({ where: { shiftId: shift.id }, select: { method: true, amount: true } }),
    tx.cashMovement.findMany({ where: { shiftId: shift.id }, orderBy: { createdAt: "asc" } }),
  ]);

  const completed = sales.filter((s) => s.status !== "VOIDED");
  const paymentsByMethod = Object.fromEntries(
    Object.values(PaymentLineMethod).map((m) => [m, sum(payments.filter((p) => p.method === m).map((p) => p.amountApplied))]),
  ) as Record<PaymentLineMethod, number>;

  const cashSales = paymentsByMethod.CASH;
  const cashRefunds = sum(refunds.filter((r) => r.method === "CASH").map((r) => r.amount));
  const cashOnAccount = sum(customerPayments.filter((p) => p.method === "CASH").map((p) => p.amount));
  const paidIn = sum(movements.filter((m) => m.kind === "PAID_IN").map((m) => m.amount));
  const paidOut = sum(movements.filter((m) => m.kind === "PAID_OUT").map((m) => m.amount));
  const expectedCash = shift.openingFloat + cashSales - cashRefunds + cashOnAccount + paidIn - paidOut;

  return {
    shiftId: shift.id,
    status: shift.status,
    openedAt: shift.openedAt,
    closedAt: shift.closedAt,
    openingFloat: shift.openingFloat,
    sales: {
      count: completed.length,
      voided: sales.length - completed.length,
      grossTotal: sum(completed.map((s) => s.grandTotal)),
      taxTotal: sum(completed.map((s) => s.taxTotal)),
    },
    paymentsByMethod,
    refunds: { count: refunds.length, total: sum(refunds.map((r) => r.amount)), cashTotal: cashRefunds },
    customerPayments: { total: sum(customerPayments.map((p) => p.amount)), cashTotal: cashOnAccount },
    cashMovements: {
      paidIn,
      paidOut,
      items: movements.map((m) => ({
        id: m.id,
        kind: m.kind,
        amount: m.amount,
        reason: m.reason,
        userId: m.userId,
        createdAt: m.createdAt,
      })),
    },
    expectedCash,
    actualCash: shift.actualCash,
    variance: shift.variance,
  };
}
