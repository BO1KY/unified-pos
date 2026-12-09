import { prisma } from "../../../../../../lib/db";
import { ApiError, ok, readJson, requireSession, route } from "../../../../../../lib/http";
import { mailTestSchema } from "../../../../../../lib/schemas";
import { mailConfigured, MailError, sendMail } from "../../../../../../lib/mail";
import { can } from "../../../../../../lib/rbac";

// Sends a test message so the admin can confirm the SMTP settings work before relying on them.
export const POST = route(async (req) => {
  const session = await requireSession();
  if (!can.manageBusiness(session.role)) throw new ApiError(403, "Forbidden");
  const body = mailTestSchema.parse(await readJson(req));
  const business = await prisma.business.findFirstOrThrow({
    orderBy: { createdAt: "asc" },
    select: { name: true, email: true },
  });
  const to = body.to ?? business.email;
  if (!to) throw new ApiError(422, "Enter an address to send the test to, or set the business email first.");
  if (!mailConfigured()) throw new ApiError(422, "Email is not set up yet. Add the SMTP settings to .env and restart the app.");
  try {
    await sendMail({
      to,
      subject: `Test email from ${business.name}`,
      text: `This is a test message from ${business.name}. If you received it, email is set up correctly.`,
    });
  } catch (err) {
    if (err instanceof MailError) throw new ApiError(502, err.message);
    throw err;
  }
  return ok({ sent: true, to });
});
