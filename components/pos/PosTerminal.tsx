"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useLiveQuery } from "dexie-react-hooks";
import { api, ApiClientError, NetworkError } from "../../lib/api-client";
import { getDb, type CachedProduct } from "../../lib/offline/db";
import { flushQueue } from "../../lib/offline/sync";
import { useConnection } from "../../lib/offline/use-connection";
import {
  refreshReceiptBlock, refreshPinRoster, cachedPinRoster, takeOfflineReceiptNumber, findCashierByPin,
  getOfflineCashier, setOfflineCashier, type OfflineCashier,
} from "../../lib/offline/till";
import { formatMoney } from "../../lib/money";
import { computeTotals, applyPayments, saleItems, type CartLine, type CustomerDiscount } from "./totals";
import { PaymentModal, type PaymentLine } from "./PaymentModal";
import { DiscountModal } from "./DiscountModal";
import { OpenShiftModal, CloseShiftModal, CashMovementModal, XReportModal } from "./ShiftModals";
import { Modal } from "./Modal";
import { Receipt, type ReceiptData } from "./Receipt";
import { EmailReceipt } from "./EmailReceipt";
import { BRAND_FONTS, type BrandFontKey, type ReceiptFontKey } from "../../lib/fonts";
import { DocumentView, type DocumentData } from "../documents/DocumentView";
import { BarcodeScanner, CameraScanButton, useCameraButton } from "../scanner/BarcodeScanner";
import { invoiceToDocument, quoteToDocument, type InvoiceResponse, type QuoteResponse } from "../documents/mappers";

type Shift = { id: string; openingFloat: number };
type Me = { id: string; name: string; role: "ADMIN" | "MANAGER" | "CASHIER" };
type Business = {
  name: string; currencySymbol: string; receiptHeader: string | null; receiptFooter: string | null;
  branches: { name: string }[]; logoUrl: string | null; brandFont: BrandFontKey; receiptFont: ReceiptFontKey;
  receiptPaperWidth: number; receiptAutoPrint: boolean;
};
type Customer = {
  id: string; name: string; creditLimit: number; creditBalance: number;
  discountKind: "PERCENT" | "FIXED" | null; discountValue: number;
};
// A cart parked on the server (POST /api/v1/held-sales). Prices are read again when it is recalled.
type HeldCart = {
  id: string;
  label: string | null;
  createdAt: string;
  createdBy: { name: string } | null;
  payload: {
    items: { productId: string; quantity: number; discount: number; discountPercent: number }[];
    cartDiscount: number; cartDiscountPercent: number; customerId: string | null;
  };
};
type QuoteRow = QuoteResponse & { id: string; status: "OPEN" | "CONVERTED" | "CANCELLED"; customerId: string | null };
type LoadedQuote = { id: string; number: string };
type ModalName = "pay" | "shift" | "close" | "discount" | "linediscount" | "switch" | "held" | "cash" | "xreport" | "quote" | "quotes";

