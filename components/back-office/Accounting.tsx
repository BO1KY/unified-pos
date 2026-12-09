"use client";

import { useEffect, useState } from "react";
import { api } from "../../lib/api-client";
import { btn, btnGhost, Card, input, money, Segmented, Stat, StatStrip, Table, toCentsInput } from "./shared";

type AccountType = "ASSET" | "LIABILITY" | "EQUITY" | "INCOME" | "EXPENSE";
type Account = { id: string; code: string; name: string; type: AccountType; isArchived: boolean };
type Entry = {
  id: string;
  number: number;
  entryDate: string;
  memo: string;
  createdBy: { name: string } | null;
  reversesId: string | null;
  reversedBy: { id: string } | null;
  lines: { id: string; debit: number; credit: number; memo: string | null; account: { id: string; code: string; name: string } }[];
};
type TrialBalance = { from: string; to: string; rows: { id: string; code: string; name: string; debit: number; credit: number }[]; totalDebit: number; totalCredit: number; balanced: boolean };
type ProfitLoss = {
  from: string; to: string;
  income: { id: string; code: string; name: string; amount: number }[];
  expenses: { id: string; code: string; name: string; amount: number }[];
  totalIncome: number; totalExpenses: number; netProfit: number;
};
type BalanceSheet = {
  asOf: string;
  assets: { id: string; code: string; name: string; amount: number }[];
  liabilities: { id: string; code: string; name: string; amount: number }[];
  equity: { id: string; code: string; name: string; amount: number }[];
  currentEarnings: number; totalAssets: number; totalLiabilities: number; totalEquity: number; balanced: boolean;
};
type Ledger = {
  account: { id: string; code: string; name: string; type: AccountType };
  from: string; to: string; opening: number; closing: number;
  rows: { entryId: string; number: number; date: string; memo: string; lineMemo: string | null; debit: number; credit: number; balance: number }[];
};

const TYPE_LABEL: Record<AccountType, string> = { ASSET: "Asset", LIABILITY: "Liability", EQUITY: "Equity", INCOME: "Income", EXPENSE: "Expense" };
const errorText = (e: unknown) => (e instanceof Error ? e.message : "Something went wrong");
const pad = (n: number) => String(n).padStart(2, "0");
const todayYmd = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`; };
const monthStartYmd = () => { const d = new Date(); return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-01`; };
const jeNumber = (n: number) => `JE-${String(n).padStart(6, "0")}`;
const dateText = (iso: string) => new Date(iso).toLocaleDateString(undefined, { dateStyle: "medium" });

export function Accounting() {
  const [view, setView] = useState<"journal" | "accounts" | "reports">("journal");
  const [accounts, setAccounts] = useState<Account[]>([]);
  const [version, setVersion] = useState(0);
  const [error, setError] = useState("");

  useEffect(() => {
    api<Account[]>("/api/v1/accounts?includeArchived=1").then(setAccounts).catch((e) => setError(errorText(e)));
  }, [version]);

  const active = accounts.filter((a) => !a.isArchived);

  return (
    <div className="space-y-6">
      <Segmented
        label="Accounting view"
        options={[
          { key: "journal", label: "Journal" },
          { key: "accounts", label: "Chart of accounts" },
          { key: "reports", label: "Reports" },
        ]}
        value={view}
        onChange={setView}
      />
      {error && <p role="alert" className="rounded-control bg-danger/10 p-3 text-sm text-danger">{error}</p>}
      {view === "journal" && <JournalTab accounts={active} hasAccounts={accounts.length > 0} onGoToChart={() => setView("accounts")} />}
      {view === "accounts" && <AccountsTab accounts={accounts} onChanged={() => setVersion((v) => v + 1)} />}
      {view === "reports" && <ReportsTab accounts={accounts} />}
    </div>
  );
}

// ---------- Journal ----------

type LineForm = { accountId: string; debit: string; credit: string; memo: string };
const blankLine = (): LineForm => ({ accountId: "", debit: "", credit: "", memo: "" });

