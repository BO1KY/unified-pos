import bcrypt from "bcryptjs";
import { prisma } from "../../../../lib/db";
import { ApiError, ok, readJson, requireSession, route } from "../../../../lib/http";
import { userCreateSchema } from "../../../../lib/schemas";
import { can } from "../../../../lib/rbac";

const safeUser = { id: true, name: true, email: true, role: true, isActive: true, branchId: true, pinCodeHash: true } as const;

export const GET = route(async () => {
  const session = await requireSession();
  if (!can.manageUsers(session.role)) throw new ApiError(403, "Forbidden");
  const rows = await prisma.user.findMany({
    where: { businessId: session.businessId },
    select: safeUser,
    orderBy: { name: "asc" },
  });
  // Never return hashes; only whether a PIN is set.
  return ok(rows.map(({ pinCodeHash, ...u }) => ({ ...u, hasPin: Boolean(pinCodeHash) })));
});

export const POST = route(async (req) => {
  const session = await requireSession();
  if (!can.manageUsers(session.role)) throw new ApiError(403, "Forbidden");
  const body = userCreateSchema.parse(await readJson(req));
  const user = await prisma.user.create({
    data: {
      businessId: session.businessId,
      branchId: body.branchId,
      name: body.name,
      email: body.email.toLowerCase(),
      role: body.role,
      passwordHash: await bcrypt.hash(body.password, 12),
      pinCodeHash: body.pin ? await bcrypt.hash(body.pin, 10) : null,
    },
    select: { id: true, name: true, email: true, role: true, isActive: true, branchId: true },
  });
  return ok(user, 201);
});
