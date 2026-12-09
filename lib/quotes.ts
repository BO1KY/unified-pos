import type { Prisma } from "@prisma/client";

// Quote reads share one shape, so the list, the detail and the cancel response match.
// Kept out of the route files: Next.js only allows HTTP handlers to be exported from route.ts.
export const quoteInclude = {
  lines: { orderBy: { id: "asc" } },
  createdBy: { select: { name: true } },
  customer: { select: { name: true, phone: true } },
} satisfies Prisma.QuoteInclude;
