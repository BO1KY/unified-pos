"use client";

import { useEffect, useState } from "react";
import { api } from "../../lib/api-client";
import { Card, Table, btn, btnGhost, input, toCentsInput, useAction, ymd } from "./shared";

type Run = ReturnType<typeof useAction>["run"];
type Supplier = { id: string; name: string };
type Product = { id: string; name: string; sku: string; trackInventory?: boolean };
type Branch = { id: string; code: string; name: string };

const STATUS_LABEL: Record<string, string> = {
  DRAFT: "Draft",
  ORDERED: "Sent to supplier",
  PARTIAL: "Partly received",
  RECEIVED: "Received",
  CANCELLED: "Cancelled",
  OPEN: "Open",
  COMPLETED: "Completed",
  SENT: "Sent, not received",
};

const when = (iso: string | null | undefined) => (iso ? new Date(iso).toLocaleDateString() : "—");
const link = "text-[var(--brand)] underline";
const countInput = "w-28 rounded-lg border border-slate-300 px-2 py-1 text-sm";
const qtyInput = "w-24 rounded-lg border border-slate-300 px-2 py-1 text-sm";

function Feedback({ error, message }: { error: string; message: string }) {
  return (
    <>
      {error && <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {message && <p className="rounded-lg bg-green-50 p-3 text-sm text-green-800">{message}</p>}
    </>
  );
}

export function Purchasing() {
  const [section, setSection] = useState<"orders" | "stocktake" | "transfers">("orders");
  const [branchId, setBranchId] = useState("");

  useEffect(() => {
    api<{ branch: Branch | null }>("/api/v1/auth/me")
      .then((me) => setBranchId(me.branch?.id ?? ""))
      .catch(() => setBranchId(""));
  }, []);

  const sections = [
    { key: "orders", label: "Purchase orders" },
    { key: "stocktake", label: "Stocktake" },
    { key: "transfers", label: "Transfers" },
  ] as const;

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap gap-2">
        {sections.map((s) => (
          <button key={s.key} onClick={() => setSection(s.key)} className={section === s.key ? btn : btnGhost}>
            {s.label}
          </button>
        ))}
      </div>
      {section === "orders" && <PurchaseOrders />}
      {section === "stocktake" && <Stocktakes />}
      {section === "transfers" && <Transfers branchId={branchId} />}
    </div>
  );
}

/* ---------- Purchase orders ---------- */

type OrderLine = {
  id: string;
  productId: string;
  quantityOrdered: number;
  quantityReceived: number;
  unitCost: number;
  product: { name: string; sku: string };
};
type Order = {
  id: string;
  number: string;
  status: "DRAFT" | "ORDERED" | "PARTIAL" | "RECEIVED" | "CANCELLED";
  createdAt: string;
  orderedAt: string | null;
  supplier: Supplier;
  lines: OrderLine[];
};

