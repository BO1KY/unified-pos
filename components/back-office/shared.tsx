"use client";

import { useState } from "react";
import { api, ApiClientError } from "../../lib/api-client";

let defaultCurrency = "$";

// Set once from the business profile so every back-office screen shows the admin's currency.
export const setDefaultCurrency = (symbol: string) => {
  defaultCurrency = symbol || "$";
};

// Thousands separators and two decimals, so totals stay easy to scan: -$1,234.50.
export const money = (cents: number | null | undefined, symbol = defaultCurrency) =>
  cents === null || cents === undefined
    ? "—"
    : `${cents < 0 ? "-" : ""}${symbol}${(Math.abs(cents) / 100).toLocaleString("en", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

export const toCentsInput = (v: string) => Math.round((Number(v) || 0) * 100);

// A panel: serif heading on a hairline border. No shadow, so panels sit flat on the page.
export function Card({ title, children, action }: { title: string; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <section className="rounded-panel border border-line bg-card p-4 sm:p-5">
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 className="font-display text-xl text-ink">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

export function Stat({ label, value, tone }: { label: string; value: string; tone?: "bad" }) {
  return (
    <div className="rounded-panel border border-line bg-card p-4">
      <div className="text-xs text-muted">{label}</div>
      <div className={`mt-1 font-display text-2xl tabular-nums sm:text-3xl ${tone === "bad" ? "text-danger" : "text-ink"}`}>{value}</div>
    </div>
  );
}

// Figures in one ruled strip: the hairlines are the gaps between cells, so the strip reads as a ledger line.
export function StatStrip({ children }: { children: React.ReactNode }) {
  return (
    // An odd last cell spans the row, so the hairline background never shows as an empty grey slot (for example, a cashier's three figures).
    <div className="grid grid-cols-2 gap-px overflow-hidden rounded-panel border border-line bg-line lg:grid-cols-4 [&>*]:rounded-none [&>*]:border-0 [&>*:last-child:nth-child(odd)]:col-span-2">
      {children}
    </div>
  );
}

// On phones .table-stack (app/globals.css) turns each row into labelled lines, so data-label carries the column name.
export function Table({ head, rows }: { head: string[]; rows: React.ReactNode[][] }) {
  return (
    <div className="overflow-x-auto">
      <table className="table-stack w-full text-left text-sm">
        <thead className="border-b border-line text-xs font-medium text-muted">
          <tr>{head.map((h) => <th key={h} className="px-2 py-2 font-medium">{h}</th>)}</tr>
        </thead>
        <tbody>
          {rows.length === 0 && (
            <tr><td colSpan={head.length} className="px-2 py-6 text-center text-muted">Nothing here yet</td></tr>
          )}
          {rows.map((r, i) => (
            <tr key={i} className="border-b border-line">
              {r.map((c, j) => <td key={j} data-label={head[j]} className="px-2 py-2">{c}</td>)}
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

export function useAction() {
  const [error, setError] = useState("");
  const [message, setMessage] = useState("");
  async function run<T>(fn: () => Promise<T>, okText?: string): Promise<T | undefined> {
    setError("");
    setMessage("");
    try {
      const out = await fn();
      if (okText) setMessage(okText);
      return out;
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : err instanceof Error ? err.message : "Something went wrong");
      return undefined;
    }
  }
  return { error, message, run, api };
}

export const input = "w-full rounded-control border border-line-strong bg-card px-3 py-2 text-sm text-ink placeholder:text-muted";
export const btn = "rounded-control bg-brand px-4 py-2 text-sm font-semibold text-white disabled:opacity-50";
export const btnGhost = "rounded-control border border-line-strong bg-card px-3 py-1.5 text-sm font-medium text-ink hover:bg-card-2";

// Two or three options as a segmented control, for switching views within a screen.
export function Segmented<T extends string>({ options, value, onChange, label = "View" }: { options: { key: T; label: string }[]; value: T; onChange: (v: T) => void; label?: string }) {
  return (
    <div role="group" aria-label={label} className="inline-flex rounded-control border border-line-strong bg-card p-0.5">
      {options.map((o) => (
        <button
          key={o.key}
          type="button"
          aria-pressed={value === o.key}
          onClick={() => onChange(o.key)}
          className={`rounded-control px-3 py-1.5 text-sm font-medium ${value === o.key ? "bg-brand text-white" : "text-ink hover:bg-card-2"}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

// Local calendar date as YYYY-MM-DD (toISOString would give the UTC date and can be a day off).
export const ymd = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