export function PosTerminal() {
  const db = getDb();
  const { online, recheck } = useConnection();
  const queued = useLiveQuery(() => db.queue.count(), [], 0);
  const failed = useLiveQuery(() => db.queue.where("status").equals("failed").count(), [], 0);

  const [products, setProducts] = useState<CachedProduct[]>([]);
  const [shift, setShift] = useState<Shift | null>(null);
  const [me, setMe] = useState<Me | null>(null);
  const [business, setBusiness] = useState<Business | null>(null);
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [lines, setLines] = useState<CartLine[]>([]);
  const [cartDiscount, setCartDiscount] = useState(0);
  const [cartDiscountPercent, setCartDiscountPercent] = useState(0);
  // The customer on the order. Sets the customer's default discount and is the account for credit.
  const [customerId, setCustomerId] = useState("");
  // The line whose discount is being set in the line discount modal.
  const [lineDiscountId, setLineDiscountId] = useState<string | null>(null);
  const [held, setHeld] = useState<HeldCart[]>([]);
  const [quotes, setQuotes] = useState<QuoteRow[]>([]);
  // Set while a quote is in the cart. The server sells a quote as offered, so the cart cannot be edited then.
  const [loadedQuote, setLoadedQuote] = useState<LoadedQuote | null>(null);
  const [quoteNotes, setQuoteNotes] = useState("");
  // A printable invoice or quote, shown in its own modal.
  const [doc, setDoc] = useState<DocumentData | null>(null);
  const [query, setQuery] = useState("");
  const [modal, setModal] = useState<null | ModalName>(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [receipt, setReceipt] = useState<ReceiptData | null>(null);
  const [pin, setPin] = useState("");
  // Cashier switched to while offline (by PIN, on this till). Null while online.
  const [offlineCashier, setOfflineCashierState] = useState<OfflineCashier | null>(null);
  const [offlineSwitchReady, setOfflineSwitchReady] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  const [scanOpen, setScanOpen] = useState(false);
  const cameraButton = useCameraButton();

  const flash = useCallback((kind: "ok" | "err", text: string) => {
    setNotice({ kind, text });
    setTimeout(() => setNotice(null), 3500);
  }, []);

  // Held carts live on the server, so any till can pick them up. They are reloaded while online only.
  const refreshHeld = useCallback(async () => {
    setHeld(await api<HeldCart[]>("/api/v1/held-sales"));
  }, []);

  // Load reference data. Online: fetch and cache to IndexedDB. Offline: read the cache.
  const loadReference = useCallback(async () => {
    try {
      const [prods, sh, who, biz] = await Promise.all([
        api<CachedProduct[]>("/api/v1/products"),
        api<Shift | null>("/api/v1/shifts/current"),
        api<Me>("/api/v1/auth/me"),
        api<Business>("/api/v1/business"),
      ]);
      await db.transaction("rw", db.products, db.meta, async () => {
        await db.products.clear();
        await db.products.bulkPut(prods.map((p) => ({ ...p, sellingPrice: p.sellingPrice, taxRate: Number(p.taxRate) })));
        await db.meta.put({ key: "shift", value: sh });
        await db.meta.put({ key: "me", value: who });
        await db.meta.put({ key: "business", value: biz });
      });
      setProducts(prods);
      setShift(sh);
      setMe(who);
      setBusiness(biz);
      // Top up the offline receipt block and the PIN roster while online.
      await refreshReceiptBlock().catch(() => null);
      const roster = await refreshPinRoster().catch(() => null);
      setOfflineSwitchReady(Boolean(roster?.enabled && roster.cashiers.length > 0));
      // Back online, sales are recorded under the signed-in cashier until someone switches with a PIN.
      await setOfflineCashier(null);
      setOfflineCashierState(null);
      // Every role needs the customer list: cashiers take credit sales too.
      const freshCustomers = await api<Customer[]>("/api/v1/customers").catch(() => null);
      if (freshCustomers) {
        setCustomers(freshCustomers);
        await db.meta.put({ key: "customers", value: freshCustomers });
      } else {
        setCustomers(((await db.meta.get("customers"))?.value as Customer[] | undefined) ?? []);
      }
      await refreshHeld().catch(() => null);
    } catch (err) {
      if (!(err instanceof NetworkError) && !(err instanceof ApiClientError)) throw err;
      setProducts(await db.products.toArray());
      setCustomers(((await db.meta.get("customers"))?.value as Customer[] | undefined) ?? []);
      setShift(((await db.meta.get("shift"))?.value as Shift | null) ?? null);
      setMe(((await db.meta.get("me"))?.value as Me | null) ?? null);
      setBusiness(((await db.meta.get("business"))?.value as Business | null) ?? null);
      const cachedRoster = await cachedPinRoster();
      setOfflineSwitchReady(Boolean(cachedRoster?.enabled && cachedRoster.cashiers.length > 0));
      setOfflineCashierState(await getOfflineCashier());
    }
  }, [db, refreshHeld]);

  // Initial load, plus a reload and queue flush each time the connection comes back.
  useEffect(() => {
    loadReference();
    if ("serviceWorker" in navigator) navigator.serviceWorker.register("/sw.js").catch(() => {});
  }, [loadReference]);

  useEffect(() => {
    if (!online) return;
    (async () => {
      const result = await flushQueue().catch(() => null);
      if (result && result.synced > 0) flash("ok", `Synced ${result.synced} offline sale(s)`);
      if (result && result.failed > 0) flash("err", `${result.failed} offline sale(s) were refused. Review in back office.`);
      await loadReference();
    })();
  }, [online, loadReference, flash]);

  // Barcode scanner input arrives as keystrokes ending in Enter. F-keys drive the rest.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (modal) return;
      if (e.key === "F2") { e.preventDefault(); searchRef.current?.focus(); }
      if (e.key === "F4") {
        e.preventDefault();
        if (loadedQuote) flash("err", "A quote is sold at its quoted prices, so no discount can be added");
        else setModal("discount");
      }
      if (e.key === "F8") { e.preventDefault(); holdCart(); }
      if (e.key === "F12") { e.preventDefault(); startPay(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });

  useEffect(() => { if (!modal) searchRef.current?.focus(); }, [modal]);

  const filtered = useMemo(() => {
    const q = query.trim().toLowerCase();
    if (!q) return products.slice(0, 60);
    return products.filter((p) => p.name.toLowerCase().includes(q) || p.sku.toLowerCase().includes(q) || p.barcode === query.trim()).slice(0, 60);
  }, [products, query]);

  function addProduct(p: CachedProduct) {
    if (loadedQuote) return flash("err", "Clear the quote before adding items");
    setLines((prev) => {
      const idx = prev.findIndex((l) => l.productId === p.id);
      if (idx >= 0) return prev.map((l, i) => (i === idx ? { ...l, quantity: l.quantity + 1 } : l));
      return [...prev, {
        productId: p.id, sku: p.sku, name: p.name, unitPrice: p.sellingPrice, taxRate: Number(p.taxRate),
        quantity: 1, discount: 0, discountPercent: 0,
      }];
    });
    setQuery("");
  }

  // A code read by the camera is matched exactly: barcode first, then SKU. A typed search keeps the
  // fuller match (name or SKU, or the only result).
  function onSearchEnter(scanned?: string) {
    if (scanned !== undefined) {
      const code = scanned.trim();
      if (!code) return;
      const match = products.find((p) => p.barcode === code) ?? products.find((p) => p.sku === code);
      if (match) addProduct(match);
      else flash("err", `No product has the barcode ${code}`);
      return;
    }
    const q = query.trim();
    if (!q) return;
    const byBarcode = products.find((p) => p.barcode === q);
    const match = byBarcode ?? (filtered.length === 1 ? filtered[0] : undefined);
    if (match) addProduct(match);
    else flash("err", "No matching product");
  }

  function setQty(productId: string, qty: number) {
    if (loadedQuote) return;
    setLines((prev) => (qty <= 0 ? prev.filter((l) => l.productId !== productId) : prev.map((l) => (l.productId === productId ? { ...l, quantity: qty } : l))));
  }

  function openLineDiscount(productId: string) {
    if (loadedQuote) return flash("err", "A quote is sold at its quoted prices, so no discount can be changed");
    setLineDiscountId(productId);
    setModal("linediscount");
  }

  function clearOrder() {
    setLines([]);
    setCartDiscount(0);
    setCartDiscountPercent(0);
    setCustomerId("");
    setLoadedQuote(null);
  }

  const customer = useMemo(() => customers.find((c) => c.id === customerId) ?? null, [customers, customerId]);
  // A loaded quote is sold at the prices it was offered at, so no customer default is added to it.
  const pricingCustomer = useMemo<CustomerDiscount>(
    () => (loadedQuote || !customer?.discountKind ? null : { kind: customer.discountKind, value: customer.discountValue }),
    [customer, loadedQuote],
  );
  const lineTarget = lines.find((l) => l.productId === lineDiscountId);
  const totals = useMemo(
    () => computeTotals(lines, { cartDiscount, cartDiscountPercent }, pricingCustomer),
    [lines, cartDiscount, cartDiscountPercent, pricingCustomer],
  );

  async function holdCart() {
    if (lines.length === 0) return;
    if (!online) return flash("err", "Holding a cart needs a connection");
    if (loadedQuote) return flash("err", "Clear the quote before holding this order");
    try {
      await api("/api/v1/held-sales", {
        body: {
          items: lines.map((l) => ({ productId: l.productId, quantity: l.quantity, discount: l.discount, discountPercent: l.discountPercent })),
          cartDiscount,
          cartDiscountPercent,
          customerId: customerId || null,
        },
      });
      clearOrder();
      await refreshHeld();
      flash("ok", "Cart held");
    } catch (err) {
      flash("err", err instanceof Error ? err.message : "Could not hold this cart");
    }
  }

  function openHeld() {
    setModal("held");
    refreshHeld().catch(() => flash("err", "Could not load held carts"));
  }

  // Taking a cart back removes it from the server, so two tills cannot both sell it.
  async function recallHeld(h: HeldCart) {
    if (lines.length > 0 || loadedQuote) return flash("err", "Finish or hold the current order before recalling another cart");
    if (h.payload.items.some((i) => !products.some((p) => p.id === i.productId))) {
      return flash("err", "A product in this cart is no longer available. The cart stays held.");
    }
    try {
      await api(`/api/v1/held-sales/${h.id}/recall`, { method: "POST" });
    } catch (err) {
      flash("err", err instanceof Error ? err.message : "Could not recall this cart");
      await refreshHeld().catch(() => null);
      return;
    }
    setLines(
      h.payload.items.map((i) => {
        const p = products.find((x) => x.id === i.productId)!;
        return {
          productId: p.id, sku: p.sku, name: p.name, unitPrice: p.sellingPrice, taxRate: Number(p.taxRate),
          quantity: i.quantity, discount: i.discount ?? 0, discountPercent: i.discountPercent ?? 0,
        };
      }),
    );
    setCartDiscount(h.payload.cartDiscount ?? 0);
    setCartDiscountPercent(h.payload.cartDiscountPercent ?? 0);
    setCustomerId(h.payload.customerId ?? "");
    setModal(null);
    await refreshHeld().catch(() => null);
  }

  async function discardHeld(h: HeldCart) {
    if (!window.confirm("Discard this held cart? It cannot be recovered.")) return;
    try {
      await api(`/api/v1/held-sales/${h.id}`, { method: "DELETE" });
      await refreshHeld();
      flash("ok", "Held cart discarded");
    } catch (err) {
      flash("err", err instanceof Error ? err.message : "Could not discard this cart");
    }
  }

  async function openQuotes() {
    setModal("quotes");
    try {
      setQuotes(await api<QuoteRow[]>("/api/v1/quotes"));
    } catch (err) {
      flash("err", err instanceof Error ? err.message : "Could not load quotes");
    }
  }

  async function saveQuote() {
    if (!business) return;
    if (lines.length === 0) return flash("err", "Add items before saving a quote");
    setBusy(true);
    try {
      const q = await api<QuoteRow>("/api/v1/quotes", {
        body: {
          items: lines.map((l) => ({ productId: l.productId, quantity: l.quantity, discount: l.discount, discountPercent: l.discountPercent })),
          cartDiscount,
          cartDiscountPercent,
          customerId: customerId || null,
          notes: quoteNotes.trim() || null,
        },
      });
      setDoc(quoteToDocument(q, business.name, business.logoUrl, business.branches?.[0]?.name ?? null, business.currencySymbol));
      clearOrder();
      setQuoteNotes("");
      setModal(null);
      flash("ok", `Quote ${q.number} saved`);
    } catch (err) {
      flash("err", err instanceof Error ? err.message : "Could not save the quote");
    }
    setBusy(false);
  }

  // Puts an open quote into the cart at its quoted prices. Its stock is not moved until it is paid.
  function loadQuote(q: QuoteRow) {
    if (lines.length > 0) return flash("err", "Clear or hold the current order before loading a quote");
    if (!online) return flash("err", "Quotes can only be sold while online");
    const cart: CartLine[] = [];
    for (const l of q.lines) {
      const p = products.find((x) => x.id === l.productId);
      if (!p) return flash("err", `${l.productName} is no longer available`);
      cart.push({
        productId: p.id, sku: p.sku, name: p.name, unitPrice: l.unitPrice, taxRate: Number(p.taxRate),
        quantity: l.quantity, discount: l.discountAmount, discountPercent: 0,
      });
    }
    setLines(cart);
    setCartDiscount(0);
    setCartDiscountPercent(0);
    setCustomerId(q.customerId ?? "");
    setLoadedQuote({ id: q.id, number: q.number });
    setModal(null);
    flash("ok", `Quote ${q.number} loaded at its quoted prices`);
  }

  async function cancelQuote(q: QuoteRow) {
    if (!window.confirm(`Cancel quote ${q.number}? It cannot be sold afterwards.`)) return;
    try {
      await api(`/api/v1/quotes/${q.id}/cancel`, { method: "POST" });
      if (loadedQuote?.id === q.id) clearOrder();
      setQuotes(await api<QuoteRow[]>("/api/v1/quotes"));
      flash("ok", `Quote ${q.number} cancelled`);
    } catch (err) {
      flash("err", err instanceof Error ? err.message : "Could not cancel the quote");
    }
  }

  function viewQuote(q: QuoteRow) {
    if (!business) return;
    setDoc(quoteToDocument(q, business.name, business.logoUrl, business.branches?.[0]?.name ?? null, business.currencySymbol));
    setModal(null);
  }

  // The first print gives the sale its invoice number. Later prints show the same number.
  async function printInvoice(saleId: string) {
    if (!business) return;
    try {
      const inv = await api<InvoiceResponse>(`/api/v1/sales/${saleId}/invoice`, { method: "POST" });
      setReceipt(null);
      setDoc(invoiceToDocument(inv, business.name, business.logoUrl, business.currencySymbol));
    } catch (err) {
      flash("err", err instanceof Error ? err.message : "Could not create the invoice");
    }
  }

  function startPay() {
    if (lines.length === 0) return flash("err", "Cart is empty");
    if (loadedQuote && !online) return flash("err", "A quote can only be paid while online");
    if (!shift) return setModal("shift");
    setModal("pay");
  }

  async function completeSale(payments: PaymentLine[]) {
    if (!shift || !business) return;
    setBusy(true);
    const clientSaleUuid = crypto.randomUUID();
    const body = {
      clientSaleUuid,
      shiftId: shift.id,
      customerId: customerId || null,
      items: saleItems(lines, pricingCustomer, false),
      payments,
      cartDiscount,
      cartDiscountPercent,
      quoteId: loadedQuote?.id ?? null,
    };
    // Offline the server cannot look up the customer's discount, so the till sends the discounts it charged.
    const offlineItems = saleItems(lines, pricingCustomer, true);
    const { change } = applyPayments(totals.total, payments);
    const baseReceipt = {
      createdAt: new Date().toISOString(),
      businessName: business.name,
      logoUrl: business.logoUrl,
      receiptFont: business.receiptFont,
      paperWidth: (business.receiptPaperWidth === 58 ? 58 : 80) as 58 | 80,
      receiptHeader: business.receiptHeader,
      receiptFooter: business.receiptFooter,
      branchName: business.branches?.[0]?.name,
      cashierName: me?.name,
      currency: business.currencySymbol,
      items: totals.rows.map((r) => ({ name: r.line.name, quantity: r.line.quantity, unitPrice: r.line.unitPrice, lineTotal: r.total })),
      subtotal: totals.subtotal,
      tax: totals.tax,
      discount: totals.discount,
      total: totals.total,
      payments,
      change,
    };

    try {
      const sale = await api<{ id: string; receiptNumber: string }>("/api/v1/sales", { body });
      setReceipt({ ...baseReceipt, receiptNumber: sale.receiptNumber, saleId: sale.id });
      if (business.receiptAutoPrint) window.setTimeout(() => window.print(), 300);
    } catch (err) {
      if (err instanceof NetworkError) {
        // Offline: queue locally with a provisional receipt number. The server assigns the final one on sync.
        // The receipt number comes from this till's reserved block, so it matches what the server keeps.
        // Only when the block is used up does the till fall back to a provisional OFF- number.
        const taken = await takeOfflineReceiptNumber();
        const localReceiptNumber = taken ?? `OFF-${Date.now().toString(36).toUpperCase()}`;
        const offlineAt = new Date().toISOString();
        await db.queue.put({
          clientSaleUuid,
          offlineCreatedAt: offlineAt,
          payload: {
            ...body,
            items: offlineItems,
            offlineCreatedAt: offlineAt,
            cashierId: offlineCashier?.id ?? null,
            offlineReceiptNumber: taken,
          },
          status: "pending",
          localReceiptNumber,
        });
        setReceipt({
          ...baseReceipt,
          receiptNumber: localReceiptNumber,
          cashierName: offlineCashier?.name ?? me?.name,
          offline: true,
        });
        if (business.receiptAutoPrint) window.setTimeout(() => window.print(), 300);
        recheck();
      } else {
        flash("err", err instanceof Error ? err.message : "Sale failed");
        setBusy(false);
        return;
      }
    }
    setModal(null);
    clearOrder();
    setBusy(false);
  }

  async function switchCashier() {
    if (!online) {
      // Offline: check the PIN against the verifiers cached on this till. Nothing is sent to the server.
      const match = await findCashierByPin(pin).catch(() => null);
      setPin("");
      if (!match) return flash("err", "PIN not recognised offline");
      await setOfflineCashier(match);
      setOfflineCashierState(match);
      setModal(null);
      flash("ok", `Now serving ${match.name} (offline)`);
      return;
    }
    try {
      await api("/api/v1/auth/pin-switch", { body: { pin } });
      setPin("");
      setModal(null);
      await loadReference();
      flash("ok", "Cashier switched");
    } catch (err) {
      flash("err", err instanceof ApiClientError ? err.message : "PIN not recognised");
      setPin("");
    }
  }

  const syncBadge = online
    ? { cls: "bg-green-100 text-green-800", text: queued ? `Online · Syncing ${queued}` : "Online" }
    : { cls: "bg-amber-100 text-amber-900", text: `Offline Mode - Queued: ${queued}` };

  return (
    <div className="flex h-screen flex-col bg-card-2" style={{ fontFamily: BRAND_FONTS[(business?.brandFont ?? "system") as BrandFontKey].stack }}>
      <header className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 bg-[var(--brand)] px-3 py-2 text-white sm:px-4 sm:py-3">
        <div className="flex min-w-0 items-center gap-2 sm:gap-3">
          {business?.logoUrl && <img src={business.logoUrl} alt="" className="h-8 max-w-[120px] object-contain" />}
          <span className="min-w-0 truncate font-bold">{business?.name ?? "POS"}</span>
          <span className={`rounded-full px-3 py-1 text-xs font-semibold ${syncBadge.cls}`}>{syncBadge.text}</span>
          {failed > 0 && <span className="rounded-full bg-red-600 px-3 py-1 text-xs font-semibold">Refused: {failed}</span>}
        </div>
        <div className="flex max-w-full flex-wrap items-center gap-1.5 text-sm sm:flex-nowrap sm:gap-2 sm:overflow-x-auto [&>*]:shrink-0 [&>*]:whitespace-nowrap">
          <span className="hidden sm:inline">{offlineCashier ? `${offlineCashier.name} (offline)` : me?.name}</span>
          <button
            onClick={openHeld}
            disabled={!online}
            title={online ? undefined : "Needs a connection"}
            className="rounded bg-card/15 px-3 py-1.5 disabled:opacity-40"
          >
            Held ({held.length})
          </button>
          <button
            onClick={openQuotes}
            disabled={!online}
            title={online ? undefined : "Needs a connection"}
            className="rounded bg-card/15 px-3 py-1.5 disabled:opacity-40"
          >
            Quotes
          </button>
          <button onClick={() => setModal("switch")} disabled={!online && !offlineSwitchReady} className="rounded bg-card/15 px-3 py-1.5 disabled:opacity-40">Switch cashier</button>
          <a href="/app/back-office" className="rounded bg-card/15 px-3 py-1.5 underline-offset-2 hover:underline">Back office</a>
          {shift ? (
            <>
              <button
                onClick={() => setModal("cash")}
                disabled={!online}
                title={online ? undefined : "Needs a connection"}
                className="rounded bg-card/15 px-3 py-1.5 disabled:opacity-40"
              >
                Cash in/out
              </button>
              <button
                onClick={() => setModal("xreport")}
                disabled={!online}
                title={online ? undefined : "Needs a connection"}
                className="rounded bg-card/15 px-3 py-1.5 disabled:opacity-40"
              >
                X report
              </button>
              <button onClick={() => setModal("close")} className="rounded bg-card/15 px-3 py-1.5">Close shift</button>
            </>
          ) : (
            <button onClick={() => setModal("shift")} className="rounded bg-card px-3 py-1.5 font-semibold text-[var(--brand-dark)]">Open shift</button>
          )}
        </div>
      </header>

      {notice && (
        <div className={`px-4 py-2 text-sm font-medium ${notice.kind === "ok" ? "bg-green-600 text-white" : "bg-red-600 text-white"}`}>{notice.text}</div>
      )}

      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        {/* Order panel: cart, totals and actions */}
        <section className="flex min-h-0 flex-col border-r border-line-strong bg-card md:w-[44%]">
          <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1 border-b border-line px-4 py-3">
            <span className="text-sm font-semibold text-muted">Current order</span>
            <span className="text-xs text-muted">F2 search · F4 discount · F8 hold · F12 pay</span>
          </div>
          {loadedQuote && (
            <div className="flex items-center justify-between gap-3 bg-amber-50 px-4 py-2 text-sm text-amber-900">
              <span>Quote {loadedQuote.number} · sold at its quoted prices</span>
              <button onClick={clearOrder} className="rounded bg-card px-2 py-1 font-semibold">Clear</button>
            </div>
          )}
          <label className="flex items-center gap-2 border-b border-line px-4 py-2 text-sm">
            <span className="text-muted">Customer</span>
            <select
              value={customerId}
              onChange={(e) => setCustomerId(e.target.value)}
              disabled={Boolean(loadedQuote)}
              className="min-w-0 flex-1 rounded-lg border border-line-strong px-2 py-1.5 disabled:bg-card-2"
            >
              <option value="">Walk-in</option>
              {customers.map((c) => (
                <option key={c.id} value={c.id}>{c.name}{discountLabel(c, business?.currencySymbol)}</option>
              ))}
            </select>
          </label>
          <div className="min-h-0 flex-1 overflow-y-auto">
            {lines.length === 0 && <p className="p-6 text-center text-muted">Scan or tap a product to start an order.</p>}
            {totals.rows.map(({ line, total, discount }) => (
              <div key={line.productId} className="flex items-center gap-3 border-b border-line px-4 py-3">
                <div className="min-w-0 flex-1">
                  <div className="truncate font-medium">{line.name}</div>
                  <div className="text-xs text-muted">
                    {formatMoney(line.unitPrice, business?.currencySymbol)} each
                    {discount > 0 && <span className="text-green-700"> · {formatMoney(discount, business?.currencySymbol)} off</span>}
                  </div>
                </div>
                <div className="flex items-center gap-2">
                  <button onClick={() => setQty(line.productId, line.quantity - 1)} disabled={Boolean(loadedQuote)} className="h-9 w-9 rounded-lg bg-card-2 text-lg font-bold disabled:opacity-40" aria-label="Decrease">−</button>
                  <span className="w-8 text-center font-semibold">{line.quantity}</span>
                  <button onClick={() => setQty(line.productId, line.quantity + 1)} disabled={Boolean(loadedQuote)} className="h-9 w-9 rounded-lg bg-card-2 text-lg font-bold disabled:opacity-40" aria-label="Increase">+</button>
                </div>
                <button
                  onClick={() => openLineDiscount(line.productId)}
                  disabled={Boolean(loadedQuote)}
                  className="rounded-lg border border-line-strong px-2 py-1 text-xs font-semibold disabled:opacity-40"
                >
                  Disc
                </button>
                <div className="w-20 text-right font-semibold">{formatMoney(total, business?.currencySymbol)}</div>
              </div>
            ))}
          </div>

          <div className="space-y-1 border-t border-line p-4 text-sm">
            <div className="flex items-center justify-between text-muted">
              <span>Discounts</span>
              <span className="flex items-center gap-2">
                {formatMoney(totals.discount, business?.currencySymbol)}
                <button
                  onClick={() => (loadedQuote ? flash("err", "A quote is sold at its quoted prices, so no discount can be added") : setModal("discount"))}
                  className="rounded border border-line-strong px-2 py-0.5 text-xs font-semibold"
                >
                  Cart discount
                </button>
              </span>
            </div>
            <Line label="Sub-total" value={formatMoney(totals.subtotal, business?.currencySymbol)} />
            <Line label="Tax" value={formatMoney(totals.tax, business?.currencySymbol)} />
            <div className="flex items-baseline justify-between pt-2 text-2xl font-bold text-[#0b2e4f]">
              <span className="text-base">TOTAL</span>
              <span>{formatMoney(totals.total, business?.currencySymbol)}</span>
            </div>
            <div className="grid grid-cols-4 gap-2 pt-3">
              <button onClick={clearOrder} className="rounded-lg border border-line-strong py-2.5 font-semibold">Cancel</button>
              <button
                onClick={holdCart}
                disabled={!online || lines.length === 0 || Boolean(loadedQuote)}
                title={online ? undefined : "Needs a connection"}
                className="rounded-lg border border-line-strong py-2.5 font-semibold disabled:opacity-40"
              >
                Hold
              </button>
              <button
                onClick={() => setModal("quote")}
                disabled={!online || lines.length === 0 || Boolean(loadedQuote)}
                title={online ? undefined : "Needs a connection"}
                className="rounded-lg border border-line-strong py-2.5 font-semibold disabled:opacity-40"
              >
                Quote
              </button>
              <button onClick={startPay} disabled={lines.length === 0} className="rounded-lg bg-[var(--brand)] py-2.5 font-bold text-white disabled:opacity-40">PAY</button>
            </div>
          </div>
        </section>

        {/* Product panel: search and touch tiles */}
        <section className="flex min-h-0 flex-1 flex-col p-4">
          <div className="mb-4 flex items-stretch gap-2">
            <input
              ref={searchRef}
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              onKeyDown={(e) => e.key === "Enter" && onSearchEnter()}
              placeholder="Scan barcode, or search name / SKU"
              autoFocus
              className="min-w-0 flex-1 rounded-xl border border-line-strong bg-card px-4 py-3 text-lg outline-none focus:border-[var(--brand)]"
              aria-label="Search or scan product"
            />
            {cameraButton && <CameraScanButton onClick={() => setScanOpen(true)} className="rounded-xl px-3" />}
          </div>
          <BarcodeScanner
            open={scanOpen}
            onClose={() => setScanOpen(false)}
            onDetected={(code) => { setScanOpen(false); onSearchEnter(code); }}
            title="Scan a product"
          />
          <div className="grid min-h-0 flex-1 auto-rows-min grid-cols-2 gap-3 overflow-y-auto sm:grid-cols-3 xl:grid-cols-4">
            {filtered.map((p) => (
              <button key={p.id} onClick={() => addProduct(p)} className="flex flex-col rounded-xl bg-card p-3 text-left shadow-sm active:scale-[0.98] hover:ring-2 hover:ring-[var(--brand)]/40">
                <span className="line-clamp-2 font-semibold">{p.name}</span>
                <span className="mt-auto pt-2 text-sm font-bold text-[var(--brand-dark)]">{formatMoney(p.sellingPrice, business?.currencySymbol)}</span>
                {p.trackInventory && p.stock !== null && <span className={`text-xs ${p.stock <= 5 ? "text-danger" : "text-muted"}`}>{p.stock} left</span>}
              </button>
            ))}
          </div>
        </section>
      </div>

      {modal === "shift" && (
        <OpenShiftModal
          onOpened={(s) => { setShift(s); setModal(null); flash("ok", "Shift opened"); }}
          onClose={() => setModal(null)}
        />
      )}
      {modal === "close" && shift && (
        <CloseShiftModal currency={business?.currencySymbol ?? "$"} onClose={() => setModal(null)} onClosed={() => { setShift(null); setModal(null); }} />
      )}
      {modal === "cash" && shift && (
        <CashMovementModal
          currency={business?.currencySymbol ?? "$"}
          onClose={() => setModal(null)}
          onRecorded={() => { setModal(null); flash("ok", "Cash movement recorded"); }}
        />
      )}
      {modal === "xreport" && shift && (
        <XReportModal currency={business?.currencySymbol ?? "$"} onClose={() => setModal(null)} />
      )}
      {modal === "pay" && (
        <PaymentModal total={totals.total} currency={business?.currencySymbol ?? "$"} customer={customer} busy={busy} onClose={() => setModal(null)} onConfirm={completeSale} />
      )}
      {modal === "discount" && (
        <DiscountModal
          title="Cart discount"
          hint="Off the whole order, after line discounts. Choose a percentage or an amount."
          value={{ amount: cartDiscount, percent: cartDiscountPercent }}
          onApply={(v) => { setCartDiscount(v.amount); setCartDiscountPercent(v.percent); setModal(null); }}
          onClose={() => setModal(null)}
        />
      )}
      {modal === "linediscount" && lineTarget && (
        <DiscountModal
          title={`Discount: ${lineTarget.name}`}
          hint="Off this line only, before the cart discount. Choose a percentage or an amount."
          value={{ amount: lineTarget.discount, percent: lineTarget.discountPercent }}
          onApply={(v) => {
            setLines((prev) => prev.map((l) => (l.productId === lineTarget.productId ? { ...l, discount: v.amount, discountPercent: v.percent } : l)));
            setLineDiscountId(null);
            setModal(null);
          }}
          onClose={() => { setLineDiscountId(null); setModal(null); }}
        />
      )}
      {modal === "held" && (
        <Modal title="Held carts" onClose={() => setModal(null)}>
          {!online && <p className="mb-2 text-xs text-muted">Held carts are kept on the server. Reconnect to resume or discard them.</p>}
          {held.length === 0 && <p className="text-muted">No held carts.</p>}
          <ul className="max-h-[60vh] space-y-2 overflow-y-auto">
            {held.map((h) => (
              <li key={h.id} className="flex items-center gap-2">
                <button
                  onClick={() => recallHeld(h)}
                  disabled={!online}
                  className="flex min-w-0 flex-1 justify-between gap-3 rounded-lg border border-line px-4 py-3 text-left hover:bg-card-2 disabled:opacity-40"
                >
                  <span className="min-w-0 truncate">
                    {h.label ?? "Held cart"} · {h.payload.items.reduce((s, i) => s + i.quantity, 0)} item(s)
                    <span className="block text-xs text-muted">{h.createdBy?.name ?? "Till"} · {new Date(h.createdAt).toLocaleTimeString()}</span>
                  </span>
                  <span className="font-semibold">Resume</span>
                </button>
                <button onClick={() => discardHeld(h)} disabled={!online} className="rounded-lg border border-red-200 px-3 py-3 text-sm font-semibold text-danger disabled:opacity-40">Discard</button>
              </li>
            ))}
          </ul>
        </Modal>
      )}
      {modal === "quote" && (
        <Modal title="Save as quote" onClose={() => setModal(null)}>
          <p className="mb-3 text-sm text-muted">A quote holds these prices and does not move stock. It is sold later from the Quotes list.</p>
          <p className="mb-3 text-sm">Customer: <span className="font-semibold">{customer?.name ?? "Walk-in"}</span> <span className="text-muted">(change it on the order)</span></p>
          <label className="mb-1 block text-sm">
            <span className="mb-1 block font-medium">Notes (optional)</span>
            <textarea value={quoteNotes} onChange={(e) => setQuoteNotes(e.target.value)} maxLength={500} rows={3} className="w-full rounded-lg border border-line-strong px-3 py-2" />
          </label>
          <button onClick={saveQuote} disabled={busy} className="mt-4 w-full rounded-lg bg-[var(--brand)] py-2.5 font-semibold text-white disabled:opacity-40">Save quote</button>
        </Modal>
      )}
      {modal === "quotes" && (
        <Modal title="Quotes" wide onClose={() => setModal(null)}>
          {quotes.length === 0 && <p className="text-muted">No quotes yet.</p>}
          <ul className="max-h-[60vh] space-y-2 overflow-y-auto">
            {quotes.map((q) => (
              <li key={q.id} className="rounded-lg border border-line p-3">
                <div className="flex items-center justify-between gap-3">
                  <div className="min-w-0">
                    <div className="font-semibold">
                      {q.number} <span className="ml-2 rounded bg-card-2 px-2 py-0.5 text-xs font-medium">{q.status}</span>
                    </div>
                    <div className="truncate text-xs text-muted">
                      {new Date(q.createdAt).toLocaleString()} · {q.customer?.name ?? "Walk-in"} · {q.lines.length} line(s)
                    </div>
                  </div>
                  <div className="font-semibold">{formatMoney(q.grandTotal, business?.currencySymbol)}</div>
                </div>
                <div className="mt-2 flex flex-wrap gap-2 text-sm">
                  <button onClick={() => viewQuote(q)} className="rounded-lg border border-line-strong px-3 py-1.5">View / print</button>
                  {q.status === "OPEN" && (
                    <button onClick={() => loadQuote(q)} disabled={!online} className="rounded-lg bg-[var(--brand)] px-3 py-1.5 font-semibold text-white disabled:opacity-40">Load to sell</button>
                  )}
                  {q.status === "OPEN" && (
                    <button onClick={() => cancelQuote(q)} disabled={!online} className="rounded-lg border border-red-200 px-3 py-1.5 font-semibold text-danger disabled:opacity-40">Cancel quote</button>
                  )}
                </div>
              </li>
            ))}
          </ul>
        </Modal>
      )}
      {modal === "switch" && (
        <Modal title="Cashier PIN" onClose={() => { setPin(""); setModal(null); }}>
          {!online && <p className="mb-2 text-center text-xs text-muted">Offline: the PIN is checked on this till.</p>}
          <div className="mb-3 text-center text-3xl tracking-[0.5em]">{"•".repeat(pin.length)}</div>
          <div className="grid grid-cols-3 gap-2">
            {["1", "2", "3", "4", "5", "6", "7", "8", "9", "C", "0", "⌫"].map((k) => (
              <button key={k} onClick={() => setPin((p) => (k === "C" ? "" : k === "⌫" ? p.slice(0, -1) : p.length < 6 ? p + k : p))} className="h-14 rounded-lg bg-card-2 text-xl font-semibold">{k}</button>
            ))}
          </div>
          <button onClick={switchCashier} disabled={pin.length < 4} className="mt-4 w-full rounded-lg bg-[var(--brand)] py-2.5 font-semibold text-white disabled:opacity-40">Switch</button>
        </Modal>
      )}

      {receipt && (
        <Modal title="Sale complete" wide onClose={() => setReceipt(null)}>
          <div className="max-h-[60vh] overflow-y-auto"><Receipt r={receipt} /></div>
          {receipt.saleId && <EmailReceipt saleId={receipt.saleId} />}
          <div className="mt-4 flex gap-2">
            <button onClick={() => window.print()} className="flex-1 rounded-lg bg-slate-800 py-2.5 font-semibold text-white">Print receipt</button>
            {receipt.saleId && (
              <button
                onClick={() => printInvoice(receipt.saleId!)}
                disabled={!online}
                title={online ? undefined : "Needs a connection"}
                className="flex-1 rounded-lg border border-line-strong py-2.5 font-semibold disabled:opacity-40"
              >
                Print invoice
              </button>
            )}
            <button onClick={() => setReceipt(null)} className="flex-1 rounded-lg bg-[var(--brand)] py-2.5 font-semibold text-white">New sale</button>
          </div>
        </Modal>
      )}
      {doc && (
        <Modal title={doc.kind === "INVOICE" ? "Invoice" : "Quote"} wide onClose={() => setDoc(null)}>
          <div className="max-h-[65vh] overflow-y-auto"><DocumentView doc={doc} /></div>
          <div className="mt-4 flex gap-2">
            <button onClick={() => window.print()} className="flex-1 rounded-lg bg-slate-800 py-2.5 font-semibold text-white">Print</button>
            <button onClick={() => setDoc(null)} className="flex-1 rounded-lg bg-[var(--brand)] py-2.5 font-semibold text-white">Close</button>
          </div>
        </Modal>
      )}
    </div>
  );
}

function Line({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between text-muted">
      <span>{label}</span>
      <span>{value}</span>
    </div>
  );
}

// " · 10% off", or " · 1.00 off each item", shown beside a customer in the picker.
function discountLabel(c: Customer, symbol?: string): string {
  if (!c.discountKind || c.discountValue <= 0) return "";
  return c.discountKind === "PERCENT"
    ? ` · ${c.discountValue / 100}% off`
    : ` · ${formatMoney(c.discountValue, symbol)} off each item`;
}
