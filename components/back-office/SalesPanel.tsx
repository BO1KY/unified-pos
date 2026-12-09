"use client";

import { useEffect, useState } from "react";
import { api } from "../../lib/api-client";
import { Card, Table, input, btn, btnGhost, money, useAction, ymd } from "./shared";
import { Receipt, type ReceiptData } from "../pos/Receipt";
import { Modal } from "../pos/Modal";
import type { ReceiptFontKey } from "../../lib/fonts";
import { DocumentView, type DocumentData } from "../documents/DocumentView";
import { invoiceToDocument, type InvoiceResponse } from "../documents/mappers";

type SaleItemRow = {
  id: string; productName: string; quantity: number; refundedQty: number;
  unitPrice: number; lineTotal: number; taxAmount: number; discountAmount: number;
};
type SaleRow = {
  id: string; receiptNumber: string; createdAt: string; status: string; statusReason: string | null;
  subtotal: number; taxTotal: number; discountTotal: number; grandTotal: number; refundedTotal: number;
  changeGiven: number; paymentMethod: string;
  cashier: { name: string }; customer: { name: string } | null;
  items: SaleItemRow[]; payments: { method: string; amountApplied: number }[];
};
type SaleDetail = SaleRow & {
  invoiceNumber: string | null;
  refunds: { id: string; amount: number; method: string; reason: string | null; createdAt: string }[];
};
type Business = { name: string; currencySymbol: string; receiptHeader: string | null; receiptFooter: string | null; logoUrl: string | null; receiptFont: ReceiptFontKey; receiptPaperWidth: number; receiptAutoPrint: boolean };
type Role = "ADMIN" | "MANAGER" | "CASHIER";

const today = () => ymd(new Date());

