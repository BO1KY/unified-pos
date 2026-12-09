import { prisma } from "../../../../../lib/db";
import { ApiError, ok, readJson, requireSession, route } from "../../../../../lib/http";
import { assertLinkable, employeeCreateSchema } from "../../../../../lib/hr";
import { noonUtc } from "../../../../../lib/accounting";
import { can } from "../../../../../lib/rbac";

// Employee records, by name. Managers and admins only.
export const GET = route(async () => {
  const session = await requireSession();
  if (!can.manageStaffRecords(session.role)) throw new ApiError(403, "Forbidden");
  return ok(
    await prisma.employee.findMany({
      where: { businessId: session.businessId },
      orderBy: { name: "asc" },
      include: { user: { select: { id: true, name: true } } },
    }),
  );
});

export const POST = route(async (req) => {
  const session = await requireSession();
  if (!can.manageStaffRecords(session.role)) throw new ApiError(403, "Forbidden");
  const body = employeeCreateSchema.parse(await readJson(req));
  await assertLinkable(session.businessId, body.userId ?? null, null);
  const employee = await prisma.employee.create({
    data: {
      businessId: session.businessId,
      name: body.name,
      email: body.email || null,
      phone: body.phone || null,
      jobTitle: body.jobTitle || null,
      department: body.department || null,
      startDate: body.startDate ? noonUtc(body.startDate) : null,
      userId: body.userId ?? null,
      isActive: body.isActive ?? true,
    },
  });
  return ok(employee, 201);
});
