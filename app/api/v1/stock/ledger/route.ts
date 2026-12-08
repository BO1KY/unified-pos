import type { MovementType } from "@prisma/client";
import { prisma } from "../../../../../lib/db";
import { ApiError, ok, requireSession, route } from "../../../../../lib/http";
import { can } from "../../../../../lib/rbac";

export const GET = route(async (req) => {
  const session = await requireSession();
  if (!can.adjustStock(session.role)) throw new ApiError(403, "Forbidden");
  const p = new URL(req.url).searchParams;
  const from = p.get("from");
  const to = p.get("to");
  const rows = await prisma.stockLedger.findMany({
    where: {
      branchId: session.branchId,
      product: { businessId: session.businessId },
      ...(p.get("productId") ? { productId: p.get("productId")! } : {}),
      ...(p.get("userId") ? { userId: p.get("userId")! } : {}),
      ...(p.get("type") ? { movementType: p.get("type") as MovementType } : {}),
      ...(from || to
        ? { createdAt: { ...(from ? { gte: new Date(from) } : {}), ...(to ? { lte: new Date(to) } : {}) } }
        : {}),
    },
    include: { product: { select: { name: true, sku: true } }, user: { select: { name: true } } },
    orderBy: { createdAt: "desc" },
    take: 500,
  });
  return ok(rows);
});
