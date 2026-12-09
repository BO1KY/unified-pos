"use client";

import { formatMoney } from "../../lib/money";

// A printable invoice or quote (A4 / letter). Printing uses the #print-area rule in globals.css.
export type DocumentLine = {
  name: string;
  quantity: number;
  unitPrice: number;
  discount: number;
  tax: number;
  lineTotal: number;
};

export type DocumentData = {
  kind: "INVOICE" | "QUOTE";
  number: string;
  date: string; // ISO timestamp
  business: { name: string; logoUrl?: string | null; branchName?: string | null; address?: string | null; phone?: string | null };
  customer?: { name: string; phone?: string | null; email?: string | null; taxId?: string | null } | null;
  cashierName?: string | null;
  currency: string;
  lines: DocumentLine[];
  subtotal: number;
  tax: number;
  discount: number;
  total: number;
  // Invoices only: how the sale was paid.
  payments?: { method: string; amount: number }[];
  notes?: string | null;
};

export function DocumentView({ doc }: { doc: DocumentData }) {
  const money = (cents: number) => formatMoney(cents, doc.currency);
  const title = doc.kind === "INVOICE" ? "Invoice" : "Quote";
  return (
    <div id="print-area" className="bg-white p-4 text-sm text-black">
      <div className="flex items-start justify-between gap-6">
        <div>
          {doc.business.logoUrl && <img src={doc.business.logoUrl} alt="" className="mb-2 max-h-16 max-w-[180px] object-contain" />}
          <div className="text-lg font-bold">{doc.business.name}</div>
          {doc.business.branchName && <div>{doc.business.branchName}</div>}
          {doc.business.address && <div className="whitespace-pre-line">{doc.business.address}</div>}
          {doc.business.phone && <div>{doc.business.phone}</div>}
        </div>
        <div className="text-right">
          <div className="text-xl font-bold uppercase">{title}</div>
          <div>No. {doc.number}</div>
          <div>{new Date(doc.date).toLocaleDateString()}</div>
          {doc.cashierName && <div>Served by {doc.cashierName}</div>}
        </div>
      </div>

      <div className="mt-6 rounded border border-slate-200 p-3">
        <div className="text-xs font-semibold uppercase text-slate-500">{doc.kind === "INVOICE" ? "Bill to" : "Prepared for"}</div>
        {doc.customer ? (
          <>
            <div className="font-semibold">{doc.customer.name}</div>
            {doc.customer.phone && <div>{doc.customer.phone}</div>}
            {doc.customer.email && <div>{doc.customer.email}</div>}
            {doc.customer.taxId && <div>Tax ID: {doc.customer.taxId}</div>}
          </>
        ) : (
          <div className="text-slate-500">Walk-in customer</div>
        )}
      </div>

      <table className="mt-6 w-full border-collapse text-left">
        <thead>
          <tr className="border-b-2 border-slate-800 text-xs uppercase">
            <th className="py-2">Item</th>
            <th className="py-2 text-right">Qty</th>
            <th className="py-2 text-right">Unit price</th>
            <th className="py-2 text-right">Discount</th>
            <th className="py-2 text-right">Tax</th>
            <th className="py-2 text-right">Total</th>
          </tr>
        </thead>
        <tbody>
          {doc.lines.map((l, idx) => (
            <tr key={idx} className="border-b border-slate-200 align-top">
              <td className="py-2">{l.name}</td>
              <td className="py-2 text-right">{l.quantity}</td>
              <td className="py-2 text-right">{money(l.unitPrice)}</td>
              <td className="py-2 text-right">{l.discount > 0 ? `-${money(l.discount)}` : "–"}</td>
              <td className="py-2 text-right">{money(l.tax)}</td>
              <td className="py-2 text-right">{money(l.lineTotal)}</td>
            </tr>
          ))}
        </tbody>
      </table>

      <div className="ml-auto mt-4 w-64 space-y-1">
        <Row label="Subtotal" value={money(doc.subtotal)} />
        {doc.discount > 0 && <Row label="Discount" value={`-${money(doc.discount)}`} />}
        <Row label="Tax" value={money(doc.tax)} />
        <div className="border-t-2 border-slate-800 pt-1 text-base font-bold">
          <Row label="Total" value={money(doc.total)} />
        </div>
      </div>

      {doc.payments && doc.payments.length > 0 && (
        <div className="mt-6">
          <div className="text-xs font-semibold uppercase text-slate-500">Paid</div>
          {doc.payments.map((p, idx) => (
            <Row key={idx} label={p.method.replace("_", " ")} value={money(p.amount)} />
          ))}
        </div>
      )}

      {doc.notes && (
        <div className="mt-6">
          <div className="text-xs font-semibold uppercase text-slate-500">Notes</div>
          <div className="whitespace-pre-line">{doc.notes}</div>
        </div>
      )}
    </div>
  );
}

function Row({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between">
      <span>{label}</span>
      <span>{value}</span>
    </div>
  );
}
