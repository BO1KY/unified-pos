import { prisma } from "../../../../lib/db";
import { ApiError, ok, readJson, requireSession, route } from "../../../../lib/http";
import { branchCreateSchema } from "../../../../lib/schemas";
import { can } from "../../../../lib/rbac";

const branchFields = { id: true, code: true, name: true, address: true, phone: true, createdAt: true } as const;

// Every branch in the business. Staff are assigned to a branch and sell from that branch.
export const GET = route(async () => {
  const session = await requireSession();
  return ok(
    await prisma.branch.findMany({
      where: { businessId: session.businessId },
      orderBy: { createdAt: "asc" },
      select: branchFields,
    }),
  );
});

export const POST = route(async (req) => {
  const session = await requireSession();
  if (!can.manageBusiness(session.role)) throw new ApiError(403, "Forbidden");
  const body = branchCreateSchema.parse(await readJson(req));
  const branch = await prisma.branch.create({
    data: {
      businessId: session.businessId,
      code: body.code,
      name: body.name,
      address: body.address ?? null,
      phone: body.phone ?? null,
    },
    select: branchFields,
  });
  return ok(branch, 201);
});
