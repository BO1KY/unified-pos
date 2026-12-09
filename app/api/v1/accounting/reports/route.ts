import { ApiError, ok, requireSession, route } from "../../../../../lib/http";
import { balanceSheet, ledger, profitAndLoss, trialBalance } from "../../../../../lib/accounting";
import { can } from "../../../../../lib/rbac";

const ymd = (v: string | null) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : null);

// One endpoint for the four reports, chosen with ?report=. Ranges use from and to; the balance
// sheet uses asOf.
//   trial-balance   ?from&to
//   profit-loss     ?from&to
//   balance-sheet   ?asOf
//   ledger          ?accountId&from&to
export const GET = route(async (req) => {
  const session = await requireSession();
  if (!can.manageAccounts(session.role)) throw new ApiError(403, "Forbidden");
  const p = new URL(req.url).searchParams;
  const report = p.get("report");
  const from = ymd(p.get("from"));
  const to = ymd(p.get("to"));
  const asOf = ymd(p.get("asOf"));
  const needRange = () => {
    if (!from || !to) throw new ApiError(400, "Choose a from and to date");
    if (from > to) throw new ApiError(400, "The from date is after the to date");
    return { from, to };
  };
  switch (report) {
    case "trial-balance": {
      const r = needRange();
      return ok(await trialBalance(session.businessId, r.from, r.to));
    }
    case "profit-loss": {
      const r = needRange();
      return ok(await profitAndLoss(session.businessId, r.from, r.to));
    }
    case "balance-sheet": {
      if (!asOf) throw new ApiError(400, "Choose an as-of date");
      return ok(await balanceSheet(session.businessId, asOf));
    }
    case "ledger": {
      const r = needRange();
      const accountId = p.get("accountId");
      if (!accountId) throw new ApiError(400, "Choose an account");
      return ok(await ledger(session.businessId, accountId, r.from, r.to));
    }
    default:
      throw new ApiError(400, "Unknown report");
  }
});
