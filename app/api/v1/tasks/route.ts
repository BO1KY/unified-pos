import { prisma } from "../../../../lib/db";
import { ApiError, ok, readJson, requireSession, route } from "../../../../lib/http";
import { assertBusinessUser } from "../../../../lib/crm";
import { taskCreateSchema } from "../../../../lib/projects";
import { noonUtc } from "../../../../lib/accounting";
import { can } from "../../../../lib/rbac";

// Tasks of one project, in board order (oldest first within each stage). ?assigneeId= narrows them.
export const GET = route(async (req) => {
  const session = await requireSession();
  if (!can.manageProjects(session.role)) throw new ApiError(403, "Forbidden");
  const p = new URL(req.url).searchParams;
  const projectId = p.get("projectId");
  if (!projectId) throw new ApiError(400, "Choose a project");
  const assigneeId = p.get("assigneeId");
  return ok(
    await prisma.task.findMany({
      where: {
        businessId: session.businessId,
        projectId,
        ...(assigneeId ? { assigneeId } : {}),
      },
      orderBy: [{ createdAt: "asc" }],
      include: { assignee: { select: { id: true, name: true } } },
    }),
  );
});

export const POST = route(async (req) => {
  const session = await requireSession();
  if (!can.manageProjects(session.role)) throw new ApiError(403, "Forbidden");
  const body = taskCreateSchema.parse(await readJson(req));
  const project = await prisma.project.findFirst({ where: { id: body.projectId, businessId: session.businessId }, select: { id: true, isArchived: true } });
  if (!project) throw new ApiError(404, "Project not found");
  if (project.isArchived) throw new ApiError(422, "Restore this project before adding tasks");
  await assertBusinessUser(session.businessId, body.assigneeId ?? null);
  return ok(
    await prisma.task.create({
      data: {
        businessId: session.businessId,
        projectId: project.id,
        title: body.title,
        description: body.description || null,
        stage: body.stage,
        priority: body.priority,
        assigneeId: body.assigneeId ?? null,
        dueDate: body.dueDate ? noonUtc(body.dueDate) : null,
        completedAt: body.stage === "DONE" ? new Date() : null,
      },
    }),
    201,
  );
});
