"use client";

import { useEffect, useState } from "react";
import { api } from "../../lib/api-client";
import { Card, Stat, Table, input, btn, btnGhost, money, toCentsInput, useAction } from "./shared";
import { Modal } from "../pos/Modal";

type Customer = {
  id: string; name: string; phone: string | null; email: string | null; taxId: string | null;
  creditLimit: number; creditBalance: number; isArchived: boolean;
  discountKind: "PERCENT" | "FIXED" | null; discountValue: number;
};
type Supplier = { id: string; name: string; contact: string | null; email: string | null; taxId: string | null; isArchived: boolean };
type Statement = Customer & {
  sales: { id: string; receiptNumber: string; createdAt: string; grandTotal: number; status: string }[];
  payments: { id: string; amount: number; method: string; notes: string | null; createdAt: string }[];
};
type Inquiry = { id: string; name: string; email: string; message: string; createdAt: string };

// Blank form values become null so the API stores them as empty rather than "".
const str = (v: unknown) => {
  const s = String(v ?? "").trim();
  return s.length ? s : null;
};

const METHOD_LABEL: Record<string, string> = { CASH: "Cash", CARD: "Card", MOBILE_MONEY: "Mobile money" };

// A customer's default discount, for items with no discount of their own. The form takes a percentage
// (10 means 10%) or an amount off each item. The API stores hundredths of a percent or cents.
function discountFromForm(kind: string, raw: string): { discountKind: "PERCENT" | "FIXED" | null; discountValue: number } {
  if (kind !== "PERCENT" && kind !== "FIXED") return { discountKind: null, discountValue: 0 };
  const n = Number(raw);
  if (!raw.trim() || Number.isNaN(n) || n <= 0) throw new Error("Enter the default discount, or choose no default discount.");
  if (kind === "PERCENT") {
    if (n > 100) throw new Error("A percentage discount cannot be more than 100.");
    return { discountKind: "PERCENT", discountValue: Math.round(n * 100) };
  }
  return { discountKind: "FIXED", discountValue: toCentsInput(raw) };
}

function discountToForm(c: Customer): { kind: string; value: string } {
  if (!c.discountKind) return { kind: "", value: "" };
  return {
    kind: c.discountKind,
    value: c.discountKind === "PERCENT" ? String(c.discountValue / 100) : (c.discountValue / 100).toFixed(2),
  };
}

function discountText(c: Customer): string {
  if (!c.discountKind) return "—";
  return c.discountKind === "PERCENT" ? `${c.discountValue / 100}% off` : `${money(c.discountValue)} off each item`;
}

