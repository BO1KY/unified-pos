import type { LeadStage, Prisma } from "@prisma/client";
import { prisma } from "../../../../../lib/db";
import { ApiError, ok, readJson, requireSession, route } from "../../../../../lib/http";
import { can } from "../../../../../lib/rbac";
import { assertBusinessUser, isClosedStage, LEAD_STAGES, leadCreateSchema, STAGE_PROBABILITY } from "../../../../../lib/crm";

// Leads for the pipeline. ?stage= filters by stage, ?q= searches name, company and title.
export const GET = route(async (req) => {
  const session = await requireSession();
  if (!can.manageCrm(session.role)) throw new ApiError(403, "Forbidden");
  const params = new URL(req.url).searchParams;
  const q = params.get("q")?.trim();
  const stage = params.get("stage");
  const where: Prisma.LeadWhereInput = {
    businessId: session.businessId,
    ...(stage && (LEAD_STAGES as readonly string[]).includes(stage) ? { stage: stage as LeadStage } : {}),
    ...(q
      ? {
          OR: [
            { name: { contains: q, mode: "insensitive" } },
            { company: { contains: q, mode: "insensitive" } },
            { title: { contains: q, mode: "insensitive" } },
          ],
        }
      : {}),
  };
  const leads = await prisma.lead.findMany({
    where,
    orderBy: { updatedAt: "desc" },
    take: 500,
    include: {
      owner: { select: { id: true, name: true } },
      customer: { select: { id: true, name: true } },
      activities: { where: { done: false }, select: { dueAt: true }, orderBy: { dueAt: "asc" } },
    },
  });
  return ok(
    leads.map(({ activities, ...lead }) => ({
      ...lead,
      openActivities: activities.length,
      nextDueAt: activities[0]?.dueAt ?? null,
    })),
  );
});

export const POST = route(async (req) => {
  const session = await requireSession();
  if (!can.manageCrm(session.role)) throw new ApiError(403, "Forbidden");
  const body = leadCreateSchema.parse(await readJson(req));
  // The person creating a lead owns it unless another owner, or none, is sent.
  const ownerId = body.ownerId === undefined ? session.sub : body.ownerId;
  await assertBusinessUser(session.businessId, ownerId);
  const stage = body.stage;
  const lead = await prisma.lead.create({
    data: {
      businessId: session.businessId,
      name: body.name,
      company: body.company || null,
      email: body.email || null,
      phone: body.phone || null,
      title: body.title,
      source: body.source || null,
      expectedRevenue: body.expectedRevenue,
      stage,
      probability: body.probability ?? STAGE_PROBABILITY[stage],
      ownerId,
      expectedCloseAt: body.expectedCloseAt ? new Date(body.expectedCloseAt) : null,
      notes: body.notes || null,
      closedAt: isClosedStage(stage) ? new Date() : null,
    },
  });
  return ok(lead, 201);
});
