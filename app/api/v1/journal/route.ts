import { prisma } from "../../../../lib/db";
import { ApiError, ok, readJson, requireSession, route } from "../../../../lib/http";
import { dayRange, journalEntrySchema, postEntry } from "../../../../lib/accounting";
import { can } from "../../../../lib/rbac";

const ymd = (v: string | null) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);

// Journal entries, newest first, with their lines. ?from= and ?to= limit the entry dates.
export const GET = route(async (req) => {
  const session = await requireSession();
  if (!can.manageAccounts(session.role)) throw new ApiError(403, "Forbidden");
  const params = new URL(req.url).searchParams;
  const from = ymd(params.get("from"));
  const to = ymd(params.get("to"));
  const entries = await prisma.journalEntry.findMany({
    where: {
      businessId: session.businessId,
      ...(from && to ? { entryDate: dayRange(from, to) } : {}),
    },
    orderBy: [{ entryDate: "desc" }, { number: "desc" }],
    take: 300,
    include: {
      lines: { include: { account: { select: { id: true, code: true, name: true } } }, orderBy: { id: "asc" } },
      createdBy: { select: { name: true } },
      reversedBy: { select: { id: true } },
    },
  });
  return ok(entries);
});

// Posts a balanced entry. Refused if debits and credits differ or an account is not usable.
export const POST = route(async (req) => {
  const session = await requireSession();
  if (!can.manageAccounts(session.role)) throw new ApiError(403, "Forbidden");
  const body = journalEntrySchema.parse(await readJson(req));
  return ok(await postEntry(session.businessId, session.sub, body), 201);
});
