import { prisma } from "../../../../lib/db";
import { ApiError, ok, readJson, requireSession, route } from "../../../../lib/http";
import { inquirySchema } from "../../../../lib/schemas";

// Public contact form. Stored for the back office to read.
export const POST = route(async (req) => {
  const body = inquirySchema.parse(await readJson(req));
  const business = await prisma.business.findFirst({ orderBy: { createdAt: "asc" } });
  if (!business) throw new ApiError(500, "Business not configured");
  await prisma.inquiry.create({ data: { ...body, businessId: business.id } });
  return ok({ received: true }, 201);
});

export const GET = route(async () => {
  const session = await requireSession(["ADMIN", "MANAGER"]);
  return ok(await prisma.inquiry.findMany({ where: { businessId: session.businessId }, orderBy: { createdAt: "desc" }, take: 200 }));
});
