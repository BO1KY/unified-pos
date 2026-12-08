"use client";

import { useMemo, useState } from "react";
import { formatMoney, toCents } from "../../lib/money";
import { applyPayments } from "./totals";
import { Modal } from "./Modal";

export type PaymentLine = { method: "CASH" | "CARD" | "MOBILE_MONEY" | "CREDIT"; amount: number };
type Customer = { id: string; name: string; creditLimit: number; creditBalance: number };

export function PaymentModal({
  total,
  currency,
  customers,
  onConfirm,
  onClose,
  busy,
}: {
  total: number;
  currency: string;
  customers: Customer[];
  onConfirm: (payments: PaymentLine[], customerId: string | null) => void;
  onClose: () => void;
  busy: boolean;
}) {
  const [lines, setLines] = useState<PaymentLine[]>([]);
  const [method, setMethod] = useState<PaymentLine["method"]>("CASH");
  const [input, setInput] = useState("");
  const [customerId, setCustomerId] = useState("");

  const { balanceDue, change } = useMemo(() => applyPayments(total, lines), [total, lines]);
  const usesCredit = lines.some((l) => l.method === "CREDIT");
  const selectedCustomer = customers.find((c) => c.id === customerId);
  const creditTotal = lines.filter((l) => l.method === "CREDIT").reduce((n, l) => n + l.amount, 0);
  const availableCredit = selectedCustomer ? selectedCustomer.creditLimit - selectedCustomer.creditBalance : 0;
  // Credit needs a customer with an account whose remaining limit covers the credit portion.
  const creditOk = !usesCredit || (!!selectedCustomer && selectedCustomer.creditLimit > 0 && creditTotal <= availableCredit);

  function addLine(amountCents: number) {
    if (amountCents <= 0) return;
    setLines((prev) => [...prev, { method, amount: amountCents }]);
    setInput("");
  }

  const keys = ["7", "8", "9", "4", "5", "6", "1", "2", "3", "0", ".", "C"];
  function press(k: string) {
    if (k === "C") return setInput("");
    setInput((v) => (k === "." && v.includes(".")) || v.length > 9 ? v : v + k);
  }

  return (
    <Modal title="Take payment" onClose={onClose} wide>
      <div className="grid gap-5 md:grid-cols-2">
        <div>
          <div className="mb-3 rounded-xl bg-slate-100 p-4">
            <div className="text-xs uppercase text-slate-500">Total due</div>
            <div className="text-3xl font-bold">{formatMoney(total, currency)}</div>
            <div className="mt-2 text-sm">Balance: <span className="font-semibold">{formatMoney(balanceDue, currency)}</span></div>
            {change > 0 && <div className="text-sm text-green-700">Change: <span className="font-semibold">{formatMoney(change, currency)}</span></div>}
          </div>
          <div className="mb-3 grid grid-cols-4 gap-2">
            {(["CASH", "CARD", "MOBILE_MONEY", "CREDIT"] as const).map((m) => (
              <button key={m} onClick={() => setMethod(m)} className={`rounded-lg border px-2 py-2 text-xs font-semibold ${method === m ? "border-[var(--brand)] bg-[var(--brand)] text-white" : "border-slate-300"}`}>
                {m.replace("_", " ")}
              </button>
            ))}
          </div>
          {method === "CREDIT" && (
            <select value={customerId} onChange={(e) => setCustomerId(e.target.value)} className="mb-3 w-full rounded-lg border border-slate-300 px-3 py-2">
              <option value="">Select customer (required)</option>
              {customers.map((c) => (
                <option key={c.id} value={c.id} disabled={c.creditLimit === 0}>
                  {c.creditLimit === 0
                    ? `${c.name} (no credit account)`
                    : `${c.name} (available ${formatMoney(c.creditLimit - c.creditBalance, currency)})`}
                </option>
              ))}
            </select>
          )}
          {usesCredit && customerId && !creditOk && (
            <p role="alert" className="mb-3 text-sm text-red-600">
              {selectedCustomer?.creditLimit === 0
                ? "This customer does not have a credit account."
                : `Credit limit exceeded: only ${formatMoney(Math.max(0, availableCredit), currency)} available.`}
            </p>
          )}
          <div className="mb-3 grid grid-cols-4 gap-2">
            {[1000, 2000, 5000].map((q) => (
              <button key={q} onClick={() => addLine(q)} className="rounded-lg border border-slate-300 py-2 text-sm font-semibold hover:bg-slate-50">{currency}{q / 100}</button>
            ))}
            <button onClick={() => addLine(Math.max(balanceDue, 0))} disabled={balanceDue <= 0} className="rounded-lg border border-slate-300 py-2 text-sm font-semibold hover:bg-slate-50 disabled:opacity-40">Exact</button>
          </div>
          <div className="flex gap-2">
            <input value={input} readOnly aria-label="Amount" className="flex-1 rounded-lg border border-slate-300 px-3 py-2 text-lg" placeholder={(balanceDue / 100).toFixed(2)} />
            <button onClick={() => addLine(toCents(Number(input) || 0))} className="rounded-lg bg-slate-800 px-4 font-semibold text-white">Add</button>
          </div>
          {lines.length > 0 && (
            <ul className="mt-3 space-y-1 text-sm">
              {lines.map((l, i) => (
                <li key={i} className="flex justify-between">
                  <span>{l.method.replace("_", " ")}</span>
                  <span className="flex gap-2">{formatMoney(l.amount, currency)}
                    <button onClick={() => setLines((p) => p.filter((_, j) => j !== i))} className="text-red-600" aria-label="Remove payment">×</button>
                  </span>
                </li>
              ))}
            </ul>
          )}
        </div>
        <div>
          <div className="grid grid-cols-3 gap-2">
            {keys.map((k) => (
              <button key={k} onClick={() => press(k)} className="h-14 rounded-lg bg-slate-100 text-xl font-semibold hover:bg-slate-200">{k}</button>
            ))}
          </div>
        </div>
      </div>
      <button
        onClick={() => onConfirm(lines, usesCredit ? customerId || null : null)}
        disabled={busy || lines.length === 0 || balanceDue > 0 || (usesCredit && !customerId) || !creditOk}
        className="mt-6 w-full rounded-lg bg-[var(--brand)] py-3 text-lg font-bold text-white disabled:opacity-40"
      >
        {busy ? "Processing…" : "Complete sale"}
      </button>
    </Modal>
  );
}
