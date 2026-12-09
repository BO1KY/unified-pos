import { prisma } from "../../../../../lib/db";
import { ApiError, ok, readJson, requireSession, route } from "../../../../../lib/http";
import { assertBusinessUser } from "../../../../../lib/crm";
import { completedAtFor, taskUpdateSchema } from "../../../../../lib/projects";
import { noonUtc } from "../../../../../lib/accounting";
import { can } from "../../../../../lib/rbac";

type Ctx = { params: Promise<{ id: string }> };

// Change a task: move its stage, reassign, change priority or due date. Moving into Done records when.
export const PATCH = route<Ctx>(async (req, { params }) => {
  const session = await requireSession();
  if (!can.manageProjects(session.role)) throw new ApiError(403, "Forbidden");
  const { id } = await params;
  const body = taskUpdateSchema.parse(await readJson(req));
  const task = await prisma.task.findFirst({ where: { id, businessId: session.businessId } });
  if (!task) throw new ApiError(404, "Task not found");
  if (body.assigneeId !== undefined) await assertBusinessUser(session.businessId, body.assigneeId);
  const data = {
    ...(body.title !== undefined ? { title: body.title } : {}),
    ...(body.description !== undefined ? { description: body.description || null } : {}),
    ...(body.priority !== undefined ? { priority: body.priority } : {}),
    ...(body.assigneeId !== undefined ? { assigneeId: body.assigneeId } : {}),
    ...(body.dueDate !== undefined ? { dueDate: body.dueDate ? noonUtc(body.dueDate) : null } : {}),
    ...(body.stage !== undefined
      ? { stage: body.stage, completedAt: completedAtFor(task.stage, body.stage, task.completedAt) }
      : {}),
  };
  return ok(await prisma.task.update({ where: { id: task.id }, data }));
});

export const DELETE = route<Ctx>(async (_req, { params }) => {
  const session = await requireSession();
  if (!can.manageProjects(session.role)) throw new ApiError(403, "Forbidden");
  const { id } = await params;
  const task = await prisma.task.findFirst({ where: { id, businessId: session.businessId }, select: { id: true } });
  if (!task) throw new ApiError(404, "Task not found");
  await prisma.task.delete({ where: { id: task.id } });
  return ok({ deleted: true });
});
