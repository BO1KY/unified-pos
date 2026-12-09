// Pure CRM constants, safe to import from client components. The server-side rules and
// validation live in ./crm, which imports the database client and must not reach the browser.
import type { LeadStage } from "@prisma/client";

export const LEAD_STAGES = ["NEW", "QUALIFIED", "PROPOSITION", "WON", "LOST"] as const;
export const ACTIVITY_TYPES = ["CALL", "MEETING", "EMAIL", "TODO"] as const;

// Probability a lead gets when it enters a stage, unless a probability is sent with the change.
export const STAGE_PROBABILITY: Record<LeadStage, number> = {
  NEW: 10,
  QUALIFIED: 25,
  PROPOSITION: 60,
  WON: 100,
  LOST: 0,
};

export const isClosedStage = (stage: LeadStage) => stage === "WON" || stage === "LOST";
