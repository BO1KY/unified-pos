"use client";

import { useEffect, useState } from "react";
import { api } from "../../lib/api-client";
import { Card, Stat, StatStrip, Table, money } from "./shared";

type Dash = {
  todayRevenue: number;
  todayRevenueExTax: number;
  todayGrossProfit: number | null;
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
  if (err) return <p className="text-danger">{err}</p>;
  if (!d) return <p className="text-muted">Loading…</p>;
  return (
    <div className="space-y-6">
      <div className="space-y-3">
        <p className="text-sm text-muted">Today · {d.shift ? "Shift open" : "No open shift"}</p>
        <StatStrip>
          <Stat label="Takings (incl. tax)" value={money(d.todayRevenue)} />
          <Stat label="Revenue (ex tax)" value={money(d.todayRevenueExTax)} />
          {d.todayGrossProfit !== null && <Stat label="Gross profit" value={money(d.todayGrossProfit)} />}
          <Stat label="Transactions" value={String(d.transactionCount)} />
        </StatStrip>
      </div>
      <div className="grid gap-6 lg:grid-cols-2">
        <Card title="Top-selling products today">
          <Table head={["Product", "Units"]} rows={d.topProducts.map((p) => [p.name, p.quantity])} />
        </Card>
        <Card title="Low-stock alerts">
          <Table head={["Product", "SKU", "On hand"]} rows={d.lowStock.map((p) => [p.name, p.sku, <span key="q" className="font-semibold text-danger">{p.quantity}</span>])} />
        </Card>
      </div>
    </div>
  );
}