function JournalTab({ accounts, hasAccounts, onGoToChart }: { accounts: Account[]; hasAccounts: boolean; onGoToChart: () => void }) {
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [composing, setComposing] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  async function load() {
    try {
      setEntries(await api<Entry[]>("/api/v1/journal"));
    } catch (e) {
      setError(errorText(e));
    }
  }

  useEffect(() => { load(); }, []);

  async function reverse(e: Entry) {
    if (!window.confirm(`Reverse ${jeNumber(e.number)}? A new entry dated today cancels it. The original stays in the journal.`)) return;
    setError("");
    setNotice("");
    try {
      await api(`/api/v1/journal/${e.id}/reverse`, { body: {} });
      setNotice(`${jeNumber(e.number)} has been reversed.`);
      load();
    } catch (err) {
      setError(errorText(err));
    }
  }

  if (!hasAccounts) {
    return (
      <Card title="Journal">
        <p className="mb-3 text-sm text-muted">Set up the chart of accounts before posting entries.</p>
        <button type="button" onClick={onGoToChart} className={btn}>Open chart of accounts</button>
      </Card>
    );
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <p className="text-sm text-muted">Every entry debits and credits the same total. Posted entries are corrected by reversal, never edited.</p>
        <button type="button" onClick={() => setComposing((c) => !c)} className={btn}>{composing ? "Close entry" : "New entry"}</button>
      </div>
      {error && <p role="alert" className="rounded-control bg-danger/10 p-3 text-sm text-danger">{error}</p>}
      {notice && <p role="status" className="rounded-control bg-success/10 p-3 text-sm text-success">{notice}</p>}
      {composing && <JournalForm accounts={accounts} onPosted={() => { setComposing(false); setNotice("Entry posted."); load(); }} />}

      <Card title="Entries">
        {entries === null ? (
          <p className="text-muted">Loading…</p>
        ) : entries.length === 0 ? (
          <p className="text-sm text-muted">No entries yet. Post the first one with New entry.</p>
        ) : (
          <Table
            head={["Entry", "Date", "Memo", "Amount", "Posted by", ""]}
            rows={entries.map((e) => {
              const amount = e.lines.reduce((s, l) => s + l.debit, 0);
              const status = e.reversesId ? "Reversal" : e.reversedBy ? "Reversed" : null;
              return [
                <span key="n" className="font-medium tabular-nums">{jeNumber(e.number)}</span>,
                dateText(e.entryDate),
                <details key="m" className="min-w-0">
                  <summary className="cursor-pointer text-ink">{e.memo}{status && <span className="ml-2 text-xs text-muted">{status}</span>}</summary>
                  <table className="mt-2 w-full text-xs">
                    <tbody>
                      {e.lines.map((l) => (
                        <tr key={l.id}>
                          <td className="py-0.5 pr-2 text-muted">{l.account.code}</td>
                          <td className="py-0.5 pr-2">{l.account.name}</td>
                          <td className="py-0.5 pr-2 text-right tabular-nums">{l.debit ? money(l.debit) : ""}</td>
                          <td className="py-0.5 text-right tabular-nums">{l.credit ? money(l.credit) : ""}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </details>,
                money(amount),
                e.createdBy?.name ?? "—",
                !e.reversesId && !e.reversedBy ? (
                  <button key="r" type="button" onClick={() => reverse(e)} className="text-brand underline">Reverse</button>
                ) : (
                  <span key="r" className="text-muted">—</span>
                ),
              ];
            })}
          />
        )}
      </Card>
    </div>
  );
}

function JournalForm({ accounts, onPosted }: { accounts: Account[]; onPosted: () => void }) {
  const [entryDate, setEntryDate] = useState(todayYmd());
  const [memo, setMemo] = useState("");
  const [lines, setLines] = useState<LineForm[]>([blankLine(), blankLine()]);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const setLine = (i: number, patch: Partial<LineForm>) => setLines((ls) => ls.map((l, j) => (j === i ? { ...l, ...patch } : l)));

  // A line counts once it has an account or an amount. Blank rows are ignored when posting.
  const used = lines.filter((l) => l.accountId || toCentsInput(l.debit) > 0 || toCentsInput(l.credit) > 0);
  const totalDebit = used.reduce((s, l) => s + toCentsInput(l.debit), 0);
  const totalCredit = used.reduce((s, l) => s + toCentsInput(l.credit), 0);
  const lineProblem = (l: LineForm) => {
    const d = toCentsInput(l.debit);
    const c = toCentsInput(l.credit);
    if (!l.accountId && d === 0 && c === 0) return null;
    if (!l.accountId) return "Choose an account";
    if ((d > 0) === (c > 0)) return "Enter either a debit or a credit";
    return null;
  };
  const problems = used.map(lineProblem).filter(Boolean);
  const balanced = totalDebit > 0 && totalDebit === totalCredit;
  const canPost = memo.trim().length >= 2 && used.length >= 2 && problems.length === 0 && balanced;

  async function post() {
    setError("");
    setBusy(true);
    try {
      await api("/api/v1/journal", {
        body: {
          entryDate,
          memo: memo.trim(),
          lines: used.map((l) => ({
            accountId: l.accountId,
            debit: toCentsInput(l.debit),
            credit: toCentsInput(l.credit),
            memo: l.memo.trim() || null,
          })),
        },
      });
      onPosted();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  const gap = Math.abs(totalDebit - totalCredit);

  return (
    <Card title="New entry">
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-[12rem_1fr]">
        <label className="block text-sm">
          <span className="mb-1 block text-muted">Date</span>
          <input type="date" value={entryDate} onChange={(e) => setEntryDate(e.target.value)} className={input} />
        </label>
        <label className="block text-sm">
          <span className="mb-1 block text-muted">Memo</span>
          <input value={memo} onChange={(e) => setMemo(e.target.value)} placeholder="For example: Cash sales, week 50" className={input} />
        </label>
      </div>

      <div className="mt-5 flex flex-col gap-3">
        {lines.map((l, i) => {
          const problem = lineProblem(l);
          return (
            <div key={i} className="grid grid-cols-1 gap-2 rounded-control border border-line p-3 sm:grid-cols-[minmax(0,2fr)_minmax(0,1fr)_minmax(0,1fr)_minmax(0,1.5fr)_auto] sm:items-end sm:border-0 sm:p-0">
              <label className="block text-sm">
                <span className="mb-1 block text-muted">Account</span>
                <select value={l.accountId} onChange={(e) => setLine(i, { accountId: e.target.value })} className={input}>
                  <option value="">Choose an account</option>
                  {accounts.map((a) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)}
                </select>
              </label>
              <label className="block text-sm">
                <span className="mb-1 block text-muted">Debit</span>
                <input type="number" inputMode="decimal" min="0" step="0.01" value={l.debit} onChange={(e) => setLine(i, { debit: e.target.value })} className={input} />
              </label>
              <label className="block text-sm">
                <span className="mb-1 block text-muted">Credit</span>
                <input type="number" inputMode="decimal" min="0" step="0.01" value={l.credit} onChange={(e) => setLine(i, { credit: e.target.value })} className={input} />
              </label>
              <label className="block text-sm">
                <span className="mb-1 block text-muted">Line memo</span>
                <input value={l.memo} onChange={(e) => setLine(i, { memo: e.target.value })} className={input} />
              </label>
              <button type="button" onClick={() => setLines((ls) => ls.filter((_, j) => j !== i))} disabled={lines.length <= 2} className={`${btnGhost} disabled:opacity-40`}>
                Remove
              </button>
              {problem && <p className="text-sm text-danger sm:col-span-5">{problem}</p>}
            </div>
          );
        })}
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t border-line pt-4">
        <div className="flex flex-wrap items-center gap-x-6 gap-y-1 text-sm">
          <button type="button" onClick={() => setLines((ls) => [...ls, blankLine()])} className="text-brand underline">Add line</button>
          <span className="tabular-nums">Debits {money(totalDebit)}</span>
          <span className="tabular-nums">Credits {money(totalCredit)}</span>
          {balanced ? (
            <span className="font-semibold text-success">Balanced</span>
          ) : (
            <span className="font-semibold text-warning">
              {gap === 0 ? "Add an amount" : `${totalDebit > totalCredit ? "Credits" : "Debits"} short by ${money(gap)}`}
            </span>
          )}
        </div>
        <button type="button" onClick={post} disabled={!canPost || busy} className={btn}>{busy ? "Posting…" : "Post entry"}</button>
      </div>
      {error && <p role="alert" className="mt-3 rounded-control bg-danger/10 p-3 text-sm text-danger">{error}</p>}
    </Card>
  );
}

// ---------- Chart of accounts ----------

function AccountsTab({ accounts, onChanged }: { accounts: Account[]; onChanged: () => void }) {
  const [showArchived, setShowArchived] = useState(false);
  const [form, setForm] = useState({ code: "", name: "", type: "EXPENSE" as AccountType });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const visible = accounts.filter((a) => showArchived || !a.isArchived);

  async function run(action: () => Promise<unknown>) {
    setError("");
    setBusy(true);
    try {
      await action();
      onChanged();
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }

  const seed = () => run(() => api("/api/v1/accounts/standard-chart", { body: {} }));
  const add = () => run(async () => {
    await api("/api/v1/accounts", { body: { code: form.code.trim(), name: form.name.trim(), type: form.type } });
    setForm({ code: "", name: "", type: form.type });
  });
  const rename = (a: Account) => {
    const name = window.prompt("New name for this account", a.name);
    if (!name || name.trim() === a.name) return;
    return run(() => api(`/api/v1/accounts/${a.id}`, { method: "PATCH", body: { name: name.trim() } }));
  };
  const setArchived = (a: Account, archived: boolean) => run(() => api(`/api/v1/accounts/${a.id}`, { method: "PATCH", body: { isArchived: archived } }));

  return (
    <div className="space-y-6">
      {accounts.length === 0 && (
        <Card title="No accounts yet">
          <p className="mb-3 text-sm text-muted">Start from the standard chart: cash, bank, receivables, inventory, payables, tax, capital, sales and common expenses. You can rename, add or archive accounts afterwards.</p>
          <button type="button" onClick={seed} disabled={busy} className={btn}>Create standard chart</button>
        </Card>
      )}

      <Card title="Accounts" action={
        <label className="flex items-center gap-2 text-sm text-muted">
          <input type="checkbox" checked={showArchived} onChange={(e) => setShowArchived(e.target.checked)} />
          Show archived
        </label>
      }>
        {error && <p role="alert" className="mb-3 rounded-control bg-danger/10 p-3 text-sm text-danger">{error}</p>}
        {visible.length === 0 ? (
          <p className="text-sm text-muted">No accounts to show.</p>
        ) : (
          <Table
            head={["Code", "Name", "Type", "Status", ""]}
            rows={visible.map((a) => [
              <span key="c" className="tabular-nums">{a.code}</span>,
              a.name,
              TYPE_LABEL[a.type],
              a.isArchived ? "Archived" : "Active",
              <span key="a" className="flex flex-wrap gap-3">
                <button type="button" onClick={() => rename(a)} disabled={busy} className="text-brand underline disabled:opacity-50">Rename</button>
                {a.isArchived ? (
                  <button type="button" onClick={() => setArchived(a, false)} disabled={busy} className="text-brand underline disabled:opacity-50">Restore</button>
                ) : (
                  <button type="button" onClick={() => setArchived(a, true)} disabled={busy} className="text-brand underline disabled:opacity-50">Archive</button>
                )}
              </span>,
            ])}
          />
        )}
      </Card>

      <Card title="Add an account">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-[8rem_1fr_12rem_auto] sm:items-end">
          <label className="block text-sm">
            <span className="mb-1 block text-muted">Code</span>
            <input value={form.code} onChange={(e) => setForm({ ...form, code: e.target.value })} placeholder="6300" className={input} />
          </label>
          <label className="block text-sm">
            <span className="mb-1 block text-muted">Name</span>
            <input value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} placeholder="Insurance" className={input} />
          </label>
          <label className="block text-sm">
            <span className="mb-1 block text-muted">Type</span>
            <select value={form.type} onChange={(e) => setForm({ ...form, type: e.target.value as AccountType })} className={input}>
              {(Object.keys(TYPE_LABEL) as AccountType[]).map((t) => <option key={t} value={t}>{TYPE_LABEL[t]}</option>)}
            </select>
          </label>
          <button type="button" onClick={add} disabled={busy || form.code.trim() === "" || form.name.trim().length < 2} className={btn}>Add account</button>
        </div>
      </Card>
    </div>
  );
}

// ---------- Reports ----------

type ReportKey = "trial-balance" | "profit-loss" | "balance-sheet" | "ledger";
const REPORTS: { key: ReportKey; label: string }[] = [
  { key: "trial-balance", label: "Trial balance" },
  { key: "profit-loss", label: "Profit and loss" },
  { key: "balance-sheet", label: "Balance sheet" },
  { key: "ledger", label: "General ledger" },
];

function ReportsTab({ accounts }: { accounts: Account[] }) {
  const [report, setReport] = useState<ReportKey>("trial-balance");
  const [from, setFrom] = useState(monthStartYmd());
  const [to, setTo] = useState(todayYmd());
  const [asOf, setAsOf] = useState(todayYmd());
  const [accountId, setAccountId] = useState("");
  const [result, setResult] = useState<TrialBalance | ProfitLoss | BalanceSheet | Ledger | null>(null);
  const [shownFor, setShownFor] = useState<ReportKey | null>(null);
  const [error, setError] = useState("");
  const [loading, setLoading] = useState(false);

  async function run() {
    setError("");
    const q = new URLSearchParams({ report });
    if (report === "balance-sheet") {
      q.set("asOf", asOf);
    } else {
      q.set("from", from);
      q.set("to", to);
    }
    if (report === "ledger") {
      if (!accountId) {
        setError("Choose an account for the ledger.");
        return;
      }
      q.set("accountId", accountId);
    }
    setLoading(true);
    try {
      setResult(await api(`/api/v1/accounting/reports?${q}`));
      setShownFor(report);
    } catch (e) {
      setError(errorText(e));
      setResult(null);
    } finally {
      setLoading(false);
    }
  }

  return (
    <div className="space-y-6">
      <Card title="Report">
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
          <label className="block text-sm">
            <span className="mb-1 block text-muted">Report</span>
            <select value={report} onChange={(e) => { setReport(e.target.value as ReportKey); setResult(null); }} className={input}>
              {REPORTS.map((r) => <option key={r.key} value={r.key}>{r.label}</option>)}
            </select>
          </label>
          <span />
        </div>
        <div className="mt-3 grid grid-cols-1 gap-3 sm:grid-cols-3 sm:items-end">
          {report === "balance-sheet" ? (
            <label className="block text-sm">
              <span className="mb-1 block text-muted">As of</span>
              <input type="date" value={asOf} onChange={(e) => setAsOf(e.target.value)} className={input} />
            </label>
          ) : (
            <>
              <label className="block text-sm">
                <span className="mb-1 block text-muted">From</span>
                <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className={input} />
              </label>
              <label className="block text-sm">
                <span className="mb-1 block text-muted">To</span>
                <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className={input} />
              </label>
            </>
          )}
          {report === "ledger" && (
            <label className="block text-sm">
              <span className="mb-1 block text-muted">Account</span>
              <select value={accountId} onChange={(e) => setAccountId(e.target.value)} className={input}>
                <option value="">Choose an account</option>
                {accounts.filter((a) => !a.isArchived).map((a) => <option key={a.id} value={a.id}>{a.code} {a.name}</option>)}
              </select>
            </label>
          )}
          <button type="button" onClick={run} disabled={loading} className={btn}>{loading ? "Running…" : "Show report"}</button>
        </div>
        {error && <p role="alert" className="mt-3 rounded-control bg-danger/10 p-3 text-sm text-danger">{error}</p>}
      </Card>

      {result && shownFor === "trial-balance" && <TrialBalanceView r={result as TrialBalance} />}
      {result && shownFor === "profit-loss" && <ProfitLossView r={result as ProfitLoss} />}
      {result && shownFor === "balance-sheet" && <BalanceSheetView r={result as BalanceSheet} />}
      {result && shownFor === "ledger" && <LedgerView r={result as Ledger} />}
    </div>
  );
}

function TrialBalanceView({ r }: { r: TrialBalance }) {
  return (
    <Card title="Trial balance" action={<span className={`text-sm font-semibold ${r.balanced ? "text-success" : "text-danger"}`}>{r.balanced ? "Balanced" : "Does not balance"}</span>}>
      <p className="mb-3 text-sm text-muted">{dateText(r.from)} to {dateText(r.to)}</p>
      {r.rows.length === 0 ? (
        <p className="text-sm text-muted">No posted entries in this period.</p>
      ) : (
        <Table
          head={["Code", "Account", "Debit", "Credit"]}
          rows={[
            ...r.rows.map((x) => [x.code, x.name, money(x.debit), money(x.credit)]),
            ["", <span key="t" className="font-semibold">Total</span>, <span key="d" className="font-semibold">{money(r.totalDebit)}</span>, <span key="c" className="font-semibold">{money(r.totalCredit)}</span>],
          ]}
        />
      )}
    </Card>
  );
}

function ProfitLossView({ r }: { r: ProfitLoss }) {
  const lines = (rows: ProfitLoss["income"]) =>
    rows.length === 0 ? (
      <p className="text-sm text-muted">Nothing in this period.</p>
    ) : (
      <Table head={["Code", "Account", "Amount"]} rows={rows.map((x) => [x.code, x.name, money(x.amount)])} />
    );
  return (
    <div className="space-y-6">
      <p className="text-sm text-muted">{dateText(r.from)} to {dateText(r.to)}</p>
      <StatStrip>
        <Stat label="Income" value={money(r.totalIncome)} />
        <Stat label="Expenses" value={money(r.totalExpenses)} />
        <Stat label="Net profit" value={money(r.netProfit)} tone={r.netProfit < 0 ? "bad" : undefined} />
      </StatStrip>
      <Card title="Income">{lines(r.income)}</Card>
      <Card title="Expenses">{lines(r.expenses)}</Card>
    </div>
  );
}

function BalanceSheetView({ r }: { r: BalanceSheet }) {
  const section = (rows: { id: string; code: string; name: string; amount: number }[], extra?: { label: string; amount: number }) => {
    const data = rows.map((x) => [x.code, x.name, money(x.amount)]);
    if (extra) data.push(["", extra.label, money(extra.amount)]);
    return data.length === 0 ? <p className="text-sm text-muted">Nothing here yet.</p> : <Table head={["Code", "Account", "Amount"]} rows={data} />;
  };
  return (
    <div className="space-y-6">
      <p className="text-sm text-muted">As of {dateText(r.asOf)}</p>
      <StatStrip>
        <Stat label="Assets" value={money(r.totalAssets)} />
        <Stat label="Liabilities" value={money(r.totalLiabilities)} />
        <Stat label="Equity" value={money(r.totalEquity)} />
      </StatStrip>
      <p className={`text-sm font-semibold ${r.balanced ? "text-success" : "text-danger"}`}>
        {r.balanced ? "Assets equal liabilities plus equity." : "Assets do not equal liabilities plus equity. Check the journal."}
      </p>
      <Card title="Assets">{section(r.assets)}</Card>
      <Card title="Liabilities">{section(r.liabilities)}</Card>
      <Card title="Equity">{section(r.equity, { label: "Current earnings", amount: r.currentEarnings })}</Card>
    </div>
  );
}

function LedgerView({ r }: { r: Ledger }) {
  return (
    <Card title={`${r.account.code} ${r.account.name}`}>
      <p className="mb-3 text-sm text-muted">{dateText(r.from)} to {dateText(r.to)} · {TYPE_LABEL[r.account.type]}</p>
      <Table
        head={["Date", "Entry", "Memo", "Debit", "Credit", "Balance"]}
        rows={[
          ["", "", <span key="o" className="text-muted">Opening balance</span>, "", "", money(r.opening)],
          ...r.rows.map((x) => [
            dateText(x.date),
            jeNumber(x.number),
            x.lineMemo ? `${x.memo}: ${x.lineMemo}` : x.memo,
            x.debit ? money(x.debit) : "",
            x.credit ? money(x.credit) : "",
            money(x.balance),
          ]),
          ["", "", <span key="cl" className="font-semibold">Closing balance</span>, "", "", <span key="cb" className="font-semibold">{money(r.closing)}</span>],
        ]}
      />
    </Card>
  );
}
