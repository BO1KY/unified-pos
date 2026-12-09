import { prisma } from "../../../../lib/db";
import { ApiError, ok, publicPreflight, readJson, requireSession, route } from "../../../../lib/http";
import { inquirySchema } from "../../../../lib/schemas";
import { mailConfigured, sendMail } from "../../../../lib/mail";

// Public contact form (website, embed widget or a merged site). The message is saved first; the
// business is then emailed in the background, so a slow or failing mail server never loses a message.
export const POST = route(async (req) => {
  const body = inquirySchema.parse(await readJson(req));
  const business = await prisma.business.findFirst({ orderBy: { createdAt: "asc" } });
  if (!business) throw new ApiError(500, "Business not configured");
  await prisma.inquiry.create({ data: { ...body, businessId: business.id } });

  if (business.email && mailConfigured()) {
    sendMail({
      to: business.email,
      subject: `New enquiry from ${body.name}`,
      text: `${body.name} (${body.email}) sent a message from your website:\n\n${body.message}\n\nReply to this email to answer them directly.`,
      replyTo: body.email,
    }).catch(() => {
      // sendMail has already logged the reason; the visitor's message is saved either way.
    });
  }
  return ok({ received: true }, 201);
}, { cors: true });

export const OPTIONS = publicPreflight;

export const GET = route(async () => {
  const session = await requireSession(["ADMIN", "MANAGER"]);
  return ok(await prisma.inquiry.findMany({ where: { businessId: session.businessId }, orderBy: { createdAt: "desc" }, take: 200 }));
});
