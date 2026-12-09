"use client";

import { useEffect, useRef, useState } from "react";
import JsBarcode from "jsbarcode";
import QRCode from "qrcode";
import { formatMoney } from "../../lib/money";
import { RECEIPT_FONTS, type ReceiptFontKey } from "../../lib/fonts";

export type ReceiptData = {
  receiptNumber: string;
  // Set once the sale is on the server, so the till can email the receipt. Offline sales have none yet.
  saleId?: string;
  createdAt: string;
  businessName: string;
  logoUrl?: string | null;
  receiptHeader?: string | null;
  receiptFooter?: string | null;
  branchName?: string;
  cashierName?: string;
  customerName?: string | null;
  currency: string;
  items: { name: string; quantity: number; unitPrice: number; lineTotal: number }[];
  subtotal: number;
  tax: number;
  discount: number;
  total: number;
  payments: { method: string; amount: number }[];
  change: number;
  refunded?: number;
  offline?: boolean;
  // Set from the admin's receipt settings. Defaults: monospace, 80 mm paper.
  receiptFont?: ReceiptFontKey;
  paperWidth?: 58 | 80;
};

// Thermal receipt. Printing uses the @media print rules in globals.css plus the
// @page size set below, so the paper width the admin chose is what the printer gets.
export function Receipt({ r }: { r: ReceiptData }) {
  const svgRef = useRef<SVGSVGElement>(null);
  const [qr, setQr] = useState<string | null>(null);
  const paper = r.paperWidth ?? 80;
  const font = RECEIPT_FONTS[r.receiptFont ?? "mono"].stack;
  const width = paper === 58 ? "48mm" : "72mm";

  useEffect(() => {
    if (svgRef.current) JsBarcode(svgRef.current, r.receiptNumber, { format: "CODE128", height: 40, width: 1.2, displayValue: false, margin: 0 });
    QRCode.toDataURL(r.receiptNumber, { margin: 0, width: 110 }).then(setQr).catch(() => setQr(null));
  }, [r.receiptNumber]);

  return (
    <>
      <style>{`@page { size: ${paper}mm auto; margin: 4mm; }`}</style>
      <div id="receipt" className="mx-auto bg-white p-2 text-[11px] text-black" style={{ width, fontFamily: font }}>
        <div className="text-center">
          {r.logoUrl && <img src={r.logoUrl} alt="" className="mx-auto mb-1 max-h-14 max-w-[40mm] object-contain" />}
          <div className="text-sm font-bold">{r.businessName}</div>
          {r.branchName && <div>{r.branchName}</div>}
          {r.receiptHeader && <div className="mt-1">{r.receiptHeader}</div>}
        </div>
        <div className="my-2 border-t border-dashed border-black" />
        <div>Receipt: {r.receiptNumber}{r.offline ? " (offline)" : ""}</div>
        <div>{new Date(r.createdAt).toLocaleString()}</div>
        {r.cashierName && <div>Cashier: {r.cashierName}</div>}
        {r.customerName && <div>Customer: {r.customerName}</div>}
        <div className="my-2 border-t border-dashed border-black" />
        {r.items.map((i, idx) => (
          <div key={idx} className="mb-1">
            <div>{i.name}</div>
            <div className="flex justify-between">
              <span>{i.quantity} x {formatMoney(i.unitPrice, r.currency)}</span>
              <span>{formatMoney(i.lineTotal, r.currency)}</span>
            </div>
          </div>
        ))}
        <div className="my-2 border-t border-dashed border-black" />
        <Row label="Subtotal" value={formatMoney(r.subtotal, r.currency)} />
        {r.discount > 0 && <Row label="Discount" value={`-${formatMoney(r.discount, r.currency)}`} />}
        <Row label="Tax" value={formatMoney(r.tax, r.currency)} />
        <div className="font-bold"><Row label="TOTAL" value={formatMoney(r.total, r.currency)} /></div>
        <div className="my-2 border-t border-dashed border-black" />
        {r.payments.map((p, idx) => <Row key={idx} label={p.method.replace("_", " ")} value={formatMoney(p.amount, r.currency)} />)}
        {r.change > 0 && <Row label="Change" value={formatMoney(r.change, r.currency)} />}
        {!!r.refunded && r.refunded > 0 && <Row label="Refunded" value={`-${formatMoney(r.refunded, r.currency)}`} />}
        <div className="my-3 flex justify-center"><svg ref={svgRef} /></div>
        {qr && <div className="flex justify-center"><img src={qr} alt="" width={110} height={110} /></div>}
        {r.receiptFooter && <div className="mt-2 text-center">{r.receiptFooter}</div>}
      </div>
    </>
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
