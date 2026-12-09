import { prisma } from "../../../../../lib/db";
import { ApiError, ok, readJson, requireSession, route } from "../../../../../lib/http";
import { partyUpdateSchema } from "../../../../../lib/schemas";
import { can } from "../../../../../lib/rbac";

type Ctx = { params: Promise<{ id: string }> };

export const PATCH = route<Ctx>(async (req, { params }) => {
  const session = await requireSession();
  if (!can.manageProducts(session.role)) throw new ApiError(403, "Forbidden");
  const { id } = await params;
  const body = partyUpdateSchema.parse(await readJson(req));
  const existing = await prisma.supplier.findFirst({ where: { id, businessId: session.businessId } });
  if (!existing) throw new ApiError(404, "Supplier not found");
  return ok(
    await prisma.supplier.update({
      where: { id },
      data: { name: body.name, contact: body.contact, email: body.email, taxId: body.taxId, isArchived: body.isArchived },
    }),
  );
});
