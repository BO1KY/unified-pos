"use client";

import { useEffect, useState } from "react";
import { api } from "../../lib/api-client";
import { downloadFile, toCsv } from "../../lib/csv";
import { Card, Stat, Table, input, btn, btnGhost, money, useAction, ymd } from "./shared";

type Totals = {
  transactions: number; discounts: number; refunds: number; revenueExTax: number;
  tax: number; takings: number; cost: number; grossProfit: number; marginPct: number;
};
type Line = { name: string; quantity: number; revenue: number; cost: number; profit: number; marginPct: number };
type DayLine = { date: string; transactions: number; revenue: number; tax: number; cost: number; profit: number; marginPct: number };
type Report = {
  totals: Totals;
  byDay: DayLine[];
  products: Line[];
  categories: Line[];
  taxByRate: { rate: number; taxableRevenue: number; tax: number }[];
  paymentMethods: { method: string; amount: number }[];
  cashiers: { name: string; transactions: number; takings: number }[];
};
type Business = { name: string; currencySymbol: string };
type Tx = {
  receiptNumber: string; createdAt: string; branch: string; cashier: string; customer: string; items: number;
  subtotal: number; tax: number; discount: number; total: number; refunded: number; paymentMethod: string; status: string;
};
type Preset = "today" | "yesterday" | "week" | "month" | "custom";

const PRESETS: { key: Preset; label: string }[] = [
  { key: "today", label: "Today" },
  { key: "yesterday", label: "Yesterday" },
  { key: "week", label: "Last 7 days" },
  { key: "month", label: "This month" },
  { key: "custom", label: "Custom" },
];

const METHOD_LABEL: Record<string, string> = { CASH: "Cash", CARD: "Card", MOBILE_MONEY: "Mobile money", CREDIT: "Customer account" };

// Local-calendar date ranges, sent to the API as UTC instants covering the whole days.
function presetRange(p: Exclude<Preset, "custom">): [string, string] {
  const now = new Date();
  const shift = (days: number) => {
    const d = new Date(now);
    d.setDate(d.getDate() + days);
    return ymd(d);
  };
  switch (p) {
    case "today": return [ymd(now), ymd(now)];
    case "yesterday": return [shift(-1), shift(-1)];
    case "week": return [shift(-6), ymd(now)];
    case "month": return [ymd(new Date(now.getFullYear(), now.getMonth(), 1)), ymd(now)];
  }
}

const rangeParams = (from: string, to: string) =>
  new URLSearchParams({
    from: new Date(`${from}T00:00:00`).toISOString(),
    to: new Date(`${to}T23:59:59.999`).toISOString(),
  });
const dec = (cents: number) => (cents / 100).toFixed(2);

