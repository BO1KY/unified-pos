import { prisma } from "../../../../lib/db";
import { ApiError, ok, readJson, requireSession, route } from "../../../../lib/http";
import { partySchema } from "../../../../lib/schemas";
import { can } from "../../../../lib/rbac";

// Active suppliers by default. ?includeArchived=1 adds archived ones.
export const GET = route(async (req) => {
  const session = await requireSession();
  const includeArchived = new URL(req.url).searchParams.get("includeArchived") === "1";
  return ok(
    await prisma.supplier.findMany({
      where: { businessId: session.businessId, ...(includeArchived ? {} : { isArchived: false }) },
      orderBy: { name: "asc" },
    }),
  );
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
