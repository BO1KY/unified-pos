"use client";

import { useEffect, useState } from "react";
import { api } from "../../lib/api-client";
import { BRAND_FONTS, RECEIPT_FONTS, type BrandFontKey, type ReceiptFontKey } from "../../lib/fonts";
import { Card, Table, input, btn, btnGhost, useAction } from "./shared";
import { Modal } from "../pos/Modal";
import { Receipt, type ReceiptData } from "../pos/Receipt";

import { brandVars, DEFAULT_BRAND } from "../../lib/color";
import { EmailSettings } from "./EmailSettings";

type Role = "ADMIN" | "MANAGER" | "CASHIER";
type User = { id: string; name: string; email: string; role: Role; isActive: boolean; branchId: string; hasPin: boolean };
type Branch = { id: string; name: string; code: string; address: string | null; phone: string | null };
type Business = {
  id: string; name: string; taxId: string | null; currencySymbol: string; receiptHeader: string | null;
  receiptFooter: string | null; tagline: string | null; about: string | null; phone: string | null; email: string | null;
  address: string | null; timezone: string; logoUrl: string | null; defaultTaxRate: string | number; branches: Branch[];
  brandFont: BrandFontKey; brandColor: string; receiptFont: ReceiptFontKey; receiptPaperWidth: number; receiptAutoPrint: boolean;
  allowNegativeStock: boolean; allowOfflinePinSwitch: boolean;
};

const MAX_LOGO_BYTES = 300 * 1024;

// Blank form values become null so the API stores them as empty rather than "".
const str = (v: unknown) => {
  const s = String(v ?? "").trim();
  return s.length ? s : null;
};

