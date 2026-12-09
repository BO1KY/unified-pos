"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { api } from "../../lib/api-client";
import { setDefaultCurrency } from "./shared";
import { Dashboard } from "./Dashboard";
import { Inventory } from "./Inventory";
import { Purchasing } from "./Purchasing";
import { Ledger } from "./Ledger";
import { SalesPanel } from "./SalesPanel";
import { Expenses } from "./Expenses";
import { ShiftsPanel, ReportsPanel } from "./ReportsPanel";
import { StaffSettings } from "./StaffSettings";
import { Parties } from "./Parties";

type Me = { id: string; name: string; role: "ADMIN" | "MANAGER" | "CASHIER" };

const TABS = [
  { key: "dashboard", label: "Dashboard" },
  { key: "inventory", label: "Inventory" },
  { key: "purchasing", label: "Purchasing" },
  { key: "ledger", label: "Stock ledger" },
  { key: "sales", label: "Sales" },
  { key: "expenses", label: "Expenses" },
  { key: "shifts", label: "Shifts" },
  { key: "reports", label: "Reports" },
  { key: "parties", label: "Customers & suppliers" },
  { key: "settings", label: "Staff & settings" },
] as const;
type TabKey = (typeof TABS)[number]["key"];

export function BackOffice() {
  const [me, setMe] = useState<Me | null>(null);
  const [tab, setTab] = useState<TabKey>("dashboard");

  useEffect(() => {
    // Load the signed-in user and the business currency before any screen renders money.
    Promise.all([api<Me>("/api/v1/auth/me"), api<{ currencySymbol: string }>("/api/v1/business")])
      .then(([who, biz]) => {
        setDefaultCurrency(biz.currencySymbol);
        setMe(who);
      })
      .catch(() => setMe(null));
  }, []);

  if (!me) return <div className="p-8 text-slate-500">Loading…</div>;
  if (me.role === "CASHIER") {
    return (
      <div className="p-8">
        <p className="mb-3">The back office is for managers and admins.</p>
        <Link href="/app/pos" className="font-semibold text-[var(--brand)] underline">Go to the POS</Link>
      </div>
    );
  }

  const visible = TABS;

  return (
    <div className="flex min-h-screen flex-col">
      <header className="flex flex-wrap items-center justify-between gap-3 bg-[#0b2e4f] px-4 py-3 text-white">
        <div className="font-bold">Back office</div>
        <div className="flex items-center gap-3 text-sm">
          <span>{me.name} · {me.role.toLowerCase()}</span>
          <button
            onClick={async () => { await api("/api/v1/auth/logout", { body: {} }); window.location.href = "/login"; }}
            className="rounded bg-white/15 px-3 py-1.5"
          >Sign out</button>
        </div>
      </header>
      <nav className="flex gap-1 overflow-x-auto border-b border-slate-200 bg-white px-3">
        {visible.map((t) => (
          <button
            key={t.key}
            onClick={() => setTab(t.key)}
            className={`whitespace-nowrap border-b-2 px-3 py-3 text-sm font-medium ${tab === t.key ? "border-[var(--brand)] text-[var(--brand)]" : "border-transparent text-slate-500 hover:text-slate-800"}`}
          >{t.label}</button>
        ))}
      </nav>
      <main className="mx-auto w-full max-w-7xl flex-1 p-4 sm:p-6">
        {tab === "dashboard" && <Dashboard />}
        {tab === "inventory" && <Inventory role={me.role} />}
        {tab === "purchasing" && <Purchasing />}
        {tab === "ledger" && <Ledger />}
        {tab === "sales" && <SalesPanel role={me.role} />}
        {tab === "expenses" && <Expenses role={me.role} />}
        {tab === "shifts" && <ShiftsPanel />}
        {tab === "reports" && <ReportsPanel />}
        {tab === "parties" && <Parties />}
        {tab === "settings" && <StaffSettings role={me.role} />}
      </main>
    </div>
  );
}
