import { prisma } from "../../../../../lib/db";
import { ApiError, ok, requireSession, route } from "../../../../../lib/http";
import { quoteInclude } from "../../../../../lib/quotes";

type Ctx = { params: Promise<{ id: string }> };

export const GET = route<Ctx>(async (_req, { params }) => {
  const session = await requireSession();
  const { id } = await params;
  const quote = await prisma.quote.findFirst({ where: { id, branchId: session.branchId }, include: quoteInclude });
  if (!quote) throw new ApiError(404, "Quote not found");
  return ok(quote);
});
