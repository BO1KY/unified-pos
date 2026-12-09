import type { Prisma } from "@prisma/client";
import { prisma } from "../../../../../lib/db";
import { ApiError, ok, readJson, requireSession, route } from "../../../../../lib/http";
import { can } from "../../../../../lib/rbac";
import { activityCreateSchema, assertBusinessUser } from "../../../../../lib/crm";

// Follow-up activities across all leads. ?scope=open (default) lists everything not done yet;
// ?scope=overdue lists open activities whose due time has passed.
export const GET = route(async (req) => {
  const session = await requireSession();
  if (!can.manageCrm(session.role)) throw new ApiError(403, "Forbidden");
  const scope = new URL(req.url).searchParams.get("scope") ?? "open";
  const where: Prisma.ActivityWhereInput = {
    businessId: session.businessId,
    done: false,
    ...(scope === "overdue" ? { dueAt: { lt: new Date() } } : {}),
  };
  return ok(
    await prisma.activity.findMany({
      where,
      orderBy: { dueAt: "asc" },
      take: 300,
      include: {
        lead: { select: { id: true, name: true, company: true, title: true } },
        assignee: { select: { id: true, name: true } },
      },
    }),
  );
});

export const POST = route(async (req) => {
  const session = await requireSession();
  if (!can.manageCrm(session.role)) throw new ApiError(403, "Forbidden");
  const body = activityCreateSchema.parse(await readJson(req));
  const lead = await prisma.lead.findFirst({ where: { id: body.leadId, businessId: session.businessId }, select: { id: true } });
  if (!lead) throw new ApiError(404, "Lead not found");
  const assigneeId = body.assigneeId === undefined ? session.sub : body.assigneeId;
  await assertBusinessUser(session.businessId, assigneeId);
  return ok(
    await prisma.activity.create({
      data: {
        businessId: session.businessId,
        leadId: lead.id,
        type: body.type,
        summary: body.summary,
        dueAt: new Date(body.dueAt),
        assigneeId,
      },
    }),
    201,
  );
});
