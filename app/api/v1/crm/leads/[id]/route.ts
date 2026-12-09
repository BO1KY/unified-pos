import type { Prisma } from "@prisma/client";
import { prisma } from "../../../../../../lib/db";
import { ApiError, ok, readJson, requireSession, route } from "../../../../../../lib/http";
import { can } from "../../../../../../lib/rbac";
import { assertBusinessUser, leadUpdateSchema, stageChangeData } from "../../../../../../lib/crm";

type Ctx = { params: Promise<{ id: string }> };

// One lead with its owner, linked customer and every activity, earliest due first.
export const GET = route<Ctx>(async (_req, { params }) => {
  const session = await requireSession();
  if (!can.manageCrm(session.role)) throw new ApiError(403, "Forbidden");
  const { id } = await params;
  const lead = await prisma.lead.findFirst({
    where: { id, businessId: session.businessId },
    include: {
      owner: { select: { id: true, name: true } },
      customer: { select: { id: true, name: true } },
      activities: { orderBy: { dueAt: "asc" }, include: { assignee: { select: { id: true, name: true } } } },
    },
  });
  if (!lead) throw new ApiError(404, "Lead not found");
  return ok(lead);
});

// Partial update. A stage change resets the probability (unless one is sent) and closes or reopens the lead.
export const PATCH = route<Ctx>(async (req, { params }) => {
  const session = await requireSession();
  if (!can.manageCrm(session.role)) throw new ApiError(403, "Forbidden");
  const { id } = await params;
  const body = leadUpdateSchema.parse(await readJson(req));
  const current = await prisma.lead.findFirst({ where: { id, businessId: session.businessId } });
  if (!current) throw new ApiError(404, "Lead not found");
  if (body.ownerId !== undefined) await assertBusinessUser(session.businessId, body.ownerId);

  const data: Prisma.LeadUncheckedUpdateInput = {
    ...stageChangeData(current, { stage: body.stage, probability: body.probability }),
  };
  if (body.name !== undefined) data.name = body.name;
  if (body.company !== undefined) data.company = body.company || null;
  if (body.email !== undefined) data.email = body.email || null;
  if (body.phone !== undefined) data.phone = body.phone || null;
  if (body.title !== undefined) data.title = body.title;
  if (body.source !== undefined) data.source = body.source || null;
  if (body.expectedRevenue !== undefined) data.expectedRevenue = body.expectedRevenue;
  if (body.ownerId !== undefined) data.ownerId = body.ownerId;
  if (body.expectedCloseAt !== undefined) data.expectedCloseAt = body.expectedCloseAt ? new Date(body.expectedCloseAt) : null;
  if (body.notes !== undefined) data.notes = body.notes || null;

  return ok(await prisma.lead.update({ where: { id: current.id }, data }));
});