function PurchaseOrders() {
  const { error, message, run } = useAction();
  const [orders, setOrders] = useState<Order[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [mode, setMode] = useState<"list" | "new">("list");
  const [receiving, setReceiving] = useState<Order | null>(null);

  // Refreshes without clearing the message of the action that just ran.
  async function reload() {
    setOrders(await api<Order[]>("/api/v1/purchase-orders"));
  }

  useEffect(() => {
    run(async () => {
      await reload();
      setSuppliers(await api<Supplier[]>("/api/v1/suppliers"));
      const list = await api<Product[]>("/api/v1/products?active=all");
      setProducts(list.filter((p) => p.trackInventory !== false));
    });
  }, []);

  async function change(path: string, okText: string) {
    await run(() => api(path, { body: {} }), okText);
    await reload().catch(() => {});
  }

  function actionsFor(o: Order) {
    const cells: React.ReactNode[] = [];
    if (o.status === "DRAFT") {
      cells.push(
        <button key="send" onClick={() => change(`/api/v1/purchase-orders/${o.id}/order`, "Sent to supplier")} className={`${link} mr-3`}>
          Send to supplier
        </button>,
      );
    }
    if (o.status === "ORDERED" || o.status === "PARTIAL") {
      cells.push(
        <button key="receive" onClick={() => setReceiving(o)} className={`${link} mr-3`}>
          Receive stock
        </button>,
      );
    }
    if (o.status === "DRAFT" || o.status === "ORDERED") {
      cells.push(
        <button
          key="cancel"
          onClick={() => {
            if (window.confirm(`Cancel ${o.number}?`)) change(`/api/v1/purchase-orders/${o.id}/cancel`, "Order cancelled");
          }}
          className="mr-3 text-sm text-red-600 underline"
        >
          Cancel order
        </button>,
      );
    }
    if (o.status === "PARTIAL") {
      cells.push(
        <button
          key="close"
          onClick={() => {
            if (window.confirm(`Close ${o.number} now? Anything not yet received is dropped from the order.`)) {
              change(`/api/v1/purchase-orders/${o.id}/close`, "Order closed short");
            }
          }}
          className={`${link} mr-3`}
        >
          Close short
        </button>,
      );
    }
    return cells;
  }

  const rows = orders.map((o) => {
    const ordered = o.lines.reduce((s, l) => s + l.quantityOrdered, 0);
    const received = o.lines.reduce((s, l) => s + l.quantityReceived, 0);
    return [
      o.number,
      o.supplier.name,
      STATUS_LABEL[o.status],
      `${received} of ${ordered} units received`,
      when(o.orderedAt ?? o.createdAt),
      <div key="actions">{actionsFor(o)}</div>,
    ];
  });

  return (
    <div className="space-y-4">
      <Feedback error={error} message={message} />
      {receiving && (
        <ReceiveForm
          order={receiving}
          run={run}
          onDone={async () => {
            setReceiving(null);
            await reload().catch(() => {});
          }}
          onCancel={() => setReceiving(null)}
        />
      )}
      {!receiving && mode === "new" && (
        <NewOrderForm
          suppliers={suppliers}
          products={products}
          run={run}
          onDone={async () => {
            setMode("list");
            await reload().catch(() => {});
          }}
          onCancel={() => setMode("list")}
        />
      )}
      {!receiving && mode === "list" && (
        <Card
          title="Purchase orders"
          action={
            <button onClick={() => setMode("new")} className={btn}>
              New purchase order
            </button>
          }
        >
          <Table head={["Number", "Supplier", "Status", "Stock", "Date", "Actions"]} rows={rows} />
        </Card>
      )}
    </div>
  );
}

type DraftOrderLine = { productId: string; quantity: string; unitCost: string };

function NewOrderForm({
  suppliers,
  products,
  run,
  onDone,
  onCancel,
}: {
  suppliers: Supplier[];
  products: Product[];
  run: Run;
  onDone: () => Promise<void>;
  onCancel: () => void;
}) {
  const [supplierId, setSupplierId] = useState("");
  const [notes, setNotes] = useState("");
  const [lines, setLines] = useState<DraftOrderLine[]>([{ productId: "", quantity: "", unitCost: "" }]);
  const filled = lines.filter((l) => l.productId && Number(l.quantity) > 0);
  const ready = supplierId !== "" && filled.length > 0;

  const setLine = (i: number, patch: Partial<DraftOrderLine>) =>
    setLines(lines.map((l, j) => (j === i ? { ...l, ...patch } : l)));

  async function save(send: boolean) {
    const created = await run(() =>
      api<{ id: string }>("/api/v1/purchase-orders", {
        body: {
          supplierId,
          notes: notes.trim() || null,
          lines: filled.map((l) => ({
            productId: l.productId,
            quantity: Number(l.quantity),
            unitCost: toCentsInput(l.unitCost),
          })),
        },
      }),
    );
    if (!created) return;
    await run(
      send ? () => api(`/api/v1/purchase-orders/${created.id}/order`, { body: {} }) : () => Promise.resolve(created),
      send ? "Order sent to supplier" : "Draft saved",
    );
    await onDone();
  }

  return (
    <Card title="New purchase order" action={<button onClick={onCancel} className={btnGhost}>Back to list</button>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-sm font-medium">
          Supplier
          <select value={supplierId} onChange={(e) => setSupplierId(e.target.value)} className={input}>
            <option value="">Choose a supplier</option>
            {suppliers.map((s) => (
              <option key={s.id} value={s.id}>{s.name}</option>
            ))}
          </select>
        </label>
        <label className="text-sm font-medium">
          Notes
          <input value={notes} onChange={(e) => setNotes(e.target.value)} className={input} />
        </label>
      </div>
      <div className="mt-4 space-y-2">
        {lines.map((l, i) => (
          <div key={i} className="grid gap-2 sm:grid-cols-[1fr_110px_130px_auto]">
            <select value={l.productId} onChange={(e) => setLine(i, { productId: e.target.value })} className={input}>
              <option value="">Choose a product</option>
              {products.map((p) => (
                <option key={p.id} value={p.id}>{p.name} ({p.sku})</option>
              ))}
            </select>
            <input type="number" min="1" step="1" placeholder="Quantity" value={l.quantity} onChange={(e) => setLine(i, { quantity: e.target.value })} className={input} />
            <input type="number" min="0" step="0.01" placeholder="Unit cost" value={l.unitCost} onChange={(e) => setLine(i, { unitCost: e.target.value })} className={input} />
            <button
              onClick={() => setLines(lines.filter((_, j) => j !== i))}
              disabled={lines.length === 1}
              className={btnGhost}
            >
              Remove
            </button>
          </div>
        ))}
      </div>
      <button onClick={() => setLines([...lines, { productId: "", quantity: "", unitCost: "" }])} className={`${link} mt-3 text-sm`}>
        Add line
      </button>
      <p className="mt-4 text-sm text-slate-500">Lines without a quantity are left out. Receiving stock later updates each product's cost price.</p>
      <div className="mt-4 flex flex-wrap gap-2">
        <button disabled={!ready} onClick={() => save(false)} className={btnGhost}>Save draft</button>
        <button disabled={!ready} onClick={() => save(true)} className={btn}>Save and send to supplier</button>
      </div>
    </Card>
  );
}

function ReceiveForm({
  order,
  run,
  onDone,
  onCancel,
}: {
  order: Order;
  run: Run;
  onDone: () => Promise<void>;
  onCancel: () => void;
}) {
  const [qty, setQty] = useState<Record<string, string>>({});
  const outstanding = (l: OrderLine) => l.quantityOrdered - l.quantityReceived;
  const amount = (l: OrderLine) => Number(qty[l.id] ?? 0) || 0;
  const tooMany = order.lines.some((l) => amount(l) > outstanding(l));
  const entries = order.lines.filter((l) => amount(l) > 0);

  async function receive() {
    const out = await run(
      () =>
        api(`/api/v1/purchase-orders/${order.id}/receive`, {
          body: { lines: entries.map((l) => ({ lineId: l.id, quantity: amount(l) })) },
        }),
      "Stock received into this branch",
    );
    if (out !== undefined) await onDone();
  }

  return (
    <Card title={`Receive stock on ${order.number}`} action={<button onClick={onCancel} className={btnGhost}>Back to list</button>}>
      <p className="mb-3 text-sm text-slate-600">
        From {order.supplier.name}. Enter only what has arrived now. Each line is costed at the order&apos;s unit cost.
      </p>
      <Table
        head={["Product", "Ordered", "Received so far", "Still to come", "Receive now"]}
        rows={order.lines.map((l) => [
          `${l.product.name} (${l.product.sku})`,
          l.quantityOrdered,
          l.quantityReceived,
          outstanding(l),
          <input
            key="qty"
            type="number"
            min="0"
            max={outstanding(l)}
            step="1"
            disabled={outstanding(l) <= 0}
            value={qty[l.id] ?? ""}
            onChange={(e) => setQty({ ...qty, [l.id]: e.target.value })}
            className={qtyInput}
          />,
        ])}
      />
      {tooMany && <p className="mt-3 text-sm text-red-600">Some lines receive more than is still to come.</p>}
      <div className="mt-4">
        <button onClick={receive} disabled={entries.length === 0 || tooMany} className={btn}>Receive stock</button>
      </div>
    </Card>
  );
}

/* ---------- Stocktake ---------- */

type StocktakeSummary = {
  id: string;
  name: string;
  status: "OPEN" | "COMPLETED" | "CANCELLED";
  startedAt: string;
  completedAt: string | null;
  _count: { lines: number };
};
type CountLine = {
  id: string;
  productId: string;
  expectedQuantity: number;
  countedQuantity: number | null;
  product: { name: string; sku: string };
};
type Stocktake = { id: string; name: string; status: string; startedAt: string; lines: CountLine[] };

function Stocktakes() {
  const { error, message, run } = useAction();
  const [history, setHistory] = useState<StocktakeSummary[]>([]);
  const [open, setOpen] = useState<Stocktake | null>(null);
  const [name, setName] = useState(`Count ${ymd(new Date())}`);
  const [showExpected, setShowExpected] = useState(false);
  const [counts, setCounts] = useState<Record<string, string>>({});
  const [result, setResult] = useState("");

  async function reload() {
    const list = await api<StocktakeSummary[]>("/api/v1/stocktakes");
    setHistory(list);
    const current = list.find((s) => s.status === "OPEN");
    if (!current) {
      setOpen(null);
      setCounts({});
      return;
    }
    const detail = await api<Stocktake>(`/api/v1/stocktakes/${current.id}`);
    setOpen(detail);
    setCounts(
      Object.fromEntries(
        detail.lines.filter((l) => l.countedQuantity !== null).map((l) => [l.productId, String(l.countedQuantity)]),
      ),
    );
  }

  useEffect(() => {
    run(() => reload());
  }, []);

  async function startCount() {
    setResult("");
    const out = await run(() => api("/api/v1/stocktakes", { body: { name: name.trim() } }), "Stocktake started");
    if (out !== undefined) await reload().catch(() => {});
  }

  async function saveCounts() {
    if (!open) return;
    const entries = open.lines
      .filter((l) => (counts[l.productId] ?? "") !== "")
      .map((l) => ({ productId: l.productId, countedQuantity: Number(counts[l.productId]) }));
    const out = await run(
      () => api(`/api/v1/stocktakes/${open.id}/counts`, { method: "PUT", body: { counts: entries } }),
      `Saved ${entries.length} count${entries.length === 1 ? "" : "s"}`,
    );
    if (out !== undefined) await reload().catch(() => {});
  }

  async function complete() {
    if (!open) return;
    if (!window.confirm("Complete the count? Each counted product's stock will be set to the number entered.")) return;
    const out = await run(() =>
      api<{ adjusted: number; notCounted: number }>(`/api/v1/stocktakes/${open.id}/complete`, { body: {} }),
    );
    if (out) {
      setResult(
        `Count completed. ${out.adjusted} product${out.adjusted === 1 ? "" : "s"} adjusted. ${out.notCounted} not counted and left as they were.`,
      );
    }
    await reload().catch(() => {});
  }

  async function cancelCount() {
    if (!open) return;
    if (!window.confirm("Cancel this count? Nothing will be adjusted.")) return;
    await run(() => api(`/api/v1/stocktakes/${open.id}/cancel`, { body: {} }), "Count cancelled");
    await reload().catch(() => {});
  }

  const hasCounts = open?.lines.some((l) => l.countedQuantity !== null) ?? false;
  const hasEntries = Object.values(counts).some((v) => v !== "");

  return (
    <div className="space-y-4">
      <Feedback error={error} message={message || result} />
      {open ? (
        <Card
          title={`Counting: ${open.name}`}
          action={
            <label className="flex items-center gap-2 text-sm">
              <input type="checkbox" checked={showExpected} onChange={(e) => setShowExpected(e.target.checked)} />
              Show expected quantities
            </label>
          }
        >
          <p className="mb-3 text-sm text-slate-600">
            Enter what is physically on the shelf. Leave a product blank if it has not been counted yet. Completing the
            count sets stock to the numbers entered, and each change is recorded in the stock ledger.
          </p>
          <Table
            head={["Product", "SKU", ...(showExpected ? ["Expected"] : []), "Counted"]}
            rows={open.lines.map((l) => [
              l.product.name,
              l.product.sku,
              ...(showExpected ? [String(l.expectedQuantity)] : []),
              <input
                key="count"
                type="number"
                min="0"
                step="1"
                value={counts[l.productId] ?? ""}
                onChange={(e) => setCounts({ ...counts, [l.productId]: e.target.value })}
                className={countInput}
              />,
            ])}
          />
          <div className="mt-4 flex flex-wrap gap-2">
            <button onClick={saveCounts} disabled={!hasEntries} className={btnGhost}>Save counts</button>
            <button onClick={complete} disabled={!hasCounts} className={btn}>Complete count</button>
            <button onClick={cancelCount} className="rounded-lg px-3 py-1.5 text-sm text-red-600 underline">Cancel count</button>
          </div>
        </Card>
      ) : (
        <Card title="Start a stocktake">
          <p className="mb-3 text-sm text-slate-600">
            A count lists every tracked product with the stock it shows now. Only one count can be open per branch.
          </p>
          <div className="flex flex-wrap gap-2">
            <input value={name} onChange={(e) => setName(e.target.value)} className={`${input} max-w-xs`} />
            <button onClick={startCount} disabled={name.trim().length < 2} className={btn}>Start count</button>
          </div>
        </Card>
      )}
      <Card title="Counts">
        <Table
          head={["Name", "Status", "Products", "Started", "Completed"]}
          rows={history.map((s) => [s.name, STATUS_LABEL[s.status], s._count.lines, when(s.startedAt), when(s.completedAt)])}
        />
      </Card>
    </div>
  );
}

/* ---------- Transfers ---------- */

type TransferLine = { id: string; productId: string; quantity: number; product: { name: string; sku: string } };
type Transfer = {
  id: string;
  number: string;
  status: "SENT" | "RECEIVED" | "CANCELLED";
  sentAt: string;
  receivedAt: string | null;
  fromBranch: Branch;
  toBranch: Branch;
  lines: TransferLine[];
};

function Transfers({ branchId }: { branchId: string }) {
  const { error, message, run } = useAction();
  const [transfers, setTransfers] = useState<Transfer[]>([]);
  const [branches, setBranches] = useState<Branch[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [mode, setMode] = useState<"list" | "new">("list");

  async function reload() {
    setTransfers(await api<Transfer[]>("/api/v1/transfers"));
  }

  useEffect(() => {
    run(async () => {
      await reload();
      setBranches(await api<Branch[]>("/api/v1/branches"));
      const list = await api<Product[]>("/api/v1/products?active=all");
      setProducts(list.filter((p) => p.trackInventory !== false));
    });
  }, []);

  async function change(path: string, okText: string) {
    await run(() => api(path, { body: {} }), okText);
    await reload().catch(() => {});
  }

  function actionsFor(t: Transfer) {
    const cells: React.ReactNode[] = [];
    if (t.status === "SENT" && t.toBranch.id === branchId) {
      cells.push(
        <button key="receive" onClick={() => change(`/api/v1/transfers/${t.id}/receive`, "Transfer received into this branch")} className={`${link} mr-3`}>
          Receive
        </button>,
      );
    }
    if (t.status === "SENT" && t.fromBranch.id === branchId) {
      cells.push(
        <button
          key="cancel"
          onClick={() => {
            if (window.confirm(`Cancel ${t.number}? The stock goes back into this branch.`)) {
              change(`/api/v1/transfers/${t.id}/cancel`, "Transfer cancelled and stock returned");
            }
          }}
          className="mr-3 text-sm text-red-600 underline"
        >
          Cancel
        </button>,
      );
    }
    return cells;
  }

  const rows = transfers.map((t) => [
    t.number,
    `${t.fromBranch.name} → ${t.toBranch.name}`,
    STATUS_LABEL[t.status],
    t.lines.map((l) => `${l.product.name} × ${l.quantity}`).join(", "),
    when(t.sentAt),
    <div key="actions">{actionsFor(t)}</div>,
  ]);

  return (
    <div className="space-y-4">
      <Feedback error={error} message={message} />
      {mode === "new" ? (
        <NewTransferForm
          branches={branches.filter((b) => b.id !== branchId)}
          products={products}
          run={run}
          onDone={async () => {
            setMode("list");
            await reload().catch(() => {});
          }}
          onCancel={() => setMode("list")}
        />
      ) : (
        <Card
          title="Transfers"
          action={
            <button onClick={() => setMode("new")} className={btn}>
              New transfer
            </button>
          }
        >
          <p className="mb-3 text-sm text-slate-600">
            Stock leaves this branch when you send a transfer, and is added when the receiving branch receives it.
          </p>
          <Table head={["Number", "From → to", "Status", "Items", "Sent", "Actions"]} rows={rows} />
        </Card>
      )}
    </div>
  );
}

function NewTransferForm({
  branches,
  products,
  run,
  onDone,
  onCancel,
}: {
  branches: Branch[];
  products: Product[];
  run: Run;
  onDone: () => Promise<void>;
  onCancel: () => void;
}) {
  const [toBranchId, setToBranchId] = useState("");
  const [notes, setNotes] = useState("");
  const [lines, setLines] = useState<{ productId: string; quantity: string }[]>([{ productId: "", quantity: "" }]);
  const filled = lines.filter((l) => l.productId && Number(l.quantity) > 0);
  const ready = toBranchId !== "" && filled.length > 0;

  async function send() {
    const out = await run(
      () =>
        api("/api/v1/transfers", {
          body: {
            toBranchId,
            notes: notes.trim() || null,
            lines: filled.map((l) => ({ productId: l.productId, quantity: Number(l.quantity) })),
          },
        }),
      "Transfer sent. The stock has left this branch.",
    );
    if (out !== undefined) await onDone();
  }

  return (
    <Card title="New transfer" action={<button onClick={onCancel} className={btnGhost}>Back to list</button>}>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="text-sm font-medium">
          Send to branch
          <select value={toBranchId} onChange={(e) => setToBranchId(e.target.value)} className={input}>
            <option value="">Choose a branch</option>
            {branches.map((b) => (
              <option key={b.id} value={b.id}>{b.name} ({b.code})</option>
            ))}
          </select>
        </label>
        <label className="text-sm font-medium">
          Notes
          <input value={notes} onChange={(e) => setNotes(e.target.value)} className={input} />
        </label>
      </div>
      <div className="mt-4 space-y-2">
        {lines.map((l, i) => (
          <div key={i} className="grid gap-2 sm:grid-cols-[1fr_120px_auto]">
            <select
              value={l.productId}
              onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, productId: e.target.value } : x)))}
              className={input}
            >
              <option value="">Choose a product</option>
              {products.map((p) => (
                <option key={p.id} value={p.id}>{p.name} ({p.sku})</option>
              ))}
            </select>
            <input
              type="number"
              min="1"
              step="1"
              placeholder="Quantity"
              value={l.quantity}
              onChange={(e) => setLines(lines.map((x, j) => (j === i ? { ...x, quantity: e.target.value } : x)))}
              className={input}
            />
            <button onClick={() => setLines(lines.filter((_, j) => j !== i))} disabled={lines.length === 1} className={btnGhost}>
              Remove
            </button>
          </div>
        ))}
      </div>
      <button onClick={() => setLines([...lines, { productId: "", quantity: "" }])} className={`${link} mt-3 text-sm`}>
        Add line
      </button>
      <div className="mt-4">
        <button disabled={!ready} onClick={send} className={btn}>Send transfer</button>
      </div>
    </Card>
  );
}