export function Parties() {
  const [query, setQuery] = useState("");
  const [customers, setCustomers] = useState<Customer[]>([]);
  const [suppliers, setSuppliers] = useState<Supplier[]>([]);
  const [inquiries, setInquiries] = useState<Inquiry[]>([]);
  const [editingCustomer, setEditingCustomer] = useState<Customer | null>(null);
  const [statementFor, setStatementFor] = useState<string | null>(null);
  const [editingSupplier, setEditingSupplier] = useState<Supplier | null>(null);
  const [showArchivedCustomers, setShowArchivedCustomers] = useState(false);
  const [showArchivedSuppliers, setShowArchivedSuppliers] = useState(false);
  const { error, message, run } = useAction();

  async function loadCustomers(q: string, archived = showArchivedCustomers) {
    const params = new URLSearchParams();
    if (q.trim()) params.set("q", q.trim());
    if (archived) params.set("includeArchived", "1");
    const qs = params.toString() ? `?${params.toString()}` : "";
    setCustomers(await api<Customer[]>(`/api/v1/customers${qs}`));
  }
  async function loadSuppliers(archived = showArchivedSuppliers) {
    setSuppliers(await api<Supplier[]>(`/api/v1/suppliers${archived ? "?includeArchived=1" : ""}`));
  }

  // Archive keeps sales and payment history. Restore brings the party back into the pickers.
  async function setCustomerArchived(c: Customer, archived: boolean) {
    await run(async () => {
      await api(`/api/v1/customers/${c.id}`, { method: "PATCH", body: { isArchived: archived } });
      await loadCustomers(query);
    }, archived ? "Customer archived. Their sales and payments are kept." : "Customer restored");
  }
  async function setSupplierArchived(s: Supplier, archived: boolean) {
    await run(async () => {
      await api(`/api/v1/suppliers/${s.id}`, { method: "PATCH", body: { isArchived: archived } });
      await loadSuppliers();
    }, archived ? "Supplier archived" : "Supplier restored");
  }
  async function loadInquiries() {
    setInquiries(await api<Inquiry[]>("/api/v1/inquiries"));
  }

  useEffect(() => {
    run(async () => {
      await Promise.all([loadCustomers(""), loadSuppliers(), loadInquiries()]);
    });
    // Load once on mount; search runs from the search form.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  async function addCustomer(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    const done = await run(async () => {
      await api("/api/v1/customers", {
        body: {
          name: String(f.get("name") ?? "").trim(),
          phone: str(f.get("phone")),
          email: str(f.get("email")),
          creditLimit: toCentsInput(String(f.get("creditLimit") ?? "")),
          ...discountFromForm(String(f.get("discountKind") ?? ""), String(f.get("discountValue") ?? "")),
        },
      });
      await loadCustomers(query);
      return true;
    }, "Customer added");
    if (done) form.reset();
  }

  async function addSupplier(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    const done = await run(async () => {
      await api("/api/v1/suppliers", {
        body: {
          name: String(f.get("name") ?? "").trim(),
          contact: str(f.get("contact")),
          email: str(f.get("email")),
        },
      });
      await loadSuppliers();
      return true;
    }, "Supplier added");
    if (done) form.reset();
  }

  return (
    <div className="space-y-6">
      {error && <p role="alert" className="rounded bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {message && <p role="status" className="rounded bg-green-50 p-3 text-sm text-green-800">{message}</p>}

      <div className="grid gap-6 xl:grid-cols-2">
        <Card title="Customers (accounts & credit)">
          <form
            onSubmit={(e) => {
              e.preventDefault();
              run(() => loadCustomers(query));
            }}
            className="mb-4 flex gap-2"
          >
            <input value={query} onChange={(e) => setQuery(e.target.value)} placeholder="Search by name" className={input} aria-label="Search customers" />
            <button className={btnGhost}>Search</button>
          </form>
          <label className="mb-3 flex items-center gap-2 text-xs text-slate-600">
            <input
              type="checkbox"
              checked={showArchivedCustomers}
              onChange={(e) => {
                setShowArchivedCustomers(e.target.checked);
                run(() => loadCustomers(query, e.target.checked));
              }}
            />
            Show archived customers
          </label>
          <Table
            head={["Name", "Phone", "Credit limit", "Owed", "Default discount", ""]}
            rows={customers.map((c) => [
              c.isArchived ? `${c.name} (archived)` : c.name,
              c.phone ?? "—",
              money(c.creditLimit),
              money(c.creditBalance),
              discountText(c),
              <span key="actions" className="flex flex-wrap gap-2">
                <button onClick={() => setStatementFor(c.id)} className={btnGhost}>Statement</button>
                <button onClick={() => setEditingCustomer(c)} className={btnGhost}>Edit</button>
                {c.isArchived ? (
                  <button onClick={() => setCustomerArchived(c, false)} className={btnGhost}>Restore</button>
                ) : (
                  <button onClick={() => setCustomerArchived(c, true)} className={btnGhost}>Archive</button>
                )}
              </span>,
            ])}
          />
          <form onSubmit={addCustomer} className="mt-4 grid gap-2 sm:grid-cols-2">
            <input name="name" required placeholder="Name" className={input} aria-label="Customer name" />
            <input name="phone" placeholder="Phone" className={input} aria-label="Phone" />
            <input name="email" type="email" placeholder="Email" className={input} aria-label="Email" />
            <input name="creditLimit" inputMode="decimal" placeholder="Credit limit (0 = cash only)" className={input} aria-label="Credit limit" />
            <select name="discountKind" defaultValue="" className={input} aria-label="Default discount type">
              <option value="">No default discount</option>
              <option value="PERCENT">Percentage off</option>
              <option value="FIXED">Amount off each item</option>
            </select>
            <input name="discountValue" inputMode="decimal" placeholder="Default discount (e.g. 10 for 10%, or 1.00)" className={input} aria-label="Default discount value" />
            <button className={`${btn} sm:col-span-2`}>Add customer</button>
          </form>
        </Card>

        <Card title="Suppliers">
          <label className="mb-3 flex items-center gap-2 text-xs text-slate-600">
            <input
              type="checkbox"
              checked={showArchivedSuppliers}
              onChange={(e) => {
                setShowArchivedSuppliers(e.target.checked);
                run(() => loadSuppliers(e.target.checked));
              }}
            />
            Show archived suppliers
          </label>
          <Table
            head={["Name", "Contact", "Email", ""]}
            rows={suppliers.map((s) => [
              s.isArchived ? `${s.name} (archived)` : s.name,
              s.contact ?? "—",
              s.email ?? "—",
              <span key="actions" className="flex flex-wrap gap-2">
                <button onClick={() => setEditingSupplier(s)} className={btnGhost}>Edit</button>
                {s.isArchived ? (
                  <button onClick={() => setSupplierArchived(s, false)} className={btnGhost}>Restore</button>
                ) : (
                  <button onClick={() => setSupplierArchived(s, true)} className={btnGhost}>Archive</button>
                )}
              </span>,
            ])}
          />
          <form onSubmit={addSupplier} className="mt-4 grid gap-2 sm:grid-cols-2">
            <input name="name" required placeholder="Name" className={input} aria-label="Supplier name" />
            <input name="contact" placeholder="Contact person" className={input} aria-label="Contact" />
            <input name="email" type="email" placeholder="Email" className={input} aria-label="Supplier email" />
            <button className={btn}>Add supplier</button>
          </form>
        </Card>
      </div>

      <Card title="Website enquiries">
        <Table
          head={["When", "Name", "Email", "Message"]}
          rows={inquiries.map((i) => [
            new Date(i.createdAt).toLocaleString(),
            i.name,
            i.email,
            <span key="msg" className="whitespace-pre-wrap">{i.message}</span>,
          ])}
        />
      </Card>

      {editingCustomer && (
        <CustomerEditModal
          customer={editingCustomer}
          onClose={() => setEditingCustomer(null)}
          onSaved={() => {
            setEditingCustomer(null);
            run(() => loadCustomers(query), "Customer saved");
          }}
        />
      )}
      {statementFor && (
        <StatementModal
          customerId={statementFor}
          onClose={() => {
            setStatementFor(null);
            run(() => loadCustomers(query));
          }}
        />
      )}
      {editingSupplier && (
        <SupplierEditModal
          supplier={editingSupplier}
          onClose={() => setEditingSupplier(null)}
          onSaved={() => {
            setEditingSupplier(null);
            run(loadSuppliers, "Supplier saved");
          }}
        />
      )}
    </div>
  );
}

