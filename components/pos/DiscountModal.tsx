"use client";

import { useState } from "react";
import { toCents } from "../../lib/money";
import { Modal } from "./Modal";

export type DiscountValue = { amount: number; percent: number }; // amount in cents, percent in hundredths

// Sets a discount as a percentage or an amount. Used for the whole cart and for a single line.
export function DiscountModal({
  title,
  hint,
  value,
  onApply,
  onClose,
}: {
  title: string;
  hint: string;
  value: DiscountValue;
  onApply: (value: DiscountValue) => void;
  onClose: () => void;
}) {
  const [mode, setMode] = useState<"percent" | "amount">(value.percent > 0 ? "percent" : "amount");
  const [input, setInput] = useState(() => {
    if (value.percent > 0) return String(value.percent / 100);
    if (value.amount > 0) return String(value.amount / 100);
    return "";
  });
  const [error, setError] = useState<string | null>(null);

  function submit() {
    const n = Number(input);
    if (input.trim() === "" || Number.isNaN(n) || n < 0) {
      return setError(mode === "percent" ? "Enter a percentage from 0 to 100." : "Enter an amount of 0 or more.");
    }
    if (mode === "percent") {
      const percent = Math.round(n * 100);
      if (percent > 10000) return setError("A percentage cannot be more than 100.");
      return onApply({ amount: 0, percent });
    }
    onApply({ amount: toCents(n), percent: 0 });
  }

  return (
    <Modal title={title} onClose={onClose}>
      <p className="mb-3 text-sm text-muted">{hint}</p>
      <div className="mb-3 grid grid-cols-2 gap-2">
        {(["percent", "amount"] as const).map((m) => (
          <button
            key={m}
            onClick={() => { setMode(m); setError(null); }}
            className={`rounded-lg border py-2 text-sm font-semibold ${mode === m ? "border-[var(--brand)] bg-[var(--brand)] text-white" : "border-line-strong"}`}
          >
            {m === "percent" ? "Percentage (%)" : "Amount"}
          </button>
        ))}
      </div>
      <input
        autoFocus
        value={input}
        onChange={(e) => { setInput(e.target.value); setError(null); }}
        onKeyDown={(e) => e.key === "Enter" && submit()}
        inputMode="decimal"
        placeholder={mode === "percent" ? "e.g. 10" : "e.g. 1.00"}
        aria-label={mode === "percent" ? "Percentage" : "Amount"}
        className="w-full rounded-lg border border-line-strong px-3 py-2 text-lg"
      />
      {error && <p role="alert" className="mt-2 text-sm text-danger">{error}</p>}
      <div className="mt-4 grid grid-cols-2 gap-2">
        <button onClick={() => onApply({ amount: 0, percent: 0 })} className="rounded-lg border border-line-strong py-2.5 font-semibold">Remove discount</button>
        <button onClick={submit} className="rounded-lg bg-[var(--brand)] py-2.5 font-semibold text-white">Apply discount</button>
      </div>
    </Modal>
  );
}
