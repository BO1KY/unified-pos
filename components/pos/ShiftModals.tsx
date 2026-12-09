"use client";

import { useEffect, useState } from "react";
import { api, ApiClientError } from "../../lib/api-client";
import { formatMoney, toCents } from "../../lib/money";
import { Modal } from "./Modal";

export function OpenShiftModal({ onOpened, onClose }: { onOpened: (shift: { id: string; openingFloat: number }) => void; onClose?: () => void }) {
  const [amount, setAmount] = useState("0");
  const [error, setError] = useState("");
  async function submit() {
    try {
      const shift = await api<{ id: string; openingFloat: number }>("/api/v1/shifts", { body: { openingFloat: toCents(Number(amount) || 0) } });
      onOpened(shift);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Could not open shift");
    }
  }
  return (
    <Modal title="Open register shift" onClose={onClose}>
      <p className="mb-3 text-sm text-slate-600">Count the cash in the drawer and enter the opening float. Sales are blocked until a shift is open.</p>
      <input inputMode="decimal" value={amount} onChange={(e) => setAmount(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-lg" aria-label="Opening float" />
      {error && <p className="mt-2 text-sm text-red-600">{error}</p>}
      <button onClick={submit} className="mt-4 w-full rounded-lg bg-[var(--brand)] py-2.5 font-semibold text-white">Open shift</button>
    </Modal>
  );
}

export function CloseShiftModal({ currency, onClosed, onClose }: { currency: string; onClosed: () => void; onClose: () => void }) {
  const [counted, setCounted] = useState("");
  const [result, setResult] = useState<{ expectedCash: number; actualCash: number; variance: number } | null>(null);
  const [error, setError] = useState("");

  async function submit() {
    try {
      const closed = await api<{ expectedCash: number; actualCash: number; variance: number }>("/api/v1/shifts/close", {
        body: { actualCash: toCents(Number(counted) || 0) },
      });
      setResult(closed);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Could not close shift");
    }
  }

  if (result) {
    return (
      <Modal title="Shift closed" onClose={() => { onClosed(); }}>
        <dl className="space-y-2 text-sm">
          <div className="flex justify-between"><dt>Expected cash</dt><dd>{formatMoney(result.expectedCash, currency)}</dd></div>
          <div className="flex justify-between"><dt>Counted</dt><dd>{formatMoney(result.actualCash, currency)}</dd></div>
          <div className={`flex justify-between font-semibold ${result.variance === 0 ? "" : "text-red-600"}`}>
            <dt>Variance</dt><dd>{formatMoney(result.variance, currency)}</dd>
          </div>
        </dl>
        <button onClick={onClosed} className="mt-5 w-full rounded-lg bg-[var(--brand)] py-2.5 font-semibold text-white">Done</button>
      </Modal>
    );
  }

  return (
    <Modal title="Close shift (blind count)" onClose={onClose}>
      <p className="mb-3 text-sm text-slate-600">Count the drawer and enter the total. The expected amount is hidden until you submit.</p>
      <input inputMode="decimal" value={counted} onChange={(e) => setCounted(e.target.value)} className="w-full rounded-lg border border-slate-300 px-3 py-2 text-lg" aria-label="Counted cash" />
      {error && <p className="mt-2 text-sm text-red-600">{error}</p>}
      <button onClick={submit} className="mt-4 w-full rounded-lg bg-slate-800 py-2.5 font-semibold text-white">Close shift</button>
    </Modal>
  );
}

// Cash taken out of the drawer (paid out) or put into it (paid in), with a reason for the shift report.
export function CashMovementModal({ currency, onRecorded, onClose }: { currency: string; onRecorded: () => void; onClose: () => void }) {
  const [kind, setKind] = useState<"PAID_OUT" | "PAID_IN">("PAID_OUT");
  const [amount, setAmount] = useState("");
  const [reason, setReason] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit() {
    setBusy(true);
    setError("");
    try {
      await api("/api/v1/shifts/current/cash-movements", {
        body: { kind, amount: toCents(Number(amount) || 0), reason: reason.trim() },
      });
      onRecorded();
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Could not record it");
    } finally {
      setBusy(false);
    }
  }

  return (
    <Modal title="Cash in or out" onClose={onClose}>
      <p className="mb-3 text-sm text-slate-600">Record cash taken out of the drawer or put into it. The reason appears on the shift report.</p>
      <div className="mb-3 grid grid-cols-2 gap-2">
        {(["PAID_OUT", "PAID_IN"] as const).map((k) => (
          <button
            key={k}
            type="button"
            onClick={() => setKind(k)}
            aria-pressed={kind === k}
            className={`rounded-lg border px-3 py-2 text-sm font-semibold ${kind === k ? "border-[var(--brand)] bg-[var(--brand)] text-white" : "border-slate-300 bg-white text-slate-700"}`}
          >
            {k === "PAID_OUT" ? "Paid out" : "Paid in"}
          </button>
        ))}
      </div>
      <input
        inputMode="decimal"
        value={amount}
        onChange={(e) => setAmount(e.target.value)}
        placeholder={`Amount (${currency})`}
        aria-label="Amount"
        className="mb-2 w-full rounded-lg border border-slate-300 px-3 py-2 text-lg"
      />
      <input
        value={reason}
        onChange={(e) => setReason(e.target.value)}
        placeholder="Reason, e.g. milk delivery"
        aria-label="Reason"
        maxLength={200}
        className="w-full rounded-lg border border-slate-300 px-3 py-2"
      />
      {error && <p className="mt-2 text-sm text-red-600">{error}</p>}
      <button onClick={submit} disabled={busy} className="mt-4 w-full rounded-lg bg-[var(--brand)] py-2.5 font-semibold text-white disabled:opacity-50">
        Record
      </button>
    </Modal>
  );
}

type XReportData = {
  openingFloat: number;
  sales: { count: number; voided: number; grossTotal: number; taxTotal: number };
  paymentsByMethod?: Record<string, number>;
  refunds: { count: number };
  cashMovements: {
    paidIn: number;
    paidOut: number;
    items: { id: string; kind: "PAID_IN" | "PAID_OUT"; amount: number; reason: string }[];
  };
  expectedCash?: number;
};

// X report: the open shift's figures so far. Cashiers see fewer lines (no expected cash).
export function XReportModal({ currency, onClose }: { currency: string; onClose: () => void }) {
  const [report, setReport] = useState<XReportData | null>(null);
  const [error, setError] = useState("");

  useEffect(() => {
    api<XReportData>("/api/v1/shifts/current/x-report")
      .then(setReport)
      .catch((err) => setError(err instanceof ApiClientError ? err.message : "Could not load the X report"));
  }, []);

  const money = (n: number) => formatMoney(n, currency);
  return (
    <Modal title="X report (shift so far)" onClose={onClose}>
      {error && <p className="text-sm text-red-600">{error}</p>}
      {!report && !error && <p className="text-sm text-slate-500">Loading…</p>}
      {report && (
        <>
          <dl className="space-y-1.5 text-sm">
            <div className="flex justify-between"><dt>Opening float</dt><dd>{money(report.openingFloat)}</dd></div>
            <div className="flex justify-between"><dt>Sales</dt><dd>{report.sales.count} ({money(report.sales.grossTotal)})</dd></div>
            <div className="flex justify-between"><dt>Tax included</dt><dd>{money(report.sales.taxTotal)}</dd></div>
            {report.sales.voided > 0 && <div className="flex justify-between"><dt>Voided sales</dt><dd>{report.sales.voided}</dd></div>}
            {report.paymentsByMethod &&
              Object.entries(report.paymentsByMethod)
                .filter(([, v]) => v !== 0)
                .map(([method, v]) => (
                  <div key={method} className="flex justify-between"><dt>{method.replace("_", " ").toLowerCase()}</dt><dd>{money(v)}</dd></div>
                ))}
            <div className="flex justify-between"><dt>Refunds</dt><dd>{report.refunds.count}</dd></div>
            <div className="flex justify-between"><dt>Paid in</dt><dd>{money(report.cashMovements.paidIn)}</dd></div>
            <div className="flex justify-between"><dt>Paid out</dt><dd>{money(report.cashMovements.paidOut)}</dd></div>
            {report.expectedCash !== undefined && (
              <div className="flex justify-between border-t pt-2 font-semibold"><dt>Expected cash</dt><dd>{money(report.expectedCash)}</dd></div>
            )}
          </dl>
          {report.cashMovements.items.length > 0 && (
            <div className="mt-4">
              <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">Cash in and out</p>
              <ul className="space-y-1 text-sm">
                {report.cashMovements.items.map((m) => (
                  <li key={m.id} className="flex justify-between gap-3">
                    <span className="truncate">{m.kind === "PAID_OUT" ? "Out" : "In"}: {m.reason}</span>
                    <span>{m.kind === "PAID_OUT" ? "-" : "+"}{money(m.amount)}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </>
      )}
    </Modal>
  );
}
