import { formatMoney } from "./money";

// Plain-text receipt for email. It shows the same totals the till shows, and never recalculates them.

type SaleForEmail = {
  receiptNumber: string;
  createdAt: Date;
  status: string;
  taxTotal: number;
  grandTotal: number;
  changeGiven: number;
  branch: { name: string };
  items: { productName: string; quantity: number; lineTotal: number }[];
  payments: { method: string; amountApplied: number }[];
};

type BusinessForEmail = {
  name: string;
  currencySymbol: string;
  timezone: string;
  receiptHeader: string | null;
  receiptFooter: string | null;
  address: string | null;
  phone: string | null;
};

function whenText(date: Date, timezone: string) {
  try {
    return new Intl.DateTimeFormat("en-GB", { timeZone: timezone, dateStyle: "medium", timeStyle: "short" }).format(date);
  } catch {
    return date.toISOString();
  }
}

const methodLabel = (m: string) => m.charAt(0) + m.slice(1).toLowerCase();

export function buildReceiptEmail(business: BusinessForEmail, sale: SaleForEmail) {
  const money = (cents: number) => formatMoney(cents, business.currencySymbol);
  const lines = [
    business.receiptHeader ?? business.name,
    sale.branch.name,
    ...(business.address ? [business.address] : []),
    "",
    `Receipt ${sale.receiptNumber}`,
    whenText(sale.createdAt, business.timezone),
    ...(sale.status !== "COMPLETED" ? [`Status: ${methodLabel(sale.status)}`] : []),
    "",
    ...sale.items.map((i) => `${i.quantity} x ${i.productName}  ${money(i.lineTotal)}`),
    "",
    `Total  ${money(sale.grandTotal)}`,
    `Includes tax  ${money(sale.taxTotal)}`,
    "",
    ...sale.payments.map((p) => `${methodLabel(p.method)}  ${money(p.amountApplied)}`),
    ...(sale.changeGiven > 0 ? [`Change  ${money(sale.changeGiven)}`] : []),
    "",
    business.receiptFooter ?? "Thank you for your custom.",
    ...(business.phone ? [business.phone] : []),
  ];
  return {
    subject: `Your receipt ${sale.receiptNumber} from ${business.name}`,
    text: lines.join("\n"),
  };
}
