import bcrypt from "bcryptjs";
import { prisma } from "../../../../../lib/db";
import { ApiError, ok, readJson, requireSession, route } from "../../../../../lib/http";
import { userUpdateSchema } from "../../../../../lib/schemas";
import { can } from "../../../../../lib/rbac";

type Ctx = { params: Promise<{ id: string }> };

export const PATCH = route<Ctx>(async (req, { params }) => {
  const session = await requireSession();
  if (!can.manageUsers(session.role)) throw new ApiError(403, "Forbidden");
  const { id } = await params;
  const body = userUpdateSchema.parse(await readJson(req));
  if (id === session.sub && (body.isActive === false || (body.role && body.role !== "ADMIN"))) {
    throw new ApiError(409, "You cannot deactivate or demote your own account");
  }
  const { password, pin, ...rest } = body;
  const user = await prisma.user.update({
    where: { id, businessId: session.businessId },
    data: {
      ...rest,
      ...(password ? { passwordHash: await bcrypt.hash(password, 12) } : {}),
      ...(pin ? { pinCodeHash: await bcrypt.hash(pin, 10) } : {}),
    },
    select: { id: true, name: true, email: true, role: true, isActive: true, branchId: true },
  });
  return ok(user);
});
