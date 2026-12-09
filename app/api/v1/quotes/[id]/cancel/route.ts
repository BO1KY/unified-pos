import { prisma } from "../../../../../../lib/db";
import { ApiError, ok, requireSession, route } from "../../../../../../lib/http";
import { quoteInclude } from "../../../../../../lib/quotes";

type Ctx = { params: Promise<{ id: string }> };

// Cancels an open quote. A cancelled or converted quote cannot be used again.
export const POST = route<Ctx>(async (_req, { params }) => {
  const session = await requireSession();
  const { id } = await params;
  const done = await prisma.quote.updateMany({
    where: { id, branchId: session.branchId, status: "OPEN" },
    data: { status: "CANCELLED" },
  });
  if (done.count !== 1) {
    const exists = await prisma.quote.findFirst({ where: { id, branchId: session.branchId }, select: { id: true } });
    throw new ApiError(exists ? 409 : 404, exists ? "Only open quotes can be cancelled" : "Quote not found");
  }
  return ok(await prisma.quote.findUniqueOrThrow({ where: { id }, include: quoteInclude }));
});
