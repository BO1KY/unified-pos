import { prisma } from "../../../../lib/db";
import { ApiError, ok, readJson, requireSession, route } from "../../../../lib/http";
import { partySchema } from "../../../../lib/schemas";
import { can } from "../../../../lib/rbac";

export const GET = route(async () => {
  const session = await requireSession();
  return ok(await prisma.supplier.findMany({ where: { businessId: session.businessId }, orderBy: { name: "asc" } }));
});

export const POST = route(async (req) => {
  const session = await requireSession();
  if (!can.manageProducts(session.role)) throw new ApiError(403, "Forbidden");
  const body = partySchema.parse(await readJson(req));
  return ok(
    await prisma.supplier.create({
      data: {
        businessId: session.businessId,
        name: body.name,
        contact: body.contact ?? null,
        email: body.email ?? null,
        taxId: body.taxId ?? null,
      },
    }),
    201,
  );
});
