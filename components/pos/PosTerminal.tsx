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
import { formatMoney, toCents } from "../../lib/money";
import { computeTotals, applyPayments, type CartLine } from "./totals";
import { PaymentModal, type PaymentLine } from "./PaymentModal";
import { OpenShiftModal, CloseShiftModal, CashMovementModal, XReportModal } from "./ShiftModals";
import { Modal } from "./Modal";
import { Receipt, type ReceiptData } from "./Receipt";
import { EmailReceipt } from "./EmailReceipt";
import { BRAND_FONTS, type BrandFontKey, type ReceiptFontKey } from "../../lib/fonts";

type Shift = { id: string; openingFloat: number };
type Me = { id: string; name: string; role: "ADMIN" | "MANAGER" | "CASHIER" };
type Business = {
  name: string; currencySymbol: string; receiptHeader: string | null; receiptFooter: string | null;
  branches: { name: string }[]; logoUrl: string | null; brandFont: BrandFontKey; receiptFont: ReceiptFontKey;
  receiptPaperWidth: number; receiptAutoPrint: boolean;
};
type Customer = { id: string; name: string; creditLimit: number; creditBalance: number };
type HeldCart = { id: string; lines: CartLine[]; cartDiscount: number };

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
  const [held, setHeld] = useState<HeldCart[]>([]);
  const [query, setQuery] = useState("");
  const [modal, setModal] = useState<null | "pay" | "shift" | "close" | "discount" | "switch" | "held" | "cash" | "xreport">(null);
  const [busy, setBusy] = useState(false);
  const [notice, setNotice] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [receipt, setReceipt] = useState<ReceiptData | null>(null);
  const [discountInput, setDiscountInput] = useState("");
  const [pin, setPin] = useState("");
  // Cashier switched to while offline (by PIN, on this till). Null while online.
  const [offlineCashier, setOfflineCashierState] = useState<OfflineCashier | null>(null);
  const [offlineSwitchReady, setOfflineSwitchReady] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);

  const flash = useCallback((kind: "ok" | "err", text: string) => {
    setNotice({ kind, text });
    setTimeout(() => setNotice(null), 3500);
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
  }, [db]);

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
      if (e.key === "F4") { e.preventDefault(); setModal("discount"); }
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
    setLines((prev) => {
      const idx = prev.findIndex((l) => l.productId === p.id);
      if (idx >= 0) return prev.map((l, i) => (i === idx ? { ...l, quantity: l.quantity + 1 } : l));
      return [...prev, { productId: p.id, sku: p.sku, name: p.name, unitPrice: p.sellingPrice, taxRate: p.taxRate, quantity: 1, discount: 0 }];
    });
    setQuery("");
  }

  function onSearchEnter() {
    const q = query.trim();
    if (!q) return;
    const byBarcode = products.find((p) => p.barcode === q);
    const match = byBarcode ?? (filtered.length === 1 ? filtered[0] : undefined);
    if (match) addProduct(match);
    else flash("err", "No matching product");
  }

  function setQty(productId: string, qty: number) {
    setLines((prev) => (qty <= 0 ? prev.filter((l) => l.productId !== productId) : prev.map((l) => (l.productId === productId ? { ...l, quantity: qty } : l))));
  }

  const totals = useMemo(() => computeTotals(lines, cartDiscount), [lines, cartDiscount]);

  function holdCart() {
    if (lines.length === 0) return;
    setHeld((h) => [...h, { id: crypto.randomUUID(), lines, cartDiscount }]);
    setLines([]);
    setCartDiscount(0);
    flash("ok", "Cart held");
  }

  function resumeHeld(h: HeldCart) {
    setHeld((list) => list.filter((x) => x.id !== h.id));
    setLines(h.lines);
    setCartDiscount(h.cartDiscount);
    setModal(null);
  }

  function startPay() {
    if (lines.length === 0) return flash("err", "Cart is empty");
    if (!shift) return setModal("shift");
    setModal("pay");
  }

  async function completeSale(payments: PaymentLine[], customerId: string | null) {
    if (!shift || !business) return;
    setBusy(true);
    const clientSaleUuid = crypto.randomUUID();
    const body = {
      clientSaleUuid,
      shiftId: shift.id,
      customerId,
      items: lines.map((l) => ({ productId: l.productId, quantity: l.quantity, unitPrice: l.unitPrice, discount: l.discount })),
      payments,
      cartDiscount,
    };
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
    setLines([]);
    setCartDiscount(0);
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
    <div className="flex h-screen flex-col bg-slate-100" style={{ fontFamily: BRAND_FONTS[(business?.brandFont ?? "system") as BrandFontKey].stack }}>
      <header className="flex items-center justify-between gap-3 bg-[var(--brand)] px-4 py-3 text-white">
        <div className="flex items-center gap-3">
          {business?.logoUrl && <img src={business.logoUrl} alt="" className="h-8 max-w-[120px] object-contain" />}
          <span className="font-bold">{business?.name ?? "POS"}</span>
          <span className={`rounded-full px-3 py-1 text-xs font-semibold ${syncBadge.cls}`}>{syncBadge.text}</span>
          {failed > 0 && <span className="rounded-full bg-red-600 px-3 py-1 text-xs font-semibold">Refused: {failed}</span>}
        </div>
        <div className="flex items-center gap-2 text-sm">
          <span className="hidden sm:inline">{offlineCashier ? `${offlineCashier.name} (offline)` : me?.name}</span>
          <button onClick={() => setModal("held")} className="rounded bg-white/15 px-3 py-1.5">Held ({held.length})</button>
          <button onClick={() => setModal("switch")} disabled={!online && !offlineSwitchReady} className="rounded bg-white/15 px-3 py-1.5 disabled:opacity-40">Switch cashier</button>
          {shift ? (
            <>
              <button
                onClick={() => setModal("cash")}
                disabled={!online}
                title={online ? undefined : "Needs a connection"}
                className="rounded bg-white/15 px-3 py-1.5 disabled:opacity-40"
              >
                Cash in/out
              </button>
              <button
                onClick={() => setModal("xreport")}
                disabled={!online}
                title={online ? undefined : "Needs a connection"}
                className="rounded bg-white/15 px-3 py-1.5 disabled:opacity-40"
              >
                X report
              </button>
              <button onClick={() => setModal("close")} className="rounded bg-white/15 px-3 py-1.5">Close shift</button>
            </>
          ) : (
            <button onClick={() => setModal("shift")} className="rounded bg-white px-3 py-1.5 font-semibold text-[var(--brand-dark)]">Open shift</button>
          )}
        </div>
      </header>

      {notice && (
        <div className={`px-4 py-2 text-sm font-medium ${notice.kind === "ok" ? "bg-green-600 text-white" : "bg-red-600 text-white"}`}>{notice.text}</div>
      )}

      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        {/* Order panel: cart, totals and actions */}
        <section className="flex min-h-0 flex-col border-r border-slate-300 bg-white md:w-[44%]">
          <div className="flex items-center justify-between border-b border-slate-200 px-4 py-3">
            <span className="text-sm font-semibold text-slate-500">Current order</span>
            <span className="text-xs text-slate-400">F2 search · F4 discount · F8 hold · F12 pay</span>
          </div>
          <div className="min-h-0 flex-1 overflow-y-auto">
            {lines.length === 0 && <p className="p-6 text-center text-slate-400">Scan or tap a product to start an order.</p>}
            {totals.rows.map(({ line, total }) => (
              <div key={line.productId} className="flex items-center gap-3 border-b border-slate-100 px-4 py-3">
                <div className="min-w-0 flex-1">
                  <div className="truncate font-medium">{line.name}</div>
                  <div className="text-xs text-slate-500">{formatMoney(line.unitPrice, business?.currencySymbol)} each</div>
                </div>
                <div className="flex items-center gap-2">
                  <button onClick={() => setQty(line.productId, line.quantity - 1)} className="h-9 w-9 rounded-lg bg-slate-100 text-lg font-bold" aria-label="Decrease">−</button>
                  <span className="w-8 text-center font-semibold">{line.quantity}</span>
                  <button onClick={() => setQty(line.productId, line.quantity + 1)} className="h-9 w-9 rounded-lg bg-slate-100 text-lg font-bold" aria-label="Increase">+</button>
                </div>
                <div className="w-20 text-right font-semibold">{formatMoney(total, business?.currencySymbol)}</div>
              </div>
            ))}
          </div>

          <div className="space-y-1 border-t border-slate-200 p-4 text-sm">
            <Line label="Discounts" value={formatMoney(totals.discount, business?.currencySymbol)} />
            <Line label="Sub-total" value={formatMoney(totals.subtotal, business?.currencySymbol)} />
            <Line label="Tax" value={formatMoney(totals.tax, business?.currencySymbol)} />
            <div className="flex items-baseline justify-between pt-2 text-2xl font-bold text-[#0b2e4f]">
              <span className="text-base">TOTAL</span>
              <span>{formatMoney(totals.total, business?.currencySymbol)}</span>
            </div>
            <div className="grid grid-cols-3 gap-2 pt-3">
              <button onClick={() => setLines([])} className="rounded-lg border border-slate-300 py-2.5 font-semibold">Cancel</button>
              <button onClick={holdCart} className="rounded-lg border border-slate-300 py-2.5 font-semibold">Hold</button>
              <button onClick={startPay} disabled={lines.length === 0} className="rounded-lg bg-[var(--brand)] py-2.5 font-bold text-white disabled:opacity-40">PAY</button>
            </div>
          </div>
        </section>

        {/* Product panel: search and touch tiles */}
        <section className="flex min-h-0 flex-1 flex-col p-4">
          <input
            ref={searchRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && onSearchEnter()}
            placeholder="Scan barcode, or search name / SKU"
            autoFocus
            className="mb-4 w-full rounded-xl border border-slate-300 bg-white px-4 py-3 text-lg outline-none focus:border-[var(--brand)]"
            aria-label="Search or scan product"
          />
          <div className="grid min-h-0 flex-1 auto-rows-min grid-cols-2 gap-3 overflow-y-auto sm:grid-cols-3 xl:grid-cols-4">
            {filtered.map((p) => (
              <button key={p.id} onClick={() => addProduct(p)} className="flex flex-col rounded-xl bg-white p-3 text-left shadow-sm active:scale-[0.98] hover:ring-2 hover:ring-[var(--brand)]/40">
                <span className="line-clamp-2 font-semibold">{p.name}</span>
                <span className="mt-auto pt-2 text-sm font-bold text-[var(--brand-dark)]">{formatMoney(p.sellingPrice, business?.currencySymbol)}</span>
                {p.trackInventory && p.stock !== null && <span className={`text-xs ${p.stock <= 5 ? "text-red-600" : "text-slate-400"}`}>{p.stock} left</span>}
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
        <PaymentModal total={totals.total} currency={business?.currencySymbol ?? "$"} customers={customers} busy={busy} onClose={() => setModal(null)} onConfirm={completeSale} />
      )}
      {modal === "discount" && (
        <Modal title="Cart discount" onClose={() => setModal(null)}>
          <input autoFocus value={discountInput} onChange={(e) => setDiscountInput(e.target.value)} inputMode="decimal" placeholder="Amount off, e.g. 1.00" className="w-full rounded-lg border border-slate-300 px-3 py-2 text-lg" />
          <button onClick={() => { setCartDiscount(toCents(Number(discountInput) || 0)); setDiscountInput(""); setModal(null); }} className="mt-4 w-full rounded-lg bg-[var(--brand)] py-2.5 font-semibold text-white">Apply discount</button>
        </Modal>
      )}
      {modal === "held" && (
        <Modal title="Held carts" onClose={() => setModal(null)}>
          {held.length === 0 && <p className="text-slate-500">No held carts.</p>}
          <ul className="space-y-2">
            {held.map((h) => (
              <li key={h.id}>
                <button onClick={() => resumeHeld(h)} className="flex w-full justify-between rounded-lg border border-slate-200 px-4 py-3 text-left hover:bg-slate-50">
                  <span>{h.lines.reduce((s, l) => s + l.quantity, 0)} items</span>
                  <span className="font-semibold">Resume</span>
                </button>
              </li>
            ))}
          </ul>
        </Modal>
      )}
      {modal === "switch" && (
        <Modal title="Cashier PIN" onClose={() => { setPin(""); setModal(null); }}>
          {!online && <p className="mb-2 text-center text-xs text-slate-500">Offline: the PIN is checked on this till.</p>}
          <div className="mb-3 text-center text-3xl tracking-[0.5em]">{"•".repeat(pin.length)}</div>
          <div className="grid grid-cols-3 gap-2">
            {["1", "2", "3", "4", "5", "6", "7", "8", "9", "C", "0", "⌫"].map((k) => (
              <button key={k} onClick={() => setPin((p) => (k === "C" ? "" : k === "⌫" ? p.slice(0, -1) : p.length < 6 ? p + k : p))} className="h-14 rounded-lg bg-slate-100 text-xl font-semibold">{k}</button>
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
            <button onClick={() => setReceipt(null)} className="flex-1 rounded-lg bg-[var(--brand)] py-2.5 font-semibold text-white">New sale</button>
          </div>
        </Modal>
      )}
    </div>
  );
}

function Line({ label, value }: { label: string; value: string }) {
  return (
    <div className="flex justify-between text-slate-600">
      <span>{label}</span>
      <span>{value}</span>
    </div>
  );
}
