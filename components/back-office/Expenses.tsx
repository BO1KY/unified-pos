"use client";

import { useEffect, useState } from "react";
import { api } from "../../lib/api-client";
import { Card, Stat, Table, input, btn, money, toCentsInput, useAction, ymd } from "./shared";

type Role = "ADMIN" | "MANAGER" | "CASHIER";
type PaidBy = "CASH" | "CARD" | "MOBILE_MONEY";
type ExpenseRow = {
  id: string; category: string; description: string | null; amount: number; taxAmount: number;
  paidBy: PaidBy; expenseDate: string; recordedBy: { name: string } | null;
};
type Summary = {
  items: ExpenseRow[];
  byCategory: { category: string; count: number; amount: number; taxAmount: number }[];
  total: number;
  taxTotal: number;
};

const PAID_BY: Record<PaidBy, string> = { CASH: "Cash", CARD: "Card", MOBILE_MONEY: "Mobile money" };
// Suggestions only. Any category can be typed.
const SUGGESTED = ["Rent", "Utilities", "Wages", "Supplies", "Transport", "Repairs", "Marketing", "Bank charges", "Other"];

// Expenses are stored against the day they were spent. Dates are shown as stored, not shifted to local time.
const dayOf = (iso: string) => iso.slice(0, 10);

export function Expenses({ role }: { role: Role }) {
  const [from, setFrom] = useState(() => {
    const d = new Date();
    return ymd(new Date(d.getFullYear(), d.getMonth(), 1));
  });
  const [to, setTo] = useState(() => ymd(new Date()));
  const [summary, setSummary] = useState<Summary | null>(null);
  const [category, setCategory] = useState("");
  const [description, setDescription] = useState("");
  const [amount, setAmount] = useState("");
  const [tax, setTax] = useState("");
  const [paidBy, setPaidBy] = useState<PaidBy>("CASH");
  const [expenseDate, setExpenseDate] = useState(() => ymd(new Date()));
  const { error, message, run } = useAction();
  const isAdmin = role === "ADMIN";

  async function load() {
    setSummary(await api<Summary>(`/api/v1/expenses?${new URLSearchParams({ from, to })}`));
  }

  useEffect(() => {
    run(load);
    // Load once on mount; the date range uses the Show button.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function add(e: React.FormEvent) {
    e.preventDefault();
    const saved = await run(async () => {
      await api("/api/v1/expenses", {
        body: {
          category: category.trim(),
          description: description.trim() || null,
          amount: toCentsInput(amount),
          taxAmount: toCentsInput(tax),
          paidBy,
          expenseDate,
        },
      });
      await load();
      return true;
    }, "Expense recorded");
    if (saved) {
      setCategory("");
      setDescription("");
      setAmount("");
      setTax("");
    }
  }

  async function remove(x: ExpenseRow) {
    if (!window.confirm(`Delete this ${x.category} expense of ${money(x.amount)}? It will no longer count in spending.`)) return;
    await run(async () => {
      await api(`/api/v1/expenses/${x.id}`, { method: "DELETE" });
      await load();
    }, "Expense deleted");
  }

  const amountCents = toCentsInput(amount);
  const taxCents = toCentsInput(tax);
  const taxOk = taxCents <= amountCents;
  const canSave = category.trim().length > 0 && amountCents > 0 && taxOk && /^\d{4}-\d{2}-\d{2}$/.test(expenseDate);
  const entries = summary ? summary.byCategory.reduce((s, c) => s + c.count, 0) : 0;

  return (
    <div className="grid gap-6 xl:grid-cols-5">
      <div className="xl:col-span-2">
        <Card title="Record an expense">
          <form onSubmit={add} className="grid gap-3">
            <input list="expense-categories" value={category} onChange={(e) => setCategory(e.target.value)} placeholder="Category" className={input} aria-label="Category" />
            <datalist id="expense-categories">
              {SUGGESTED.map((c) => <option key={c} value={c} />)}
            </datalist>
            <input value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Description (optional)" className={input} aria-label="Description" />
            <div className="grid grid-cols-2 gap-3">
              <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} placeholder="Amount, including tax" className={input} aria-label="Amount" />
              <input inputMode="decimal" value={tax} onChange={(e) => setTax(e.target.value)} placeholder="Tax part (optional)" className={input} aria-label="Tax" />
            </div>
            <div className="grid grid-cols-2 gap-3">
              <select value={paidBy} onChange={(e) => setPaidBy(e.target.value as PaidBy)} className={input} aria-label="Paid by">
                {(Object.keys(PAID_BY) as PaidBy[]).map((k) => <option key={k} value={k}>Paid by {PAID_BY[k].toLowerCase()}</option>)}
              </select>
              <input type="date" value={expenseDate} onChange={(e) => setExpenseDate(e.target.value)} className={input} aria-label="Date spent" />
            </div>
            {!taxOk && <p className="text-xs text-red-600">The tax part cannot be more than the amount.</p>}
            <button type="submit" disabled={!canSave} className={btn}>Save expense</button>
          </form>
        </Card>
      </div>

      <div className="space-y-6 xl:col-span-3">
        <Card title="Spending">
          <div className="mb-4 flex flex-wrap items-end gap-3">
            <label className="text-sm">
              <span className="mb-1 block text-slate-500">From</span>
              <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className={input} aria-label="From" />
            </label>
            <label className="text-sm">
              <span className="mb-1 block text-slate-500">To</span>
              <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className={input} aria-label="To" />
            </label>
            <button onClick={() => run(load)} className={btn}>Show</button>
          </div>
          {error && <p role="alert" className="mb-3 text-sm text-red-600">{error}</p>}
          {message && <p role="status" className="mb-3 text-sm text-green-700">{message}</p>}
          {summary && (
            <div className="mb-4 grid gap-3 sm:grid-cols-3">
              <Stat label="Total spent" value={money(summary.total)} />
              <Stat label="Tax in spending" value={money(summary.taxTotal)} />
              <Stat label="Entries" value={String(entries)} />
            </div>
          )}
          <Table
            head={["Category", "Entries", "Amount", "Tax"]}
            rows={(summary?.byCategory ?? []).map((c) => [c.category, c.count, money(c.amount), money(c.taxAmount)])}
          />
        </Card>

        <Card title="Expenses">
          <Table
            head={["Date", "Category", "Description", "Paid by", "Amount", "Recorded by", ""]}
            rows={(summary?.items ?? []).map((x) => [
              dayOf(x.expenseDate),
              x.category,
              x.description ?? "—",
              PAID_BY[x.paidBy],
              money(x.amount),
              x.recordedBy?.name ?? "—",
              isAdmin ? (
                <button onClick={() => remove(x)} className="text-xs font-semibold text-red-700 hover:underline">Delete</button>
              ) : "",
            ])}
          />
          {summary && summary.items.length >= 300 && (
            <p className="mt-3 text-xs text-slate-500">Showing the latest 300 entries. The totals above include every entry in the range.</p>
          )}
        </Card>
      </div>
    </div>
  );
}
