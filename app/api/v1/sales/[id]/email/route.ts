import { prisma } from "../../../../../../lib/db";
import { ApiError, ok, readJson, requireSession, route } from "../../../../../../lib/http";
import { receiptEmailSchema } from "../../../../../../lib/schemas";
import { mailConfigured, MailError, sendMail } from "../../../../../../lib/mail";
import { buildReceiptEmail } from "../../../../../../lib/receipt-email";

type Ctx = { params: Promise<{ id: string }> };

// Emails a receipt to a customer. Reads the sale only; nothing about the sale changes.
export const POST = route<Ctx>(async (req, { params }) => {
  const session = await requireSession();
  const { id } = await params;
  const body = receiptEmailSchema.parse(await readJson(req));
  if (!mailConfigured()) throw new ApiError(422, "Email is not set up yet. Ask the admin to add the SMTP settings.");

  const sale = await prisma.sale.findFirst({
    where: { id, branchId: session.branchId },
    include: {
      branch: { select: { name: true } },
      items: { select: { productName: true, quantity: true, lineTotal: true } },
      payments: { select: { method: true, amountApplied: true } },
    },
  });
  if (!sale) throw new ApiError(404, "Sale not found");

  const business = await prisma.business.findFirstOrThrow({ orderBy: { createdAt: "asc" } });
  try {
    await sendMail({ to: body.to, ...buildReceiptEmail(business, sale) });
  } catch (err) {
    if (err instanceof MailError) throw new ApiError(502, err.message);
    throw err;
  }
  return ok({ sent: true, to: body.to });
});
