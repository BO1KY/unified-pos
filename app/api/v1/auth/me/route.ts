import { prisma } from "../../../../../lib/db";
import { ApiError, ok, requireSession, route } from "../../../../../lib/http";

export const GET = route(async () => {
  const session = await requireSession();
  const user = await prisma.user.findUnique({
    where: { id: session.sub },
    include: { branch: { select: { id: true, name: true, code: true } } },
  });
  // A session whose user was deleted is no longer signed in: answer 401 so the client
  // treats it like any other expired session, not as a missing record (404).
  if (!user) throw new ApiError(401, "Not authenticated");
  return ok({ id: user.id, name: user.name, role: user.role, branch: user.branch });
});