export function SalesPanel({ role }: { role: Role }) {
  const [sales, setSales] = useState<SaleRow[]>([]);
  const [business, setBusiness] = useState<Business | null>(null);
  const [selected, setSelected] = useState<SaleDetail | null>(null);
  const [receipt, setReceipt] = useState<{ data: ReceiptData; note: string } | null>(null);
  const [doc, setDoc] = useState<DocumentData | null>(null);
  const [refundQty, setRefundQty] = useState<Record<string, number>>({});
  const [reason, setReason] = useState("");
  const [method, setMethod] = useState("CASH");
  const [from, setFrom] = useState(today());
  const [to, setTo] = useState(today());
  const [status, setStatus] = useState("");
  const [query, setQuery] = useState("");
  const { error, message, run } = useAction();
  const canRefund = role !== "CASHIER";
  const cur = business?.currencySymbol ?? "$";
  const fmt = (cents: number) => money(cents, cur);

  async function loadSales() {
    const q = new URLSearchParams({
      from: new Date(`${from}T00:00:00`).toISOString(),
      to: new Date(`${to}T23:59:59.999`).toISOString(),
    });
    setSales(await api<SaleRow[]>(`/api/v1/sales?${q}`));
  }

  async function refreshSelected(id: string) {
    setSelected(await api<SaleDetail>(`/api/v1/sales/${id}`));
    setRefundQty({});
    setMethod("CASH");
  }

  useEffect(() => {
    run(async () => {
      setBusiness(await api<Business>("/api/v1/business"));
      await loadSales();
    });
    // Load once on mount; the date filters use the Search button.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function open(id: string) {
    const ok = await run(() => refreshSelected(id));
    if (ok !== undefined) setReason("");
  }

  function reprint(s: SaleRow) {
    setReceipt({
      note: s.status === "COMPLETED" ? "" : `This receipt is ${s.status.toLowerCase()}${s.statusReason ? `: ${s.statusReason}` : ""}.`,
      data: {
        receiptNumber: s.receiptNumber,
        createdAt: s.createdAt,
        businessName: business?.name ?? "",
        logoUrl: business?.logoUrl ?? null,
        receiptFont: business?.receiptFont,
        paperWidth: business?.receiptPaperWidth === 58 ? 58 : 80,
        receiptHeader: business?.receiptHeader,
        receiptFooter: business?.receiptFooter,
        cashierName: s.cashier.name,
        customerName: s.customer?.name ?? null,
        currency: cur,
        items: s.items.map((i) => ({ name: i.productName, quantity: i.quantity, unitPrice: i.unitPrice, lineTotal: i.lineTotal })),
        subtotal: s.subtotal,
        tax: s.taxTotal,
        discount: s.discountTotal,
        total: s.grandTotal,
        payments: s.payments.map((p) => ({ method: p.method, amount: p.amountApplied })),
        change: s.changeGiven,
        refunded: s.refundedTotal,
      },
    });
  }

  async function refund() {
    if (!selected) return;
    const items = Object.entries(refundQty)
      .filter(([, q]) => q > 0)
      .map(([saleItemId, quantity]) => ({ saleItemId, quantity }));
    const done = await run(async () => {
      await api(`/api/v1/sales/${selected.id}/refund`, { body: { items, method, reason: reason.trim() } });
      await refreshSelected(selected.id);
      await loadSales();
      return true;
    }, "Refund recorded");
    if (done) setReason("");
  }

  async function voidSale() {
    if (!selected) return;
    if (!window.confirm(`Void receipt ${selected.receiptNumber}? Stock goes back on the shelf and the sale leaves takings.`)) return;
    const done = await run(async () => {
      await api(`/api/v1/sales/${selected.id}/void`, { body: { reason: reason.trim() } });
      await refreshSelected(selected.id);
      await loadSales();
      return true;
    }, "Sale voided");
    if (done) setReason("");
  }

  // The first print numbers the invoice (INV-...). Later prints show that same number.
  async function printInvoice() {
    if (!selected) return;
    const inv = await run(() => api<InvoiceResponse>(`/api/v1/sales/${selected.id}/invoice`, { method: "POST" }));
    if (!inv) return;
    setDoc(invoiceToDocument(inv, business?.name ?? "", business?.logoUrl ?? null, cur));
    // Re-read the sale so the invoice number shows on the card. Refund entries are kept.
    setSelected(await api<SaleDetail>(`/api/v1/sales/${selected.id}`));
  }

  const visible = sales.filter(
    (s) =>
      (!status || s.status === status) &&
      (!query || s.receiptNumber.toLowerCase().includes(query.toLowerCase())),
  );
  const refundable = !!selected && selected.status !== "VOIDED";
  const reasonOk = reason.trim().length >= 3;
  const hasRefundLines = Object.values(refundQty).some((q) => q > 0);

  return (
    <div className="grid gap-6 xl:grid-cols-5">
      <div className="xl:col-span-3">
        <Card title="Receipts">
          <div className="mb-4 grid gap-3 sm:grid-cols-5">
            <input type="date" value={from} onChange={(e) => setFrom(e.target.value)} className={input} aria-label="From" />
            <input type="date" value={to} onChange={(e) => setTo(e.target.value)} className={input} aria-label="To" />
            <select value={status} onChange={(e) => setStatus(e.target.value)} className={input} aria-label="Status">
              <option value="">All statuses</option>
              <option value="COMPLETED">Completed</option>
              <option value="REFUNDED">Refunded</option>
              <option value="VOIDED">Voided</option>
            </select>
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Receipt number" className={input} aria-label="Receipt number" />
            <button onClick={() => run(loadSales)} className={btn}>Search</button>
          </div>
          {error && <p role="alert" className="mb-3 text-sm text-red-600">{error}</p>}
          {message && <p role="status" className="mb-3 text-sm text-green-700">{message}</p>}
          <Table
            head={["Receipt", "When", "Cashier", "Customer", "Total", "Status", ""]}
            rows={visible.map((s) => [
              s.receiptNumber,
              new Date(s.createdAt).toLocaleString(),
              s.cashier.name,
              s.customer?.name ?? "—",
              fmt(s.grandTotal),
              s.status,
              <span key="actions" className="flex gap-2">
                <button onClick={() => reprint(s)} className={btnGhost}>Reprint</button>
                <button onClick={() => open(s.id)} className={btnGhost}>Open</button>
              </span>,
            ])}
          />
        </Card>
      </div>

      {selected && (
        <div className="xl:col-span-2">
          <Card title={`Receipt ${selected.receiptNumber}`}>
            <p className="mb-3 text-sm text-slate-600">
              Status: <strong>{selected.status}</strong>
              {selected.statusReason ? ` (${selected.statusReason})` : ""} · Refunded {fmt(selected.refundedTotal)} of {fmt(selected.grandTotal)}
            </p>
            {selected.invoiceNumber && <p className="mb-3 text-sm text-slate-600">Invoice: <strong>{selected.invoiceNumber}</strong></p>}
            {selected.status === "COMPLETED" && (
              <button onClick={printInvoice} className={`${btnGhost} mb-3`}>
                {selected.invoiceNumber ? "Print invoice" : "Create and print invoice"}
              </button>
            )}
            <Table
              head={["Item", "Sold", "Refunded", "Return now"]}
              rows={selected.items.map((i) => [
                i.productName,
                i.quantity,
                i.refundedQty,
                canRefund && refundable && i.quantity - i.refundedQty > 0 ? (
                  <input
                    type="number"
                    min={0}
                    max={i.quantity - i.refundedQty}
                    value={refundQty[i.id] ?? 0}
                    onChange={(e) =>
                      setRefundQty((r) => ({ ...r, [i.id]: Math.min(Number(e.target.value) || 0, i.quantity - i.refundedQty) }))
                    }
                    className="w-20 rounded border border-slate-300 px-2 py-1"
                    aria-label={`Return quantity for ${i.productName}`}
                  />
                ) : "—",
              ])}
            />
            {selected.refunds.length > 0 && (
              <div className="mt-4 text-sm">
                <div className="font-semibold">Refund history</div>
                <ul className="mt-1 space-y-1 text-slate-600">
                  {selected.refunds.map((r) => (
                    <li key={r.id}>
                      {new Date(r.createdAt).toLocaleString()} · {fmt(r.amount)} by {r.method.replace("_", " ").toLowerCase()}
                      {r.reason ? ` · ${r.reason}` : ""}
                    </li>
                  ))}
                </ul>
              </div>
            )}
            {canRefund && refundable && (
              <div className="mt-4 space-y-3">
                <div className="grid grid-cols-2 gap-3">
                  <select value={method} onChange={(e) => setMethod(e.target.value)} className={input} aria-label="Refund method">
                    <option value="CASH">Refund in cash</option>
                    <option value="CARD">Refund to card</option>
                    <option value="MOBILE_MONEY">Refund to mobile money</option>
                    {selected.customer && <option value="CREDIT">Refund to customer account</option>}
                  </select>
                  <input value={reason} onChange={(e) => setReason(e.target.value)} placeholder="Reason (min 3 characters)" className={input} aria-label="Reason" />
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <button onClick={refund} disabled={!reasonOk || !hasRefundLines} className={btn}>Process refund</button>
                  <button
                    onClick={voidSale}
                    disabled={!reasonOk || selected.status !== "COMPLETED"}
                    className="rounded-lg border border-red-300 px-4 py-2 text-sm font-semibold text-red-700 disabled:opacity-40"
                  >
                    Void sale
                  </button>
                </div>
                <p className="text-xs text-slate-500">
                  Refunds and voids need an open shift and are recorded against your login. A void is only possible in the sale&apos;s own shift and only before anything is refunded.
                </p>
              </div>
            )}
          </Card>
        </div>
      )}

      {receipt && (
        <Modal title="Reprint receipt" wide onClose={() => setReceipt(null)}>
          {receipt.note && <p className="mb-3 text-sm text-amber-700">{receipt.note}</p>}
          <div className="max-h-[60vh] overflow-y-auto">
            <Receipt r={receipt.data} />
          </div>
          <button onClick={() => window.print()} className={`${btn} mt-4 w-full`}>Print</button>
        </Modal>
      )}
      {doc && (
        <Modal title={doc.kind === "INVOICE" ? "Invoice" : "Quote"} wide onClose={() => setDoc(null)}>
          <div className="max-h-[65vh] overflow-y-auto"><DocumentView doc={doc} /></div>
          <button onClick={() => window.print()} className={`${btn} mt-4 w-full`}>Print</button>
        </Modal>
      )}
    </div>
  );
}
