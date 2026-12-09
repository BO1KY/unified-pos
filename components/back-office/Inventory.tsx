"use client";

import { useEffect, useRef, useState } from "react";
import JsBarcode from "jsbarcode";
import { api, ApiClientError } from "../../lib/api-client";
import { downloadFile, parseCsv, toCsv } from "../../lib/csv";
import { Card, Table, input, btn, btnGhost, money, toCentsInput, useAction } from "./shared";
import { Modal } from "../pos/Modal";
import { ScanInput } from "../scanner/BarcodeScanner";

type Product = {
  id: string; sku: string; barcode: string | null; name: string; description: string | null; sellingPrice: number; costPrice?: number;
  taxRate: number; stock: number | null; isActive: boolean; isPublicOnWebsite: boolean; trackInventory: boolean; categoryId: string | null;
  lowStockThreshold: number; imageUrl: string | null;
};
type Category = { id: string; name: string };
type Supplier = { id: string; name: string };
type Role = "ADMIN" | "MANAGER" | "CASHIER";
type Business = { defaultTaxRate: number | string };

export function Inventory({ role }: { role: Role }) {
  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [defaultTax, setDefaultTax] = useState("0");
  const [search, setSearch] = useState("");
  const [editing, setEditing] = useState<Product | null>(null);
  const [labelsFor, setLabelsFor] = useState<Product[] | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [renaming, setRenaming] = useState<Record<string, string>>({});
  const { error, message, run } = useAction();
  const fileRef = useRef<HTMLInputElement>(null);
  const canCost = role !== "CASHIER";

  async function load() {
    const [p, c, s, b] = await Promise.all([
      api<Product[]>("/api/v1/products?active=all"),
      api<Category[]>("/api/v1/categories"),
      api<Supplier[]>("/api/v1/suppliers").catch(() => []),
      api<Business>("/api/v1/business").catch(() => null),
    ]);
    setProducts(p);
    setCategories(c);
    setSuppliers(s);
    if (b) setDefaultTax(String(b.defaultTaxRate ?? 0));
  }
  useEffect(() => { run(load); /* eslint-disable-next-line react-hooks/exhaustive-deps */ }, []);

  const filtered = products.filter((p) => !search || `${p.name} ${p.sku} ${p.barcode ?? ""}`.toLowerCase().includes(search.toLowerCase()));
  const categoryName = (id: string | null) => categories.find((c) => c.id === id)?.name ?? "—";

  async function createProduct(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const ok = await run(() => api("/api/v1/products", {
      body: {
        sku: f.get("sku"), name: f.get("name"), barcode: (f.get("barcode") as string) || null,
        sellingPrice: toCentsInput(String(f.get("price"))), costPrice: toCentsInput(String(f.get("cost") || 0)),
        taxRate: Number(f.get("tax") || 0), categoryId: (f.get("category") as string) || null,
        isPublicOnWebsite: f.get("public") === "on", trackInventory: true, lowStockThreshold: Number(f.get("threshold") || 5),
      },
    }), "Product created");
    if (ok !== undefined) { e.currentTarget.reset(); run(load); }
  }

  async function saveProduct(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!editing) return;
    const f = new FormData(e.currentTarget);
    const body: Record<string, unknown> = {
      sku: f.get("sku"), name: f.get("name"), barcode: (f.get("barcode") as string) || null,
      description: (f.get("description") as string) || null,
      sellingPrice: toCentsInput(String(f.get("price"))), taxRate: Number(f.get("tax") || 0),
      categoryId: (f.get("category") as string) || null, lowStockThreshold: Number(f.get("threshold") || 0),
      isPublicOnWebsite: f.get("public") === "on", isActive: f.get("active") === "on",
      imageUrl: (f.get("imageUrl") as string) || null,
    };
    if (canCost) body.costPrice = toCentsInput(String(f.get("cost") || 0));
    const ok = await run(() => api(`/api/v1/products/${editing.id}`, { method: "PATCH", body }), "Product saved");
    if (ok !== undefined) { setEditing(null); run(load); }
  }

  async function adjustStock(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const movementType = String(f.get("movementType"));
    const raw = Number(f.get("quantity"));
    const quantity = movementType === "DAMAGE" ? -Math.abs(raw) : raw;
    const ok = await run(() => api("/api/v1/stock/adjust", {
      body: {
        productId: f.get("productId"), quantity, movementType,
        unitCost: movementType === "PURCHASE_RECEIPT" ? toCentsInput(String(f.get("unitCost"))) : undefined,
        supplierId: (f.get("supplierId") as string) || undefined, notes: f.get("notes"),
      },
    }), "Stock updated");
    if (ok !== undefined) { e.currentTarget.reset(); run(load); }
  }

  async function importCsv(file: File) {
    const rows = parseCsv(await file.text());
    let created = 0;
    const failures: string[] = [];
    for (const r of rows) {
      try {
        await api("/api/v1/products", {
          body: {
            sku: r.sku, name: r.name, barcode: r.barcode || null,
            sellingPrice: toCentsInput(r.selling_price), costPrice: toCentsInput(r.cost_price || "0"),
            taxRate: Number(r.tax_rate || 0), isPublicOnWebsite: r.is_public_on_website === "true",
          },
        });
        created++;
      } catch (err) {
        failures.push(`${r.sku || "(no sku)"}: ${err instanceof ApiClientError ? err.message : "failed"}`);
      }
    }
    await run(load);
    window.alert(`Imported ${created} of ${rows.length} rows.${failures.length ? "\n" + failures.slice(0, 10).join("\n") : ""}`);
  }

  function exportCsv() {
    const rows = products.map((p) => ({
      sku: p.sku, barcode: p.barcode, name: p.name, category: categoryName(p.categoryId),
      selling_price: p.sellingPrice / 100, cost_price: canCost ? (p.costPrice ?? 0) / 100 : "",
      tax_rate: p.taxRate, stock: p.stock, is_public_on_website: p.isPublicOnWebsite, is_active: p.isActive,
    }));
    downloadFile("products.csv", toCsv(rows));
  }

  function toggle(id: string) {
    setSelected((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id); else next.add(id);
      return next;
    });
  }

  return (
    <div className="space-y-6">
      {error && <p className="rounded bg-danger/10 p-3 text-sm text-danger">{error}</p>}
      {message && <p className="rounded bg-green-50 p-3 text-sm text-green-800">{message}</p>}

      <div className="grid gap-6 xl:grid-cols-3">
        <div className="xl:col-span-2">
          <Card
            title={`Products (${products.length})`}
            action={
              <div className="flex flex-wrap gap-2">
                <button onClick={() => setLabelsFor(products.filter((p) => selected.has(p.id)))} disabled={selected.size === 0} className={btnGhost}>Print labels ({selected.size})</button>
                <button onClick={exportCsv} className={btnGhost}>Export CSV</button>
                <button onClick={() => fileRef.current?.click()} className={btnGhost}>Import CSV</button>
                <input ref={fileRef} type="file" accept=".csv,text/csv" className="hidden" onChange={(e) => e.target.files?.[0] && importCsv(e.target.files[0])} />
              </div>
            }
          >
            <ScanInput wrapClassName="mb-3" className={input} placeholder="Filter by name, SKU or barcode" aria-label="Filter products" value={search} onChange={(e) => setSearch(e.target.value)} />
            <div className="overflow-x-auto">
              <table className="table-stack w-full text-left text-sm">
                <thead className="border-b border-line text-xs font-medium text-muted">
                  <tr>
                    <th className="px-2 py-2"><span className="sr-only">Select</span></th>
                    <th className="px-2 py-2">SKU</th><th className="px-2 py-2">Name</th><th className="px-2 py-2">Category</th>
                    <th className="px-2 py-2">Price</th>{canCost && <th className="px-2 py-2">Cost</th>}<th className="px-2 py-2">Stock</th>
                    <th className="px-2 py-2">Web</th><th className="px-2 py-2">Status</th><th className="px-2 py-2"><span className="sr-only">Edit</span></th>
                  </tr>
                </thead>
                <tbody>
                  {filtered.length === 0 && <tr><td colSpan={10} className="px-2 py-6 text-center text-muted">No products</td></tr>}
                  {filtered.map((p) => (
                    <tr key={p.id} className={`border-b border-line ${p.isActive ? "" : "text-muted"}`}>
                      <td data-label="Select" className="px-2 py-2"><input type="checkbox" checked={selected.has(p.id)} onChange={() => toggle(p.id)} aria-label={`Select ${p.name}`} /></td>
                      <td data-label="SKU" className="px-2 py-2">{p.sku}</td>
                      <td data-label="Name" className="px-2 py-2 font-medium">{p.name}</td>
                      <td data-label="Category" className="px-2 py-2">{categoryName(p.categoryId)}</td>
                      <td data-label="Price" className="px-2 py-2">{money(p.sellingPrice)}</td>
                      {canCost && <td data-label="Cost" className="px-2 py-2">{money(p.costPrice ?? 0)}</td>}
                      <td data-label="Stock" className={`px-2 py-2 ${p.stock !== null && p.stock <= p.lowStockThreshold ? "font-semibold text-danger" : ""}`}>{p.stock ?? "—"}</td>
                      <td data-label="Web" className="px-2 py-2">
                        <button onClick={async () => { await run(() => api(`/api/v1/products/${p.id}`, { method: "PATCH", body: { isPublicOnWebsite: !p.isPublicOnWebsite } })); run(load); }} className="text-brand underline">
                          {p.isPublicOnWebsite ? "Shown" : "Hidden"}
                        </button>
                      </td>
                      <td data-label="Status" className="px-2 py-2">{p.isActive ? "Active" : "Archived"}</td>
                      <td className="px-2 py-2"><button onClick={() => setEditing(p)} className="text-brand underline">Edit</button></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </Card>
        </div>

        <div className="space-y-6">
          <Card title="New product">
            <form onSubmit={createProduct} className="grid grid-cols-2 gap-3 text-sm">
              <input name="sku" required placeholder="SKU" className={input} />
              <ScanInput name="barcode" placeholder="Barcode" className={input} aria-label="Barcode" />
              <input name="name" required placeholder="Name" className={`${input} col-span-2`} />
              <input name="price" required inputMode="decimal" placeholder="Price" className={input} />
              {canCost && <input name="cost" inputMode="decimal" placeholder="Cost" className={input} />}
              <input name="tax" inputMode="decimal" defaultValue={defaultTax} placeholder="Tax %" className={input} />
              <input name="threshold" inputMode="numeric" defaultValue="5" placeholder="Low-stock alert at" className={input} />
              <select name="category" className={input}>
                <option value="">No category</option>
                {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
              <label className="flex items-center gap-2"><input type="checkbox" name="public" /> On website</label>
              <button className={`${btn} col-span-2`}>Add product</button>
            </form>
          </Card>

          {role !== "CASHIER" && (
            <Card title="Receive stock / adjust">
              <form onSubmit={adjustStock} className="grid gap-3 text-sm">
                <select name="productId" required className={input}>
                  {products.map((p) => <option key={p.id} value={p.id}>{p.name} (on hand {p.stock ?? 0})</option>)}
                </select>
                <select name="movementType" className={input} defaultValue="PURCHASE_RECEIPT">
                  <option value="PURCHASE_RECEIPT">Receive from supplier</option>
                  <option value="ADJUSTMENT">Stock count adjustment (+/−)</option>
                  <option value="DAMAGE">Damage / write-off</option>
                </select>
                <div className="grid grid-cols-2 gap-3">
                  <input name="quantity" required inputMode="numeric" placeholder="Quantity (+/−)" className={input} />
                  <input name="unitCost" inputMode="decimal" placeholder="Unit cost (receiving)" className={input} />
                </div>
                <select name="supplierId" className={input}>
                  <option value="">No supplier</option>
                  {suppliers.map((s) => <option key={s.id} value={s.id}>{s.name}</option>)}
                </select>
                <input name="notes" required minLength={3} placeholder="Reason note (required)" className={input} />
                <button className={btn}>Save stock movement</button>
              </form>
            </Card>
          )}

          {role !== "CASHIER" && (
            <Card title="Categories">
              <form onSubmit={async (e) => { e.preventDefault(); const f = new FormData(e.currentTarget); const ok = await run(() => api("/api/v1/categories", { body: { name: f.get("name") } }), "Category added"); if (ok !== undefined) { e.currentTarget.reset(); run(load); } }} className="mb-4 flex gap-2">
                <input name="name" required placeholder="New category" className={input} />
                <button className={btn}>Add</button>
              </form>
              <ul className="space-y-2 text-sm">
                {categories.length === 0 && <li className="text-muted">No categories yet</li>}
                {categories.map((c) => (
                  <li key={c.id} className="flex items-center gap-2">
                    <input className={input} value={renaming[c.id] ?? c.name} onChange={(e) => setRenaming((r) => ({ ...r, [c.id]: e.target.value }))} aria-label={`Name of ${c.name}`} />
                    <button onClick={async () => { const name = (renaming[c.id] ?? c.name).trim(); if (name && name !== c.name) { await run(() => api(`/api/v1/categories/${c.id}`, { method: "PATCH", body: { name } }), "Category renamed"); run(load); } }} className={btnGhost}>Save</button>
                    <button onClick={async () => { if (!window.confirm(`Delete category "${c.name}"?`)) return; await run(() => api(`/api/v1/categories/${c.id}`, { method: "DELETE" }), "Category deleted"); run(load); }} className="text-sm text-danger underline">Delete</button>
                  </li>
                ))}
              </ul>
            </Card>
          )}
        </div>
      </div>

      {editing && (
        <Modal title={`Edit ${editing.name}`} onClose={() => setEditing(null)} wide>
          <form key={editing.id} onSubmit={saveProduct} className="grid grid-cols-1 gap-3 text-sm md:grid-cols-2">
            <label>SKU<input name="sku" defaultValue={editing.sku} required className={`${input} mt-1`} /></label>
            <label>Barcode<ScanInput name="barcode" defaultValue={editing.barcode ?? ""} wrapClassName="mt-1" className={input} /></label>
            <label className="md:col-span-2">Name<input name="name" defaultValue={editing.name} required className={`${input} mt-1`} /></label>
            <label className="md:col-span-2">Description<textarea name="description" rows={2} defaultValue={editing.description ?? ""} className={`${input} mt-1`} /></label>
            <label>Selling price<input name="price" inputMode="decimal" defaultValue={(editing.sellingPrice / 100).toFixed(2)} required className={`${input} mt-1`} /></label>
            {canCost && <label>Cost price<input name="cost" inputMode="decimal" defaultValue={((editing.costPrice ?? 0) / 100).toFixed(2)} className={`${input} mt-1`} /></label>}
            <label>Tax rate %<input name="tax" inputMode="decimal" defaultValue={editing.taxRate} className={`${input} mt-1`} /></label>
            <label>Low-stock alert at<input name="threshold" inputMode="numeric" defaultValue={editing.lowStockThreshold} className={`${input} mt-1`} /></label>
            <label>Category
              <select name="category" defaultValue={editing.categoryId ?? ""} className={`${input} mt-1`}>
                <option value="">No category</option>
                {categories.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
              </select>
            </label>
            <label>Image URL<input name="imageUrl" type="url" defaultValue={editing.imageUrl ?? ""} className={`${input} mt-1`} /></label>
            <label className="flex items-center gap-2"><input type="checkbox" name="public" defaultChecked={editing.isPublicOnWebsite} /> Show on website</label>
            <label className="flex items-center gap-2"><input type="checkbox" name="active" defaultChecked={editing.isActive} /> Active (uncheck to archive)</label>
            <button className={`${btn} md:col-span-2`}>Save product</button>
          </form>
        </Modal>
      )}

      {labelsFor && <LabelSheet products={labelsFor} onClose={() => setLabelsFor(null)} />}
    </div>
  );
}

// Printable shelf labels with a Code 128 barcode (the product barcode, or the SKU if none).
function LabelSheet({ products, onClose }: { products: Product[]; onClose: () => void }) {
  const refs = useRef<(SVGSVGElement | null)[]>([]);
  useEffect(() => {
    products.forEach((p, i) => {
      const el = refs.current[i];
      if (el) JsBarcode(el, p.barcode || p.sku, { format: "CODE128", height: 36, width: 1.4, displayValue: true, fontSize: 10, margin: 0 });
    });
  }, [products]);
  return (
    <Modal title={`Labels (${products.length})`} onClose={onClose} wide>
      <div className="max-h-[55vh] overflow-y-auto">
        <div id="print-area" className="grid grid-cols-3 gap-2 bg-card text-black">
          {products.map((p, i) => (
            <div key={p.id} className="flex flex-col items-center border border-dashed border-line-strong p-2 text-center">
              <div className="text-xs font-semibold">{p.name}</div>
              <svg ref={(el) => { refs.current[i] = el; }} />
              <div className="text-sm font-bold">{money(p.sellingPrice)}</div>
            </div>
          ))}
        </div>
      </div>
      <button onClick={() => window.print()} className={`${btn} mt-4 w-full`}>Print labels</button>
    </Modal>
  );
}
