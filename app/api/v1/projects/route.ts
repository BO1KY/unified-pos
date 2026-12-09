import { prisma } from "../../../../lib/db";
import { ApiError, ok, readJson, requireSession, route } from "../../../../lib/http";
import { projectCreateSchema } from "../../../../lib/projects";
import { can } from "../../../../lib/rbac";

// Projects with open and done task counts. Archived projects are hidden unless ?includeArchived=1.
export const GET = route(async (req) => {
  const session = await requireSession();
  if (!can.manageProjects(session.role)) throw new ApiError(403, "Forbidden");
  const includeArchived = new URL(req.url).searchParams.get("includeArchived") === "1";
  const projects = await prisma.project.findMany({
    where: { businessId: session.businessId, ...(includeArchived ? {} : { isArchived: false }) },
    orderBy: { createdAt: "asc" },
    include: { tasks: { select: { stage: true } } },
  });
  return ok(
    projects.map(({ tasks, ...p }) => ({
      ...p,
      openTasks: tasks.filter((t) => t.stage !== "DONE").length,
      doneTasks: tasks.filter((t) => t.stage === "DONE").length,
    })),
  );
});

export const POST = route(async (req) => {
  const session = await requireSession();
  if (!can.manageProjects(session.role)) throw new ApiError(403, "Forbidden");
  const body = projectCreateSchema.parse(await readJson(req));
  return ok(
    await prisma.project.create({
      data: { businessId: session.businessId, name: body.name, description: body.description || null },
    }),
    201,
  );
});
