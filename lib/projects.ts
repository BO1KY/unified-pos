import { z } from "zod";
import type { TaskStage } from "@prisma/client";

// Project and task rules. Stages run left to right on the board. A task's completion time is set
// when it moves into Done and cleared when it leaves Done. Pure rules here, so the screen can use them too.

export const TASK_STAGES = ["TODO", "DOING", "REVIEW", "DONE"] as const;
export const TASK_PRIORITIES = ["LOW", "NORMAL", "HIGH", "URGENT"] as const;

export const STAGE_LABEL: Record<TaskStage, string> = { TODO: "To do", DOING: "In progress", REVIEW: "Review", DONE: "Done" };

const text = (max: number) => z.string().trim().max(max);

export const projectCreateSchema = z.object({
  name: text(120).min(2),
  description: text(1000).nullable().optional(),
});

export const projectUpdateSchema = z.object({
  name: text(120).min(2).optional(),
  description: text(1000).nullable().optional(),
  isArchived: z.boolean().optional(),
});

const dueDate = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use a date like 2026-12-31").nullable();

export const taskCreateSchema = z.object({
  projectId: z.string().min(1),
  title: text(200).min(2),
  description: text(2000).nullable().optional(),
  stage: z.enum(TASK_STAGES).default("TODO"),
  priority: z.enum(TASK_PRIORITIES).default("NORMAL"),
  assigneeId: z.string().min(1).nullable().optional(),
  dueDate: dueDate.optional(),
});

export const taskUpdateSchema = z.object({
  title: text(200).min(2).optional(),
  description: text(2000).nullable().optional(),
  stage: z.enum(TASK_STAGES).optional(),
  priority: z.enum(TASK_PRIORITIES).optional(),
  assigneeId: z.string().min(1).nullable().optional(),
  dueDate: dueDate.optional(),
});

// Completion time for a stage change: set on entering Done, cleared on leaving it, unchanged otherwise.
export function completedAtFor(from: TaskStage, to: TaskStage, currentCompletedAt: Date | null, now: Date = new Date()): Date | null {
  if (to === "DONE") return from === "DONE" && currentCompletedAt ? currentCompletedAt : now;
  return null;
}

// A task is overdue when it has a due date that has passed and it is not done. Compares yyyy-mm-dd days.
export function isOverdue(stage: TaskStage, dueDate: string | null, today: string): boolean {
  return stage !== "DONE" && dueDate !== null && dueDate < today;
}
