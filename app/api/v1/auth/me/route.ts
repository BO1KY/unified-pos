import { prisma } from "../../../../../lib/db";
import { ok, requireSession, route } from "../../../../../lib/http";

export const GET = route(async () => {
  const session = await requireSession();
  const user = await prisma.user.findUniqueOrThrow({
    where: { id: session.sub },
    include: { branch: { select: { id: true, name: true, code: true } } },
  });
  return ok({ id: user.id, name: user.name, role: user.role, branch: user.branch });
});