export function ReportsPanel() {
  const [preset, setPreset] = useState<Preset>("today");
  const [from, setFrom] = useState(() => ymd(new Date()));
  const [to, setTo] = useState(() => ymd(new Date()));
  const [report, setReport] = useState<Report | null>(null);
  const [business, setBusiness] = useState<Business | null>(null);
  const { error, message, run } = useAction();
  const cur = business?.currencySymbol ?? "$";
  const fmt = (cents: number) => money(cents, cur);

  async function runFor(f: string, t: string) {
    const data = await run(() => api<Report>(`/api/v1/reports/summary?${rangeParams(f, t)}`));
    if (data) setReport(data);
  }

  useEffect(() => {
    run(async () => setBusiness(await api<Business>("/api/v1/business")));
    runFor(from, to);
    // Run once on mount with today's range; later runs come from the presets or the Run button.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  function choose(p: Preset) {
    setPreset(p);
    if (p === "custom") return;
    const [f, t] = presetRange(p);
    setFrom(f);
    setTo(t);
    runFor(f, t);
  }

  async function exportTransactions() {
    await run(async () => {
      const rows = await api<Tx[]>(`/api/v1/reports/transactions?${rangeParams(from, to)}`);
      downloadFile(
        `transactions-${from}-to-${to}.csv`,
        toCsv(
          rows.map((t) => ({
            receipt: t.receiptNumber,
            date: new Date(t.createdAt).toISOString(),
            branch: t.branch,
            cashier: t.cashier,
            customer: t.customer,
            items: t.items,
            subtotal: dec(t.subtotal),
            discount: dec(t.discount),
            tax: dec(t.tax),
            total: dec(t.total),
            refunded: dec(t.refunded),
            payment: t.paymentMethod,
            status: t.status,
          })),
        ),
      );
    }, "Transactions exported");
  }

  function exportProducts() {
    if (!report) return;
    downloadFile(
      `products-${from}-to-${to}.csv`,
      toCsv(
        report.products.map((p) => ({
          product: p.name,
          units: p.quantity,
          revenue: dec(p.revenue),
          cost: dec(p.cost),
          profit: dec(p.profit),
          margin_pct: p.marginPct,
        })),
      ),
    );
  }

  async function exportPdf() {
    if (!report) return;
    const { jsPDF } = await import("jspdf");
    const autoTable = (await import("jspdf-autotable")).default;
    const t = report.totals;
    const doc = new jsPDF();
    doc.setFontSize(14);
    doc.text(`${business?.name ?? "Sales report"}: ${from} to ${to}`, 14, 16);
    doc.setFontSize(10);
    doc.text(`Transactions ${t.transactions}   Revenue ex tax ${fmt(t.revenueExTax)}   Tax ${fmt(t.tax)}   Takings ${fmt(t.takings)}`, 14, 23);
    doc.text(`Refunds ${fmt(t.refunds)}   Discounts ${fmt(t.discounts)}   Cost ${fmt(t.cost)}   Gross profit ${fmt(t.grossProfit)} (${t.marginPct}%)`, 14, 29);

    const tables: { title: string; head: string[]; body: (string | number)[][] }[] = [
      {
        title: "By day",
        head: ["Date", "Sales", "Revenue", "Tax", "Cost", "Profit", "Margin %"],
        body: report.byDay.map((d) => [d.date, d.transactions, fmt(d.revenue), fmt(d.tax), fmt(d.cost), fmt(d.profit), d.marginPct]),
      },
      {
        title: "Products",
        head: ["Product", "Units", "Revenue", "Cost", "Profit", "Margin %"],
        body: report.products.map((p) => [p.name, p.quantity, fmt(p.revenue), fmt(p.cost), fmt(p.profit), p.marginPct]),
      },
      {
        title: "Categories",
        head: ["Category", "Units", "Revenue", "Cost", "Profit", "Margin %"],
        body: report.categories.map((c) => [c.name, c.quantity, fmt(c.revenue), fmt(c.cost), fmt(c.profit), c.marginPct]),
      },
      {
        title: "Tax by rate",
        head: ["Rate", "Taxable revenue", "Tax"],
        body: report.taxByRate.map((r) => [`${r.rate}%`, fmt(r.taxableRevenue), fmt(r.tax)]),
      },
      {
        title: "Payments taken (before refunds)",
        head: ["Method", "Amount"],
        body: report.paymentMethods.map((m) => [METHOD_LABEL[m.method] ?? m.method, fmt(m.amount)]),
      },
      {
        title: "Cashiers",
        head: ["Cashier", "Sales", "Takings"],
        body: report.cashiers.map((c) => [c.name, c.transactions, fmt(c.takings)]),
      },
    ];

    let y = 36;
    for (const tb of tables) {
      if (y > 250) {
        doc.addPage();
        y = 14;
      }
      doc.setFontSize(11);
      doc.text(tb.title, 14, y);
      autoTable(doc, { startY: y + 3, head: [tb.head], body: tb.body, styles: { fontSize: 9 } });
      const last = (doc as unknown as { lastAutoTable?: { finalY: number } }).lastAutoTable;
      y = (last?.finalY ?? y) + 12;
    }
    doc.save(`sales-report-${from}-to-${to}.pdf`);
  }

  const t = report?.totals;

  return (
    <div className="space-y-6">
      <Card title="Period">
        <div className="flex flex-wrap gap-2">
          {PRESETS.map((p) => (
            <button key={p.key} onClick={() => choose(p.key)} className={preset === p.key ? btn : btnGhost}>
              {p.label}
            </button>
          ))}
        </div>
        <div className="mt-4 flex flex-wrap items-end gap-3">
          <label className="text-sm">
            From
            <input type="date" value={from} onChange={(e) => { setFrom(e.target.value); setPreset("custom"); }} className={`${input} mt-1`} />
          </label>
          <label className="text-sm">
            To
            <input type="date" value={to} onChange={(e) => { setTo(e.target.value); setPreset("custom"); }} className={`${input} mt-1`} />
          </label>
          <button onClick={() => runFor(from, to)} className={btn}>Run report</button>
          <button onClick={exportProducts} disabled={!report} className={btnGhost}>Products CSV</button>
          <button onClick={exportTransactions} className={btnGhost}>Transactions CSV</button>
          <button onClick={exportPdf} disabled={!report} className={btnGhost}>PDF</button>
        </div>
        {error && <p role="alert" className="mt-3 text-sm text-red-600">{error}</p>}
        {message && <p role="status" className="mt-3 text-sm text-green-700">{message}</p>}
      </Card>

      {report && t && (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Stat label="Revenue (ex tax)" value={fmt(t.revenueExTax)} />
            <Stat label="Tax collected" value={fmt(t.tax)} />
            <Stat label="Takings after refunds" value={fmt(t.takings)} />
            <Stat label="Gross profit" value={`${fmt(t.grossProfit)} · ${t.marginPct}%`} tone={t.grossProfit < 0 ? "bad" : undefined} />
          </div>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Stat label="Transactions" value={String(t.transactions)} />
            <Stat label="Refunds" value={fmt(t.refunds)} />
            <Stat label="Discounts given" value={fmt(t.discounts)} />
            <Stat label="Cost of goods sold" value={fmt(t.cost)} />
          </div>
          <p className="text-xs text-slate-500">
            Revenue is net of tax and after refunds: refunded units come out of revenue, tax and cost in proportion.
            Gross profit is revenue minus the cost price recorded at the time of each sale. Payments are shown before refunds.
          </p>

          <div className="grid gap-6 xl:grid-cols-2">
            <Card title="By day">
              <Table
                head={["Date", "Sales", "Revenue", "Tax", "Cost", "Profit", "Margin"]}
                rows={report.byDay.map((d) => [d.date, d.transactions, fmt(d.revenue), fmt(d.tax), fmt(d.cost), fmt(d.profit), `${d.marginPct}%`])}
              />
            </Card>
            <Card title="Products">
              <Table
                head={["Product", "Units", "Revenue", "Cost", "Profit", "Margin"]}
                rows={report.products.map((p) => [p.name, p.quantity, fmt(p.revenue), fmt(p.cost), fmt(p.profit), `${p.marginPct}%`])}
              />
            </Card>
            <Card title="Categories">
              <Table
                head={["Category", "Units", "Revenue", "Cost", "Profit", "Margin"]}
                rows={report.categories.map((c) => [c.name, c.quantity, fmt(c.revenue), fmt(c.cost), fmt(c.profit), `${c.marginPct}%`])}
              />
            </Card>
            <Card title="Tax by rate">
              <Table
                head={["Rate", "Taxable revenue", "Tax"]}
                rows={report.taxByRate.map((r) => [`${r.rate}%`, fmt(r.taxableRevenue), fmt(r.tax)])}
              />
            </Card>
            <Card title="Payments taken (before refunds)">
              <Table
                head={["Method", "Amount"]}
                rows={report.paymentMethods.map((m) => [METHOD_LABEL[m.method] ?? m.method, fmt(m.amount)])}
              />
            </Card>
            <Card title="Cashiers">
              <Table
                head={["Cashier", "Sales", "Takings"]}
                rows={report.cashiers.map((c) => [c.name, c.transactions, fmt(c.takings)])}
              />
            </Card>
          </div>
        </>
      )}
    </div>
  );
}

type ShiftRow = {
  id: string; status: string; openedAt: string; closedAt: string | null; openingFloat: number;
  expectedCash: number | null; actualCash: number | null; variance: number | null;
};

type ZReport = {
  openedAt: string; closedAt: string | null; openingFloat: number;
  sales: { count: number; voided: number; grossTotal: number; taxTotal: number };
  paymentsByMethod: Record<string, number>;
  refunds: { count: number; total: number };
  cashMovements: {
    paidIn: number; paidOut: number;
    items: { id: string; kind: "PAID_IN" | "PAID_OUT"; amount: number; reason: string; createdAt: string }[];
  };
  expectedCash: number; actualCash: number | null; variance: number | null;
};

export function ShiftsPanel() {
  const [shifts, setShifts] = useState<ShiftRow[]>([]);
  const [z, setZ] = useState<ZReport | null>(null);
  const { error, run } = useAction();
  useEffect(() => {
    run(async () => setShifts(await api<ShiftRow[]>("/api/v1/shifts")));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function openZ(id: string) {
    setZ(null);
    await run(async () => setZ(await api<ZReport>(`/api/v1/shifts/${id}/z-report`)));
  }

  return (
    <>
      <Card title="Shift cash-up history">
        {error && <p role="alert" className="mb-3 text-sm text-red-600">{error}</p>}
        <Table
          head={["Opened", "Closed", "Float", "Expected", "Counted", "Variance", "Report"]}
          rows={shifts.map((s) => [
            new Date(s.openedAt).toLocaleString(),
            s.closedAt ? new Date(s.closedAt).toLocaleString() : <span key="open" className="font-semibold text-green-700">Open</span>,
            money(s.openingFloat),
            money(s.expectedCash),
            money(s.actualCash),
            s.variance === null ? "—" : <span key="variance" className={s.variance === 0 ? "" : "font-semibold text-red-600"}>{money(s.variance)}</span>,
            s.closedAt ? <button key="z" className={btnGhost} onClick={() => openZ(s.id)}>Z report</button> : "—",
          ])}
        />
      </Card>
      {z && (
        <Card title={`Z report, opened ${new Date(z.openedAt).toLocaleString()}`}>
          <ZReportView z={z} />
        </Card>
      )}
    </>
  );
}

function ZReportView({ z }: { z: ZReport }) {
  const lines: [string, string][] = [
    ["Opening float", money(z.openingFloat)],
    ["Sales", `${z.sales.count} for ${money(z.sales.grossTotal)}${z.sales.voided ? `, ${z.sales.voided} voided` : ""}`],
    ["Tax included", money(z.sales.taxTotal)],
    ...Object.entries(z.paymentsByMethod)
      .filter(([, v]) => v !== 0)
      .map(([m, v]): [string, string] => [`${m.toLowerCase().replace("_", " ")} takings`, money(v)]),
    ["Refunds", `${z.refunds.count} for ${money(z.refunds.total)}`],
    ["Paid in", money(z.cashMovements.paidIn)],
    ["Paid out", money(z.cashMovements.paidOut)],
    ["Expected cash", money(z.expectedCash)],
    ["Counted", money(z.actualCash)],
    ["Variance", z.variance === null ? "—" : money(z.variance)],
  ];
  return (
    <>
      <dl className="grid gap-1 text-sm sm:grid-cols-2">
        {lines.map(([k, v]) => (
          <div key={k} className="flex justify-between gap-4 border-b border-slate-100 py-1">
            <dt className="text-slate-600">{k}</dt>
            <dd className="font-medium">{v}</dd>
          </div>
        ))}
      </dl>
      {z.cashMovements.items.length > 0 && (
        <div className="mt-4">
          <p className="mb-1 text-xs font-semibold uppercase tracking-wide text-slate-500">Cash in and out</p>
          <Table
            head={["Time", "Kind", "Reason", "Amount"]}
            rows={z.cashMovements.items.map((m) => [
              new Date(m.createdAt).toLocaleTimeString(),
              m.kind === "PAID_OUT" ? "Paid out" : "Paid in",
              m.reason,
              money(m.amount),
            ])}
          />
        </div>
      )}
    </>
  );
}