export function StaffSettings({ role }: { role: Role }) {
  const [users, setUsers] = useState<User[]>([]);
  const [biz, setBiz] = useState<Business | null>(null);
  const [editing, setEditing] = useState<User | null>(null);
  // Controlled branding and receipt fields, so the receipt preview updates as the admin changes them.
  const [logoUrl, setLogoUrl] = useState<string | null>(null);
  const [brandFont, setBrandFont] = useState<BrandFontKey>("system");
  const [brandColor, setBrandColor] = useState(DEFAULT_BRAND);
  const [receiptFont, setReceiptFont] = useState<ReceiptFontKey>("mono");
  const [paperWidth, setPaperWidth] = useState<58 | 80>(80);
  const [autoPrint, setAutoPrint] = useState(false);
  const [currency, setCurrency] = useState("$");
  const [header, setHeader] = useState("");
  const [footer, setFooter] = useState("");
  const [allowNegative, setAllowNegative] = useState(true);
  const [offlinePin, setOfflinePin] = useState(false);
  const { error, message, run } = useAction();
  const isAdmin = role === "ADMIN";

  async function load() {
    const b = await api<Business>("/api/v1/business");
    setBiz(b);
    setLogoUrl(b.logoUrl);
    setBrandFont(b.brandFont);
    setBrandColor(b.brandColor);
    setReceiptFont(b.receiptFont);
    setPaperWidth(b.receiptPaperWidth === 58 ? 58 : 80);
    setAutoPrint(b.receiptAutoPrint);
    setCurrency(b.currencySymbol);
    setHeader(b.receiptHeader ?? "");
    setFooter(b.receiptFooter ?? "");
    setAllowNegative(b.allowNegativeStock);
    setOfflinePin(b.allowOfflinePinSwitch);
    if (isAdmin) setUsers(await api<User[]>("/api/v1/users"));
  }

  async function createBranch(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    const done = await run(async () => {
      await api("/api/v1/branches", {
        body: {
          code: String(f.get("code") ?? "").trim(),
          name: String(f.get("name") ?? "").trim(),
          address: str(f.get("address")),
          phone: str(f.get("phone")),
        },
      });
      await load();
      return true;
    }, "Branch added");
    if (done) form.reset();
  }

  useEffect(() => {
    run(load);
    // Load once on mount; later changes reload explicitly.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Preview the brand colour across the admin screens as it is picked. Saving makes it permanent.
  useEffect(() => {
    for (const [name, value] of Object.entries(brandVars(brandColor))) {
      document.documentElement.style.setProperty(name, value);
    }
  }, [brandColor]);

  const branchName = (id: string) => biz?.branches.find((b) => b.id === id)?.name ?? "—";

  function pickLogo(file: File | undefined) {
    if (!file) return;
    if (file.size > MAX_LOGO_BYTES) {
      window.alert("Logo is larger than 300 KB. Choose a smaller image (PNG, JPEG, WebP or GIF).");
      return;
    }
    const reader = new FileReader();
    reader.onload = () => setLogoUrl(typeof reader.result === "string" ? reader.result : null);
    reader.readAsDataURL(file);
  }

  async function createUser(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const f = new FormData(form);
    const done = await run(async () => {
      await api("/api/v1/users", {
        body: {
          name: String(f.get("name") ?? "").trim(),
          email: String(f.get("email") ?? "").trim(),
          password: String(f.get("password") ?? ""),
          role: String(f.get("role") ?? "CASHIER"),
          branchId: String(f.get("branchId") ?? ""),
          pin: str(f.get("pin")) ?? undefined,
        },
      });
      await load();
      return true;
    }, "Staff account created");
    if (done) form.reset();
  }

  async function saveBusiness(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    await run(async () => {
      await api("/api/v1/business", {
        method: "PATCH",
        body: {
          name: String(f.get("name") ?? "").trim(),
          taxId: str(f.get("taxId")),
          currencySymbol: currency.trim() || "$",
          timezone: String(f.get("timezone") ?? "").trim() || "UTC",
          defaultTaxRate: Number(f.get("defaultTaxRate") ?? 0),
          logoUrl,
          brandFont,
          brandColor,
          receiptFont,
          receiptPaperWidth: paperWidth,
          receiptAutoPrint: autoPrint,
          phone: str(f.get("phone")),
          email: str(f.get("email")),
          address: str(f.get("address")),
          tagline: str(f.get("tagline")),
          about: str(f.get("about")),
          receiptHeader: str(header),
          receiptFooter: str(footer),
          allowNegativeStock: allowNegative,
          allowOfflinePinSwitch: offlinePin,
        },
      });
      await load();
      return true;
    }, "Business profile saved");
  }

  const preview: ReceiptData | null = biz
    ? {
        receiptNumber: "SAMPLE-0001",
        createdAt: new Date().toISOString(),
        businessName: biz.name,
        logoUrl,
        receiptHeader: header || null,
        receiptFooter: footer || null,
        branchName: biz.branches[0]?.name,
        cashierName: "Cashier",
        currency,
        items: [
          { name: "Sample item", quantity: 2, unitPrice: 250, lineTotal: 500 },
          { name: "Another item", quantity: 1, unitPrice: 300, lineTotal: 300 },
        ],
        subtotal: 800,
        tax: 0,
        discount: 0,
        total: 800,
        payments: [{ method: "CASH", amount: 800 }],
        change: 0,
        receiptFont,
        paperWidth,
      }
    : null;

  return (
    <div className="space-y-6">
      {error && <p role="alert" className="rounded bg-red-50 p-3 text-sm text-red-700">{error}</p>}
      {message && <p role="status" className="rounded bg-green-50 p-3 text-sm text-green-800">{message}</p>}

      {isAdmin && biz && (
        <div className="grid gap-6 xl:grid-cols-3">
          <div className="xl:col-span-2">
            <Card title="Staff accounts">
              <Table
                head={["Name", "Email", "Role", "Branch", "PIN", "Active", ""]}
                rows={users.map((u) => [
                  u.name,
                  u.email,
                  u.role.toLowerCase(),
                  branchName(u.branchId),
                  u.hasPin ? "Set" : "—",
                  u.isActive ? "Yes" : "No",
                  <button key="edit" onClick={() => setEditing(u)} className={btnGhost}>Edit</button>,
                ])}
              />
            </Card>
          </div>
          <Card title="Add staff">
            <form onSubmit={createUser} className="grid gap-3 text-sm">
              <input name="name" required placeholder="Full name" className={input} aria-label="Full name" />
              <input name="email" type="email" required placeholder="Email (used to sign in)" className={input} aria-label="Email" />
              <input name="password" type="password" required minLength={8} placeholder="Password (8+ characters)" className={input} aria-label="Password" />
              <select name="role" className={input} defaultValue="CASHIER" aria-label="Role">
                <option value="CASHIER">Cashier</option>
                <option value="MANAGER">Manager</option>
                <option value="ADMIN">Admin</option>
              </select>
              <select name="branchId" className={input} defaultValue={biz.branches[0]?.id} aria-label="Branch">
                {biz.branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
              </select>
              <input name="pin" inputMode="numeric" placeholder="Till PIN (4-6 digits, optional)" className={input} aria-label="PIN" />
              <button className={btn}>Create account</button>
            </form>
          </Card>
        </div>
      )}

      {isAdmin && biz && (
        <div className="grid gap-6 xl:grid-cols-3">
          <div className="xl:col-span-2">
            <Card title="Branches">
              <Table
                head={["Name", "Code", "Address", "Phone"]}
                rows={biz.branches.map((b) => [b.name, b.code, b.address ?? "—", b.phone ?? "—"])}
              />
              <p className="mt-3 text-xs text-slate-500">
                Each staff member sells from their own branch. Admins and managers can see every branch or one branch on the Reports tab.
              </p>
            </Card>
          </div>
          <Card title="Add branch">
            <form onSubmit={createBranch} className="grid gap-3 text-sm">
              <input name="name" required placeholder="Branch name, e.g. Harbour Street" className={input} aria-label="Branch name" />
              <input name="code" required placeholder="Short code, e.g. HARBOUR" maxLength={12} className={input} aria-label="Branch code" />
              <input name="address" placeholder="Address (optional)" className={input} aria-label="Branch address" />
              <input name="phone" placeholder="Phone (optional)" className={input} aria-label="Branch phone" />
              <p className="text-xs text-slate-500">The code is printed on receipts, so keep it short and unique.</p>
              <button className={btn}>Add branch</button>
            </form>
          </Card>
        </div>
      )}

      {biz && (
        <form onSubmit={saveBusiness} className="grid gap-6 xl:grid-cols-2">
          <Card title="Business profile & branding">
            <div className="grid gap-3 text-sm">
              <div className="flex items-center gap-4">
                <div className="flex h-16 w-40 items-center justify-center overflow-hidden rounded-lg border border-dashed border-slate-300 bg-slate-50">
                  {logoUrl ? <img src={logoUrl} alt="Business logo" className="max-h-14 max-w-full object-contain" /> : <span className="text-slate-400">No logo</span>}
                </div>
                <div className="flex flex-col gap-2">
                  <label className={`${btnGhost} cursor-pointer ${isAdmin ? "" : "pointer-events-none opacity-50"}`}>
                    Upload logo
                    <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" className="hidden" disabled={!isAdmin} onChange={(e) => pickLogo(e.target.files?.[0])} />
                  </label>
                  {logoUrl && isAdmin && <button type="button" onClick={() => setLogoUrl(null)} className="text-left text-xs text-red-600 underline">Remove logo</button>}
                  <span className="text-xs text-slate-500">PNG, JPEG, WebP or GIF, up to 300 KB. Shown on the website, the POS and receipts.</span>
                </div>
              </div>
              <div className="grid gap-3 md:grid-cols-2">
                <label>Business name<input name="name" defaultValue={biz.name} required className={`${input} mt-1`} disabled={!isAdmin} /></label>
                <label>Tax ID<input name="taxId" defaultValue={biz.taxId ?? ""} className={`${input} mt-1`} disabled={!isAdmin} /></label>
                <label>
                  Currency symbol
                  <input value={currency} onChange={(e) => setCurrency(e.target.value)} maxLength={4} className={`${input} mt-1`} disabled={!isAdmin} />
                  <span className="text-xs text-slate-500">Used on the POS, receipts and the website, e.g. $, €, £, ₦.</span>
                </label>
                <label>
                  Default tax rate (%)
                  <input name="defaultTaxRate" type="number" step="0.01" min={0} max={100} defaultValue={Number(biz.defaultTaxRate)} className={`${input} mt-1`} disabled={!isAdmin} />
                </label>
                <label>
                  Time zone (reports and day totals)
                  <input name="timezone" defaultValue={biz.timezone} placeholder="e.g. Africa/Lagos" className={`${input} mt-1`} disabled={!isAdmin} />
                </label>
                <label>
                  Website & POS font
                  <select value={brandFont} onChange={(e) => setBrandFont(e.target.value as BrandFontKey)} className={`${input} mt-1`} disabled={!isAdmin}>
                    {Object.entries(BRAND_FONTS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
                  </select>
                </label>
                <div>
                  <span className="block text-sm">Brand colour</span>
                  <div className="mt-1 flex flex-wrap items-center gap-3">
                    <input
                      type="color"
                      value={brandColor}
                      onChange={(e) => setBrandColor(e.target.value)}
                      disabled={!isAdmin}
                      aria-label="Brand colour"
                      className="h-9 w-14 cursor-pointer rounded border border-slate-300 bg-white p-1 disabled:cursor-not-allowed"
                    />
                    <span className="rounded-lg px-4 py-2 text-sm font-semibold text-white" style={{ background: brandColor }}>Sample button</span>
                    <code className="text-xs text-slate-500">{brandColor}</code>
                  </div>
                  <span className="mt-1 block text-xs text-slate-500">Buttons, headers and links in the POS, back office and website. Choose a fairly dark colour so the white text stays readable.</span>
                </div>
                <label>Phone<input name="phone" defaultValue={biz.phone ?? ""} className={`${input} mt-1`} disabled={!isAdmin} /></label>
                <label>Email<input name="email" type="email" defaultValue={biz.email ?? ""} className={`${input} mt-1`} disabled={!isAdmin} /></label>
                <label className="md:col-span-2">Address<input name="address" defaultValue={biz.address ?? ""} className={`${input} mt-1`} disabled={!isAdmin} /></label>
                <label>Tagline (website)<input name="tagline" defaultValue={biz.tagline ?? ""} className={`${input} mt-1`} disabled={!isAdmin} /></label>
                <label className="md:col-span-2">About (website)<textarea name="about" rows={3} defaultValue={biz.about ?? ""} className={`${input} mt-1`} disabled={!isAdmin} /></label>
              </div>
            </div>
          </Card>

          <Card title="Receipts & printing">
            <div className="grid gap-3 text-sm md:grid-cols-2">
              <label>
                Receipt font
                <select value={receiptFont} onChange={(e) => setReceiptFont(e.target.value as ReceiptFontKey)} className={`${input} mt-1`} disabled={!isAdmin}>
                  {Object.entries(RECEIPT_FONTS).map(([k, v]) => <option key={k} value={k}>{v.label}</option>)}
                </select>
              </label>
              <label>
                Paper width
                <select value={paperWidth} onChange={(e) => setPaperWidth(Number(e.target.value) === 58 ? 58 : 80)} className={`${input} mt-1`} disabled={!isAdmin}>
                  <option value={80}>80 mm (standard thermal)</option>
                  <option value={58}>58 mm (narrow thermal)</option>
                </select>
              </label>
              <label>Receipt header<input value={header} onChange={(e) => setHeader(e.target.value)} className={`${input} mt-1`} disabled={!isAdmin} /></label>
              <label>Receipt footer<input value={footer} onChange={(e) => setFooter(e.target.value)} className={`${input} mt-1`} disabled={!isAdmin} /></label>
              <label className="flex items-center gap-2 md:col-span-2">
                <input type="checkbox" checked={autoPrint} onChange={(e) => setAutoPrint(e.target.checked)} disabled={!isAdmin} />
                Print the receipt automatically after each sale (opens the print dialog)
              </label>
              <div className="md:col-span-2 rounded-lg bg-slate-50 p-3 text-xs text-slate-600">
                <p className="font-semibold text-slate-700">Choosing the printer</p>
                <p className="mt-1">A web page cannot pick a printer on its own. When the print dialog opens, choose your receipt printer, set paper size to match the width above, and set margins to none. Most browsers remember these per printer.</p>
                <p className="mt-1">Direct ESC/POS printing to a USB or network thermal printer needs a small print agent on the till computer. That is not part of this app yet.</p>
              </div>
              {isAdmin && (
                <div className="flex flex-wrap gap-2 md:col-span-2">
                  <button type="button" onClick={() => window.print()} className={btnGhost}>Print test receipt</button>
                </div>
              )}
            </div>
            {preview && (
              <div className="mt-4 max-h-[420px] overflow-y-auto rounded-lg border border-slate-200 bg-white p-2">
                <p className="mb-2 text-center text-xs text-slate-500">Preview</p>
                <Receipt r={preview} />
              </div>
            )}
          </Card>

          <Card title="Stock and tills">
            <div className="grid gap-4 text-sm">
              <label className="flex items-start gap-2">
                <input type="checkbox" className="mt-1" checked={allowNegative} onChange={(e) => setAllowNegative(e.target.checked)} disabled={!isAdmin} />
                <span>
                  Keep selling when stock on hand runs out
                  <span className="block text-xs text-slate-500">
                    On: a sale is never refused, and stock can show below zero until you count and adjust it. Off: a sale that would take stock below zero is refused.
                    Offline sales are always kept, because the goods have already changed hands.
                  </span>
                </span>
              </label>
              <label className="flex items-start gap-2">
                <input type="checkbox" className="mt-1" checked={offlinePin} onChange={(e) => setOfflinePin(e.target.checked)} disabled={!isAdmin} />
                <span>
                  Allow cashier PIN switching while offline
                  <span className="block text-xs text-slate-500">
                    Tills keep a slow, salted check of each cashier&apos;s PIN, so they can switch cashiers without a connection. A PIN set before this option existed must be entered again to work offline.
                    Anyone with access to a till can try PIN guesses offline, so use 6-digit PINs and keep this off unless you need it.
                  </span>
                </span>
              </label>
            </div>
          </Card>

          {isAdmin && <button className={`${btn} xl:col-span-2`}>Save business profile</button>}
        </form>
      )}
      {isAdmin && <EmailSettings />}

      {editing && biz && (
        <UserEditModal
          user={editing}
          branches={biz.branches}
          onClose={() => setEditing(null)}
          onSaved={() => {
            setEditing(null);
            run(load, "Staff account updated");
          }}
        />
      )}
    </div>
  );
}

function UserEditModal({ user, branches, onSaved, onClose }: { user: User; branches: Branch[]; onSaved: () => void; onClose: () => void }) {
  const [form, setForm] = useState({
    name: user.name,
    role: user.role as Role,
    branchId: user.branchId,
    isActive: user.isActive,
    password: "",
    pin: "",
  });
  const { error, run } = useAction();

  async function save(e: React.FormEvent) {
    e.preventDefault();
    await run(async () => {
      // Only send password and PIN when they were typed, so saving other fields leaves them alone.
      const body: Record<string, unknown> = {
        name: form.name.trim(),
        role: form.role,
        branchId: form.branchId,
        isActive: form.isActive,
      };
      if (form.password) body.password = form.password;
      if (form.pin) body.pin = form.pin;
      await api(`/api/v1/users/${user.id}`, { method: "PATCH", body });
      onSaved();
    });
  }

  return (
    <Modal title={`Edit ${user.name}`} onClose={onClose}>
      <form onSubmit={save} className="grid gap-3 text-sm">
        <p className="text-slate-500">Sign-in email: {user.email}</p>
        <label>Name<input required value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} className={`${input} mt-1`} /></label>
        <div className="grid grid-cols-2 gap-3">
          <label>
            Role
            <select value={form.role} onChange={(e) => setForm({ ...form, role: e.target.value as Role })} className={`${input} mt-1`}>
              <option value="CASHIER">Cashier</option>
              <option value="MANAGER">Manager</option>
              <option value="ADMIN">Admin</option>
            </select>
          </label>
          <label>
            Branch
            <select value={form.branchId} onChange={(e) => setForm({ ...form, branchId: e.target.value })} className={`${input} mt-1`}>
              {branches.map((b) => <option key={b.id} value={b.id}>{b.name}</option>)}
            </select>
          </label>
        </div>
        <label className="flex items-center gap-2">
          <input type="checkbox" checked={form.isActive} onChange={(e) => setForm({ ...form, isActive: e.target.checked })} />
          Account is active (can sign in)
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label>
            Reset password
            <input type="password" minLength={8} value={form.password} onChange={(e) => setForm({ ...form, password: e.target.value })} placeholder="Leave blank to keep" className={`${input} mt-1`} />
          </label>
          <label>
            Set till PIN
            <input inputMode="numeric" value={form.pin} onChange={(e) => setForm({ ...form, pin: e.target.value })} placeholder={user.hasPin ? "PIN is set; enter to change" : "4-6 digits"} className={`${input} mt-1`} />
          </label>
        </div>
        <p className="text-xs text-slate-500">You cannot deactivate or demote your own account. A PIN can be changed but not removed.</p>
        {error && <p role="alert" className="text-sm text-red-600">{error}</p>}
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onClose} className={btnGhost}>Cancel</button>
          <button className={btn}>Save</button>
        </div>
      </form>
    </Modal>
  );
}
