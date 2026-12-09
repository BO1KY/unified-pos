import { z } from "zod";
import type { LeadStage } from "@prisma/client";
import { prisma } from "./db";
import { ApiError } from "./http";
import { ACTIVITY_TYPES, isClosedStage, LEAD_STAGES, STAGE_PROBABILITY } from "./crm-rules";

// Server-side CRM rules: validation, stage changes and conversion. A lead moves through the stages;
// WON and LOST close it. Probability defaults to the stage's value unless one is sent with the change.
export { ACTIVITY_TYPES, isClosedStage, LEAD_STAGES, STAGE_PROBABILITY } from "./crm-rules";

const cents = z.number().int().nonnegative().max(1_000_000_000);
const text = (max: number) => z.string().trim().max(max);

export const leadCreateSchema = z.object({
  name: text(120).min(2),
  company: text(120).nullable().optional(),
  email: z.union([z.literal(""), z.string().trim().email().max(200)]).nullable().optional(),
  phone: text(40).nullable().optional(),
  title: text(160).min(2),
  source: text(60).nullable().optional(),
  expectedRevenue: cents.default(0),
  probability: z.number().int().min(0).max(100).optional(),
  stage: z.enum(LEAD_STAGES).default("NEW"),
  ownerId: z.string().min(1).nullable().optional(),
  expectedCloseAt: z.string().datetime().nullable().optional(),
  notes: text(2000).nullable().optional(),
});

export const leadUpdateSchema = leadCreateSchema.partial();

export const activityCreateSchema = z.object({
  leadId: z.string().min(1),
  type: z.enum(ACTIVITY_TYPES),
  summary: text(200).min(2),
  dueAt: z.string().datetime(),
  assigneeId: z.string().min(1).nullable().optional(),
});

export const activityUpdateSchema = z.object({
  done: z.boolean().optional(),
  summary: text(200).min(2).optional(),
  type: z.enum(ACTIVITY_TYPES).optional(),
  dueAt: z.string().datetime().optional(),
});

// An owner or assignee must be a member of the same business. Anything else is refused.
export async function assertBusinessUser(businessId: string, userId: string | null | undefined) {
  if (!userId) return;
  const user = await prisma.user.findFirst({ where: { id: userId, businessId, isActive: true }, select: { id: true } });
  if (!user) throw new ApiError(422, "Choose a staff member from this business");
}

// Stage change: probability resets to the stage default unless one was sent, and the lead is
// closed (closedAt set) for WON and LOST, reopened (closedAt cleared) otherwise.
export function stageChangeData(
  current: { stage: LeadStage; closedAt: Date | null },
  next: { stage?: LeadStage; probability?: number },
): { stage?: LeadStage; probability?: number; closedAt?: Date | null } {
  const data: { stage?: LeadStage; probability?: number; closedAt?: Date | null } = {};
  if (next.stage && next.stage !== current.stage) {
    data.stage = next.stage;
    data.probability = next.probability ?? STAGE_PROBABILITY[next.stage];
    const closing = isClosedStage(next.stage);
    data.closedAt = closing ? (current.closedAt && isClosedStage(current.stage) ? current.closedAt : new Date()) : null;
  } else if (next.probability !== undefined) {
    data.probability = next.probability;
  }
  return data;
}

// Convert a lead into a customer account. The customer keeps the company name when there is one.
// Converting twice is refused, so a lead cannot create duplicate customers.
export async function convertLead(businessId: string, leadId: string) {
  const lead = await prisma.lead.findFirst({ where: { id: leadId, businessId } });
  if (!lead) throw new ApiError(404, "Lead not found");
  if (lead.customerId) throw new ApiError(409, "This lead is already a customer");
  return prisma.$transaction(async (tx) => {
    const customer = await tx.customer.create({
      data: {
        businessId,
        name: lead.company ?? lead.name,
        phone: lead.phone,
        email: lead.email,
      },
    });
    const updated = await tx.lead.update({ where: { id: lead.id }, data: { customerId: customer.id } });
    return { lead: updated, customer };
  });
}
