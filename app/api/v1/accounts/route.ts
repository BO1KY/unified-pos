import { prisma } from "../../../../lib/db";
import { ApiError, ok, readJson, requireSession, route } from "../../../../lib/http";
import { accountCreateSchema } from "../../../../lib/accounting";
import { can } from "../../../../lib/rbac";

// The chart of accounts, in code order. Archived accounts are hidden unless ?includeArchived=1.
export const GET = route(async (req) => {
  const session = await requireSession();
  if (!can.manageAccounts(session.role)) throw new ApiError(403, "Forbidden");
  const includeArchived = new URL(req.url).searchParams.get("includeArchived") === "1";
  return ok(
    await prisma.account.findMany({
      where: { businessId: session.businessId, ...(includeArchived ? {} : { isArchived: false }) },
      orderBy: { code: "asc" },
    }),
  );
});

export const POST = route(async (req) => {
  const session = await requireSession();
  if (!can.manageAccounts(session.role)) throw new ApiError(403, "Forbidden");
  const body = accountCreateSchema.parse(await readJson(req));
  const clash = await prisma.account.findFirst({ where: { businessId: session.businessId, code: body.code }, select: { id: true } });
  if (clash) throw new ApiError(409, `Account ${body.code} already exists`);
  return ok(await prisma.account.create({ data: { businessId: session.businessId, code: body.code, name: body.name, type: body.type } }), 201);
});
