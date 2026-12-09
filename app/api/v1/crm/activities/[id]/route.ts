import { prisma } from "../../../../../../lib/db";
import { ApiError, ok, readJson, requireSession, route } from "../../../../../../lib/http";
import { can } from "../../../../../../lib/rbac";
import { activityUpdateSchema } from "../../../../../../lib/crm";

type Ctx = { params: Promise<{ id: string }> };

async function findOwned(businessId: string, id: string) {
  const activity = await prisma.activity.findFirst({ where: { id, businessId } });
  if (!activity) throw new ApiError(404, "Activity not found");
  return activity;
}

// Mark an activity done or open again, or change its details.
export const PATCH = route<Ctx>(async (req, { params }) => {
  const session = await requireSession();
  if (!can.manageCrm(session.role)) throw new ApiError(403, "Forbidden");
  const { id } = await params;
  const body = activityUpdateSchema.parse(await readJson(req));
  const current = await findOwned(session.businessId, id);
  return ok(
    await prisma.activity.update({
      where: { id: current.id },
      data: {
        ...(body.summary !== undefined ? { summary: body.summary } : {}),
        ...(body.type !== undefined ? { type: body.type } : {}),
        ...(body.dueAt !== undefined ? { dueAt: new Date(body.dueAt) } : {}),
        ...(body.done !== undefined ? { done: body.done, doneAt: body.done ? new Date() : null } : {}),
      },
    }),
  );
});

export const DELETE = route<Ctx>(async (_req, { params }) => {
  const session = await requireSession();
  if (!can.manageCrm(session.role)) throw new ApiError(403, "Forbidden");
  const { id } = await params;
  const current = await findOwned(session.businessId, id);
  await prisma.activity.delete({ where: { id: current.id } });
  return ok({ deleted: true });
});
