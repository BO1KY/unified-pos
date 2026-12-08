"use client";

import { useEffect, useState } from "react";
import { api } from "../../lib/api-client";
import { Card, Stat, Table, money } from "./shared";

type Dash = {
  todayRevenue: number;
  todayRevenueExTax: number;
  todayGrossProfit: number;
  transactionCount: number;
  topProducts: { name: string; quantity: number }[];
  lowStock: { name: string; sku: string; quantity: number }[];
  shift: { status: string; openingFloat: number; openedAt: string } | null;
};

export function Dashboard() {
  const [d, setD] = useState<Dash | null>(null);
  const [err, setErr] = useState("");
  useEffect(() => {
    api<Dash>("/api/v1/dashboard").then(setD).catch((e) => setErr(e.message));
  }, []);
  if (err) return <p className="text-red-600">{err}</p>;
  if (!d) return <p className="text-slate-500">Loading…</p>;
  return (
    <div className="space-y-6">
      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <Stat label="Today's takings (incl. tax)" value={money(d.todayRevenue)} />
        <Stat label="Today's revenue (ex tax)" value={money(d.todayRevenueExTax)} />
        <Stat label="Today's gross profit" value={money(d.todayGrossProfit)} />
        <Stat label="Transactions" value={String(d.transactionCount)} />
        <Stat label="Register" value={d.shift ? "Shift open" : "No open shift"} />
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Top-selling products today">
          <Table head={["Product", "Units"]} rows={d.topProducts.map((p) => [p.name, p.quantity])} />
        </Card>
        <Card title="Low-stock alerts">
          <Table head={["Product", "SKU", "On hand"]} rows={d.lowStock.map((p) => [p.name, p.sku, <span key="q" className="font-semibold text-red-600">{p.quantity}</span>])} />
        </Card>
      </div>
    </div>
  );
}
