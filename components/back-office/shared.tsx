"use client";

import { useState } from "react";
import { api, ApiClientError } from "../../lib/api-client";

let defaultCurrency = "$";

// Set once from the business profile so every back-office screen shows the admin's currency.
export const setDefaultCurrency = (symbol: string) => {
  defaultCurrency = symbol || "$";
};

export const money = (cents: number | null | undefined, symbol = defaultCurrency) =>
  cents === null || cents === undefined ? "—" : `${cents < 0 ? "-" : ""}${symbol}${(Math.abs(cents) / 100).toFixed(2)}`;

export const toCentsInput = (v: string) => Math.round((Number(v) || 0) * 100);

export function Card({ title, children, action }: { title: string; children: React.ReactNode; action?: React.ReactNode }) {
  return (
    <section className="rounded-xl bg-white p-5 shadow-sm">
      <div className="mb-4 flex items-center justify-between gap-3">
        <h2 className="font-semibold">{title}</h2>
        {action}
      </div>
      {children}
    </section>
  );
}

export function Stat({ label, value, tone }: { label: string; value: string; tone?: "bad" }) {
  return (
    <div className="rounded-xl bg-white p-4 shadow-sm">
      <div className="text-xs uppercase tracking-wide text-slate-500">{label}</div>
      <div className={`mt-1 text-2xl font-bold ${tone === "bad" ? "text-red-600" : ""}`}>{value}</div>
    </div>
  );
}

export function Table({ head, rows }: { head: string[]; rows: React.ReactNode[][] }) {
  return (
    <div className="overflow-x-auto">
      <table className="w-full text-left text-sm">
        <thead className="border-b border-slate-200 text-xs uppercase text-slate-500">
          <tr>{head.map((h) => <th key={h} className="px-2 py-2 font-medium">{h}</th>)}</tr>
        </thead>
        <tbody>
          {rows.length === 0 && <tr><td colSpan={head.length} className="px-2 py-6 text-center text-slate-400">Nothing here yet</td></tr>}
          {rows.map((r, i) => (
            <tr key={i} className="border-b border-slate-100">
              {r.map((c, j) => <td key={j} className="px-2 py-2">{c}</td>)}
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

export const input = "w-full rounded-lg border border-slate-300 px-3 py-2 text-sm";
export const btn = "rounded-lg bg-[var(--brand)] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50";
export const btnGhost = "rounded-lg border border-slate-300 px-3 py-1.5 text-sm font-medium hover:bg-slate-50";

// Local calendar date as YYYY-MM-DD (toISOString would give the UTC date and can be a day off).
export const ymd = (d: Date) =>
  `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