function CustomerEditModal({ customer, onSaved, onClose }: { customer: Customer; onSaved: () => void; onClose: () => void }) {
  const [form, setForm] = useState({
    name: customer.name,
    phone: customer.phone ?? "",
    email: customer.email ?? "",
    taxId: customer.taxId ?? "",
    creditLimit: (customer.creditLimit / 100).toFixed(2),
    discountKind: discountToForm(customer).kind,
    discountValue: discountToForm(customer).value,
  });
  const { error, run } = useAction();
  const set = (key: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm((f) => ({ ...f, [key]: e.target.value }));

  async function save(e: React.FormEvent) {
    e.preventDefault();
    await run(async () => {
      await api(`/api/v1/customers/${customer.id}`, {
        method: "PATCH",
        body: {
          name: form.name.trim(),
          phone: str(form.phone),
          email: str(form.email),
          taxId: str(form.taxId),
          creditLimit: toCentsInput(form.creditLimit),
          ...discountFromForm(form.discountKind, form.discountValue),
        },
      });
      onSaved();
    });
  }

  return (
    <Modal title={`Edit ${customer.name}`} onClose={onClose}>
      <form onSubmit={save} className="grid gap-3">
        <label className="text-sm">Name<input required value={form.name} onChange={set("name")} className={`${input} mt-1`} /></label>
        <label className="text-sm">Phone<input value={form.phone} onChange={set("phone")} className={`${input} mt-1`} /></label>
        <label className="text-sm">Email<input type="email" value={form.email} onChange={set("email")} className={`${input} mt-1`} /></label>
        <label className="text-sm">Tax ID<input value={form.taxId} onChange={set("taxId")} className={`${input} mt-1`} /></label>
        <label className="text-sm">
          Credit limit (0 = cash only)
          <input inputMode="decimal" value={form.creditLimit} onChange={set("creditLimit")} className={`${input} mt-1`} />
        </label>
        <label className="text-sm">
          Default discount for items with no discount of their own
          <select
            value={form.discountKind}
            onChange={(e) => setForm((f) => ({ ...f, discountKind: e.target.value }))}
            className={`${input} mt-1`}
          >
            <option value="">No default discount</option>
            <option value="PERCENT">Percentage off</option>
            <option value="FIXED">Amount off each item</option>
          </select>
        </label>
        <label className="text-sm">
          Default discount value (e.g. 10 for 10%, or 1.00)
          <input inputMode="decimal" value={form.discountValue} onChange={set("discountValue")} className={`${input} mt-1`} />
        </label>
        {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className={btnGhost}>Cancel</button>
          <button className={btn}>Save</button>
        </div>
      </form>
    </Modal>
  );
}

function StatementModal({ customerId, onClose }: { customerId: string; onClose: () => void }) {
  const [st, setSt] = useState<Statement | null>(null);
  const [amount, setAmount] = useState("");
  const [method, setMethod] = useState("CASH");
  const [notes, setNotes] = useState("");
  const { error, message, run } = useAction();

  async function load() {
    setSt(await api<Statement>(`/api/v1/customers/${customerId}`));
  }

  useEffect(() => {
    run(load);
    // Reload when a different customer is opened.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [customerId]);

  const owed = st?.creditBalance ?? 0;
  const cents = toCentsInput(amount);
  const canPay = cents > 0 && cents <= owed;

  async function takePayment(e: React.FormEvent) {
    e.preventDefault();
    const done = await run(async () => {
      await api(`/api/v1/customers/${customerId}/payments`, {
        body: { amount: cents, method, notes: str(notes) },
      });
      await load();
      return true;
    }, "Payment recorded");
    if (done) {
      setAmount("");
      setNotes("");
    }
  }

  return (
    <Modal title={st ? `Statement: ${st.name}` : "Statement"} wide onClose={onClose}>
      {!st ? (
        <p className="text-slate-500">{error || "Loading…"}</p>
      ) : (
        <div className="max-h-[70vh] space-y-5 overflow-y-auto">
          <div className="grid grid-cols-3 gap-3">
            <Stat label="Owed" value={money(st.creditBalance)} tone={st.creditBalance > 0 ? "bad" : undefined} />
            <Stat label="Credit limit" value={money(st.creditLimit)} />
            <Stat label="Available" value={money(Math.max(0, st.creditLimit - st.creditBalance))} />
          </div>

          <div>
            <h3 className="mb-2 font-semibold">Take a payment on account</h3>
            <form onSubmit={takePayment} className="grid gap-2 rounded-lg bg-slate-50 p-3 sm:grid-cols-4">
              <input
                value={amount}
                onChange={(e) => setAmount(e.target.value)}
                inputMode="decimal"
                placeholder="Amount"
                className={input}
                aria-label="Payment amount"
              />
              <select value={method} onChange={(e) => setMethod(e.target.value)} className={input} aria-label="Payment method">
                <option value="CASH">Cash</option>
                <option value="CARD">Card</option>
                <option value="MOBILE_MONEY">Mobile money</option>
              </select>
              <input value={notes} onChange={(e) => setNotes(e.target.value)} placeholder="Notes (optional)" className={input} aria-label="Payment notes" />
              <button disabled={!canPay} className={btn}>Record payment</button>
            </form>
            <p className="mt-2 text-xs text-slate-500">
              Must be more than zero and no more than the {money(owed)} owed. Needs an open shift; cash is counted in that shift&apos;s cash-up.
            </p>
            {error && <p role="alert" className="mt-2 text-sm text-red-600">{error}</p>}
            {message && <p role="status" className="mt-2 text-sm text-green-700">{message}</p>}
          </div>

          <div>
            <h3 className="mb-2 font-semibold">Recent sales on account</h3>
            <Table
              head={["Receipt", "When", "Total", "Status"]}
              rows={st.sales.map((s) => [s.receiptNumber, new Date(s.createdAt).toLocaleString(), money(s.grandTotal), s.status])}
            />
          </div>

          <div>
            <h3 className="mb-2 font-semibold">Payments received</h3>
            <Table
              head={["When", "Amount", "Method", "Notes"]}
              rows={st.payments.map((p) => [
                new Date(p.createdAt).toLocaleString(),
                money(p.amount),
                METHOD_LABEL[p.method] ?? p.method,
                p.notes ?? "—",
              ])}
            />
          </div>
        </div>
      )}
    </Modal>
  );
}

function SupplierEditModal({ supplier, onSaved, onClose }: { supplier: Supplier; onSaved: () => void; onClose: () => void }) {
  const [form, setForm] = useState({
    name: supplier.name,
    contact: supplier.contact ?? "",
    email: supplier.email ?? "",
    taxId: supplier.taxId ?? "",
  });
  const { error, run } = useAction();
  const set = (key: keyof typeof form) => (e: React.ChangeEvent<HTMLInputElement>) =>
    setForm((f) => ({ ...f, [key]: e.target.value }));

  async function save(e: React.FormEvent) {
    e.preventDefault();
    await run(async () => {
      await api(`/api/v1/suppliers/${supplier.id}`, {
        method: "PATCH",
        body: { name: form.name.trim(), contact: str(form.contact), email: str(form.email), taxId: str(form.taxId) },
      });
      onSaved();
    });
  }

  return (
    <Modal title={`Edit ${supplier.name}`} onClose={onClose}>
      <form onSubmit={save} className="grid gap-3">
        <label className="text-sm">Name<input required value={form.name} onChange={set("name")} className={`${input} mt-1`} /></label>
        <label className="text-sm">Contact person<input value={form.contact} onChange={set("contact")} className={`${input} mt-1`} /></label>
        <label className="text-sm">Email<input type="email" value={form.email} onChange={set("email")} className={`${input} mt-1`} /></label>
        <label className="text-sm">Tax ID<input value={form.taxId} onChange={set("taxId")} className={`${input} mt-1`} /></label>
        {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className={btnGhost}>Cancel</button>
          <button className={btn}>Save</button>
        </div>
      </form>
    </Modal>
  );
}
