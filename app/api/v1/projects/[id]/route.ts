import { prisma } from "../../../../../lib/db";
import { ApiError, ok, readJson, requireSession, route } from "../../../../../lib/http";
import { projectUpdateSchema } from "../../../../../lib/projects";
import { can } from "../../../../../lib/rbac";

type Ctx = { params: Promise<{ id: string }> };

// Rename, describe or archive a project. Archived projects keep their tasks.
export const PATCH = route<Ctx>(async (req, { params }) => {
  const session = await requireSession();
  if (!can.manageProjects(session.role)) throw new ApiError(403, "Forbidden");
  const { id } = await params;
  const body = projectUpdateSchema.parse(await readJson(req));
  const project = await prisma.project.findFirst({ where: { id, businessId: session.businessId } });
  if (!project) throw new ApiError(404, "Project not found");
  return ok(
    await prisma.project.update({
      where: { id: project.id },
      data: {
        ...(body.name !== undefined ? { name: body.name } : {}),
        ...(body.description !== undefined ? { description: body.description || null } : {}),
        ...(body.isArchived !== undefined ? { isArchived: body.isArchived } : {}),
      },
    }),
  );
});
