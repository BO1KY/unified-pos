"use client";

import { useState } from "react";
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
