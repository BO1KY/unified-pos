import { prisma } from "../../../../lib/db";
import { ApiError, ok, readJson, requireSession, route } from "../../../../lib/http";
import { partySchema } from "../../../../lib/schemas";
import { can } from "../../../../lib/rbac";

// Active customers by default. ?includeArchived=1 adds archived ones (for the back office).
export const GET = route(async (req) => {
  const session = await requireSession();
  const params = new URL(req.url).searchParams;
  const q = params.get("q")?.trim();
  const includeArchived = params.get("includeArchived") === "1";
  return ok(
    await prisma.customer.findMany({
      where: {
        businessId: session.businessId,
        ...(includeArchived ? {} : { isArchived: false }),
        ...(q ? { name: { contains: q, mode: "insensitive" } } : {}),
      },
      orderBy: { name: "asc" },
      take: 200,
    }),
  );
});

export const POST = route(async (req) => {
  const session = await requireSession();
  if (!can.manageCustomers(session.role)) throw new ApiError(403, "Forbidden");
  const body = partySchema.parse(await readJson(req));
  return ok(
    await prisma.customer.create({
      data: {
        businessId: session.businessId,
        name: body.name,
        phone: body.phone ?? null,
        email: body.email ?? null,
        taxId: body.taxId ?? null,
        creditLimit: body.creditLimit ?? 0,
      },
    }),
    201,
  );
});
