"use client";

import { useEffect, useState } from "react";
import { api } from "../../lib/api-client";
import { downloadFile, toCsv } from "../../lib/csv";
import { Card, Table, input, btn, btnGhost, money, useAction } from "./shared";

type Row = {
  id: string; createdAt: string; movementType: string; quantityChange: number; notes: string | null; unitCost: number | null;
  product: { name: string; sku: string }; user: { name: string };
};

// Read-only audit trail. Stock numbers only change through a ledger row.
export function Ledger() {
  const [rows, setRows] = useState<Row[]>([]);
  const [products, setProducts] = useState<{ id: string; name: string; sku: string }[]>([]);
  const [users, setUsers] = useState<{ id: string; name: string }[]>([]);
  const [productId, setProductId] = useState("");
  const [userId, setUserId] = useState("");
  const [type, setType] = useState("");
  const [from, setFrom] = useState("");
  const [to, setTo] = useState("");
  const { error, run } = useAction();

  async function load() {
    const q = new URLSearchParams();
    if (productId) q.set("productId", productId);
    if (userId) q.set("userId", userId);
    if (type) q.set("type", type);
    if (from) q.set("from", new Date(from + "T00:00:00").toISOString());
    if (to) q.set("to", new Date(to + "T23:59:59").toISOString());
    const data = await run(() => api<Row[]>(`/api/v1/stock/ledger?${q}`));
    if (data) setRows(data);
  }

  useEffect(() => {
    run(async () => {
      setProducts(await api<{ id: string; name: string; sku: string }[]>("/api/v1/products?active=all"));
      setUsers(await api<{ id: string; name: string }[]>("/api/v1/users").catch(() => []));
    });
    load();
    /* eslint-disable-next-line react-hooks/exhaustive-deps */
  }, []);

  function exportCsv() {
    downloadFile(
      "stock-ledger.csv",
      toCsv(
        rows.map((r) => ({
          when: new Date(r.createdAt).toISOString(),
          product: r.product.name,
          sku: r.product.sku,
          movement: r.movementType,
          change: r.quantityChange,
          unit_cost: r.unitCost !== null ? r.unitCost / 100 : "",
          by: r.user.name,
          notes: r.notes ?? "",
        })),
      ),
    );
  }

  return (
    <Card title="Stock ledger" action={<button onClick={exportCsv} className={btnGhost} disabled={rows.length === 0}>Export CSV</button>}>
      <div className="mb-4 grid gap-3 sm:grid-cols-3 lg:grid-cols-6">
        <select className={input} value={productId} onChange={(e) => setProductId(e.target.value)} aria-label="Product">
          <option value="">All products</option>
          {products.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        <select className={input} value={userId} onChange={(e) => setUserId(e.target.value)} aria-label="Staff member">
          <option value="">All staff</option>
          {users.map((u) => <option key={u.id} value={u.id}>{u.name}</option>)}
        </select>
        <select className={input} value={type} onChange={(e) => setType(e.target.value)} aria-label="Movement type">
          <option value="">All movements</option>
          {["SALE", "RETURN", "PURCHASE_RECEIPT", "ADJUSTMENT", "DAMAGE", "TRANSFER"].map((t) => <option key={t}>{t}</option>)}
        </select>
        <input type="date" className={input} value={from} onChange={(e) => setFrom(e.target.value)} aria-label="From" />
        <input type="date" className={input} value={to} onChange={(e) => setTo(e.target.value)} aria-label="To" />
        <button onClick={load} className={btn}>Apply filters</button>
      </div>
      {error && <p className="mb-3 text-sm text-red-600">{error}</p>}
      <Table
        head={["When", "Product", "Movement", "Change", "Unit cost", "By", "Notes"]}
        rows={rows.map((r) => [
          new Date(r.createdAt).toLocaleString(),
          `${r.product.name} (${r.product.sku})`,
          r.movementType,
          <span key="c" className={r.quantityChange < 0 ? "text-red-600" : "text-green-700"}>{r.quantityChange > 0 ? `+${r.quantityChange}` : r.quantityChange}</span>,
          money(r.unitCost),
          r.user.name,
          r.notes ?? "",
        ])}
      />
    </Card>
  );
}
