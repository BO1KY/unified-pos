import type { DocumentData } from "./DocumentView";

// Shapes returned by POST /api/v1/sales/[id]/invoice and the quote routes, reduced to what a document needs.
export type InvoiceResponse = {
  invoiceNumber: string | null;
  receiptNumber: string;
  invoicedAt: string | null;
  createdAt: string;
  subtotal: number;
  taxTotal: number;
  discountTotal: number;
  grandTotal: number;
  items: { productName: string; quantity: number; unitPrice: number; discountAmount: number; taxAmount: number; lineTotal: number }[];
  payments: { method: string; amountApplied: number }[];
  cashier: { name: string } | null;
  customer: { name: string; phone: string | null; email: string | null; taxId: string | null } | null;
  branch: { name: string; address: string | null; phone: string | null } | null;
};

export type QuoteResponse = {
  number: string;
  createdAt: string;
  notes: string | null;
  subtotal: number;
  taxTotal: number;
  discountTotal: number;
  grandTotal: number;
  lines: { productId: string; productName: string; quantity: number; unitPrice: number; discountAmount: number; taxAmount: number; lineTotal: number }[];
  customer: { name: string; phone: string | null } | null;
  createdBy: { name: string } | null;
};

export function invoiceToDocument(inv: InvoiceResponse, businessName: string, logoUrl: string | null, currency: string): DocumentData {
  return {
    kind: "INVOICE",
    number: inv.invoiceNumber ?? inv.receiptNumber,
    date: inv.invoicedAt ?? inv.createdAt,
    business: { name: businessName, logoUrl, branchName: inv.branch?.name, address: inv.branch?.address, phone: inv.branch?.phone },
    customer: inv.customer,
    cashierName: inv.cashier?.name ?? null,
    currency,
    lines: inv.items.map((i) => ({
      name: i.productName,
      quantity: i.quantity,
      unitPrice: i.unitPrice,
      discount: i.discountAmount,
      tax: i.taxAmount,
      lineTotal: i.lineTotal,
    })),
    subtotal: inv.subtotal,
    tax: inv.taxTotal,
    discount: inv.discountTotal,
    total: inv.grandTotal,
    payments: inv.payments.map((p) => ({ method: p.method, amount: p.amountApplied })),
  };
}

export function quoteToDocument(q: QuoteResponse, businessName: string, logoUrl: string | null, branchName: string | null, currency: string): DocumentData {
  return {
    kind: "QUOTE",
    number: q.number,
    date: q.createdAt,
    business: { name: businessName, logoUrl, branchName },
    customer: q.customer ? { name: q.customer.name, phone: q.customer.phone } : null,
    cashierName: q.createdBy?.name ?? null,
    currency,
    lines: q.lines.map((l) => ({
      name: l.productName,
      quantity: l.quantity,
      unitPrice: l.unitPrice,
      discount: l.discountAmount,
      tax: l.taxAmount,
      lineTotal: l.lineTotal,
    })),
    subtotal: q.subtotal,
    tax: q.taxTotal,
    discount: q.discountTotal,
    total: q.grandTotal,
    notes: q.notes,
  };
}
