// End-to-end API test against the running app. Run against a freshly seeded database.
const BASE = process.env.BASE ?? "http://127.0.0.1:3100";
let passed = 0, failed = 0;
const fails = [];

function check(name, cond, extra) {
  if (cond) { passed++; console.log("PASS", name); }
  else { failed++; fails.push(name); console.log("FAIL", name, extra !== undefined ? JSON.stringify(extra).slice(0, 400) : ""); }
}

class Client {
  constructor(label) { this.label = label; this.cookies = {}; }
  async req(method, path, body, headers = {}) {
    const h = { "content-type": "application/json", ...headers };
    const ck = Object.entries(this.cookies).map(([k, v]) => `${k}=${v}`).join("; ");
    if (ck) h.cookie = ck;
    const res = await fetch(BASE + path, { method, headers: h, body: body !== undefined ? JSON.stringify(body) : undefined, redirect: "manual" });
    for (const sc of res.headers.getSetCookie()) {
      const [kv] = sc.split(";");
      const i = kv.indexOf("=");
      const name = kv.slice(0, i), val = kv.slice(i + 1);
      if (val === "") delete this.cookies[name]; else this.cookies[name] = val;
    }
    const json = await res.json().catch(() => null);
    return { status: res.status, body: json, data: json?.data, error: json?.error };
  }
  get(p) { return this.req("GET", p); }
  post(p, b) { return this.req("POST", p, b ?? {}); }
  patch(p, b) { return this.req("PATCH", p, b ?? {}); }
  del(p) { return this.req("DELETE", p); }
}

const admin = new Client("admin");
const cashier = new Client("cashier");

async function main() {
  // ---------- Auth ----------
  let r = await admin.post("/api/v1/auth/login", { email: "admin@example.com", password: "wrong-password" });
  check("login rejects wrong password with 401", r.status === 401, r);
  r = await admin.post("/api/v1/auth/login", { email: "admin@example.com", password: "ChangeMeNow!2026" });
  check("admin login succeeds and sets access + refresh cookies", r.status === 200 && admin.cookies.pos_session && admin.cookies.pos_refresh, r);
  r = await cashier.post("/api/v1/auth/login", { email: "cashier@example.com", password: "ChangeMeNow!2026" });
  check("cashier login succeeds", r.status === 200 && r.data.role === "CASHIER", r);
  r = await cashier.get("/api/v1/auth/me");
  check("/auth/me returns the cashier", r.status === 200 && r.data.role === "CASHIER", r);

  // ---------- RBAC on products ----------
  r = await admin.get("/api/v1/products?active=all");
  const products = r.data;
  check("admin product list includes cost price", products.length === 10 && products.every((p) => "costPrice" in p), r.status);
  const bySku = Object.fromEntries(products.map((p) => [p.sku, p]));
  const cashierProducts = (await cashier.get("/api/v1/products")).data;
  check("cashier product list strips cost price", cashierProducts.length === 10 && cashierProducts.every((p) => !("costPrice" in p)));

  r = await cashier.post("/api/v1/products", { sku: "X-1", name: "Nope", sellingPrice: 100 });
  check("cashier cannot create products (403)", r.status === 403, r);
  r = await cashier.get("/api/v1/stock/ledger");
  check("cashier cannot read the stock ledger (403)", r.status === 403, r);
  r = await cashier.get("/api/v1/reports/summary");
  check("cashier cannot read profit reports (403)", r.status === 403, r);
  r = await cashier.get("/api/v1/users");
  check("cashier cannot list staff (403)", r.status === 403, r);

  // ---------- Public catalogue ----------
  const pub = await fetch(BASE + "/api/v1/public/products").then((x) => x.json());
  check("public catalogue returns only website items (8 seeded)", pub.data.length === 8, pub.data?.length);
  check("public catalogue never exposes cost price or exact stock", pub.data.every((p) => !("costPrice" in p) && !("stock" in p)));

  // ---------- Shift guard ----------
  r = await cashier.post("/api/v1/sales", { clientSaleUuid: "no-shift-sale-0001", items: [{ productId: bySku["BK-001"].id, quantity: 1 }], payments: [{ method: "CASH", amount: 1000 }] });
  check("sale is blocked without an open shift (409)", r.status === 409, r);
  r = await cashier.post("/api/v1/shifts", { openingFloat: 10000 });
  check("cashier opens a shift with a 100.00 float", r.status === 201 && r.data.openingFloat === 10000, r);
  const shiftId = r.data?.id;
  r = await cashier.post("/api/v1/shifts", { openingFloat: 0 });
  check("second open shift on same register is refused (409)", r.status === 409, r);

  // ---------- Sales ----------
  const espressoStart = bySku["DR-001"].stock;
  const cinnStart = bySku["BK-001"].stock;
  const oj = bySku["DR-003"];

  // A: cash, change due
  const saleA = { clientSaleUuid: "sale-A-0000001", shiftId, items: [{ productId: bySku["BK-001"].id, quantity: 1 }], payments: [{ method: "CASH", amount: 1000 }] };
  r = await cashier.post("/api/v1/sales", saleA);
  check("sale A created (201)", r.status === 201, r);
  check("sale A totals: subtotal 435, tax 61, total 496", r.data?.subtotal === 435 && r.data?.taxTotal === 61 && r.data?.grandTotal === 496, r.data);
  check("sale A change is 504", r.data?.changeGiven === 504, r.data?.changeGiven);
  const saleAId = r.data?.id;

  // Idempotency: same uuid again
  r = await cashier.post("/api/v1/sales", saleA);
  check("resending the same sale is idempotent (200, duplicate flag)", r.status === 200 && r.data.duplicate === true && r.data.id === saleAId, r);

  // B: split payment, espresso x2
  const saleB = { clientSaleUuid: "sale-B-0000002", shiftId, items: [{ productId: bySku["DR-001"].id, quantity: 2 }], payments: [{ method: "CARD", amount: 300 }, { method: "CASH", amount: 300 }] };
  r = await cashier.post("/api/v1/sales", saleB);
  check("split sale B created", r.status === 201, r);
  check("split sale B totals: 500 net + 70 tax = 570", r.data?.grandTotal === 570 && r.data?.taxTotal === 70, r.data);
  check("split sale B: payment method SPLIT and change 30", r.data?.paymentMethod === "SPLIT" && r.data?.changeGiven === 30, r.data);
  const saleBId = r.data?.id;
  const saleBItem = r.data?.items[0].id;

  // Customer for credit
  r = await admin.post("/api/v1/customers", { name: "Test Co", creditLimit: 1000 });
  check("admin creates a customer with a 10.00 credit limit", r.status === 201, r);
  const custId = r.data.id;

  // C: credit sale without customer refused
  r = await cashier.post("/api/v1/sales", { clientSaleUuid: "sale-C-noc-0003", shiftId, items: [{ productId: oj.id, quantity: 1 }], payments: [{ method: "CREDIT", amount: 420 }] });
  check("credit sale without a customer is refused (422)", r.status === 422, r);

  // C: credit sale OK
  const saleC = { clientSaleUuid: "sale-C-0000004", shiftId, customerId: custId, items: [{ productId: oj.id, quantity: 1 }], payments: [{ method: "CREDIT", amount: 420 }] };
  r = await cashier.post("/api/v1/sales", saleC);
  check("credit sale C created", r.status === 201 && r.data.grandTotal === 420, r);
  const saleCId = r.data?.id;
  const saleCItem = r.data?.items[0].id;

  // Over the limit: 420 owed + espresso x4 (1140) > 1000
  r = await cashier.post("/api/v1/sales", { clientSaleUuid: "sale-over-limit-5", shiftId, customerId: custId, items: [{ productId: bySku["DR-001"].id, quantity: 4 }], payments: [{ method: "CREDIT", amount: 1140 }] });
  check("credit sale over the limit is refused (422)", r.status === 422 && /limit/i.test(r.error?.message ?? ""), r);

  // E: credit sale to be voided later
  const saleE = { clientSaleUuid: "sale-E-0000006", shiftId, customerId: custId, items: [{ productId: bySku["BK-001"].id, quantity: 1 }], payments: [{ method: "CREDIT", amount: 496 }] };
  r = await cashier.post("/api/v1/sales", saleE);
  check("credit sale E created (balance 916 of 1000)", r.status === 201, r);
  const saleEId = r.data?.id;
  r = await admin.get(`/api/v1/customers/${custId}`);
  check("customer balance is 916 after sales C and E", r.data?.creditBalance === 916, r.data?.creditBalance);

  // ---------- Offline sync ----------
  const offlineOk = { clientSaleUuid: "offline-F-000007", items: [{ productId: bySku["DR-001"].id, quantity: 1, unitPrice: 250, discount: 0 }], payments: [{ method: "CARD", amount: 285 }], offlineCreatedAt: new Date(Date.now() - 60000).toISOString() };
  const offlineBad = { clientSaleUuid: "offline-G-000008", items: [{ productId: "does-not-exist", quantity: 1 }], payments: [{ method: "CASH", amount: 100 }], offlineCreatedAt: new Date(Date.now() - 30000).toISOString() };
  const offlineDup = { ...saleA, offlineCreatedAt: new Date(Date.now() - 90000).toISOString() };
  r = await cashier.post("/api/v1/pos/sync", { sales: [offlineBad, offlineOk, offlineDup] });
  const res = Object.fromEntries((r.data?.results ?? []).map((x) => [x.clientSaleUuid, x]));
  check("sync: valid offline sale is synced", res["offline-F-000007"]?.status === "synced", r);
  check("sync: sale with unknown product is marked failed, not dropped", res["offline-G-000008"]?.status === "failed", r);
  check("sync: already-synced sale is reported duplicate, not double-counted", res["sale-A-0000001"]?.status === "duplicate", r);
  r = await cashier.post("/api/v1/pos/sync", { sales: [offlineOk] });
  check("sync: re-sending a synced sale creates nothing new", r.data?.results?.[0]?.status === "duplicate", r);

  // ---------- Refunds ----------
  r = await cashier.post(`/api/v1/sales/${saleBId}/refund`, { items: [{ saleItemId: saleBItem, quantity: 1 }], method: "CASH", reason: "Customer returned one" });
  check("manager-only: cashier refund is forbidden (403)", r.status === 403, r);
  r = await admin.post(`/api/v1/sales/${saleBId}/refund`, { items: [{ saleItemId: saleBItem, quantity: 1 }], method: "CASH", reason: "Customer returned one" });
  check("partial refund of 1 espresso returns 285", r.status === 200 && r.data.refundedTotal === 285 && r.data.status === "COMPLETED", r);
  r = await admin.post(`/api/v1/sales/${saleBId}/refund`, { items: [{ saleItemId: saleBItem, quantity: 1 }], method: "CASH", reason: "Second unit" });
  check("refunding the rest returns exactly 570 total and marks the sale REFUNDED", r.status === 200 && r.data.refundedTotal === 570 && r.data.status === "REFUNDED", r);
  r = await admin.post(`/api/v1/sales/${saleBId}/refund`, { items: [{ saleItemId: saleBItem, quantity: 1 }], method: "CASH", reason: "Too many" });
  check("refunding beyond the quantity sold is refused (422)", r.status === 422, r);

  // Credit refund to account: C fully refunded to the customer's account
  r = await admin.post(`/api/v1/sales/${saleCId}/refund`, { items: [{ saleItemId: saleCItem, quantity: 1 }], method: "CREDIT", reason: "Goods returned" });
  check("refund to account reduces the customer's balance by 420", r.status === 200 && r.data.refundedTotal === 420, r);
  r = await admin.get(`/api/v1/customers/${custId}`);
  check("customer balance is 496 after credit refund", r.data?.creditBalance === 496, r.data?.creditBalance);

  // ---------- Void ----------
  r = await cashier.post(`/api/v1/sales/${saleEId}/void`, { reason: "Entered in error" });
  check("cashier cannot void (403)", r.status === 403, r);
  r = await admin.post(`/api/v1/sales/${saleEId}/void`, { reason: "Entered in error" });
  check("manager voids credit sale E and it is marked VOIDED", r.status === 200 && r.data.status === "VOIDED", r);
  r = await admin.get(`/api/v1/customers/${custId}`);
  check("voiding E reverses its credit: balance back to 0", r.data?.creditBalance === 0, r.data?.creditBalance);

  // ---------- Stock ----------
  r = await admin.get("/api/v1/products?active=all");
  const now = Object.fromEntries(r.data.map((p) => [p.sku, p]));
  // espresso: -2 (B) -1 (offline F) +2 (refunds) = -1 ; cinnamon: -1 (A) -1 (E) +1 (void E) = -1
  check("espresso stock reconciles: start - 1", now["DR-001"].stock === espressoStart - 1, { start: espressoStart, now: now["DR-001"].stock });
  check("cinnamon stock reconciles: start - 1", now["BK-001"].stock === cinnStart - 1, { start: cinnStart, now: now["BK-001"].stock });

  r = await admin.post("/api/v1/stock/adjust", { productId: bySku["DR-001"].id, quantity: -1, movementType: "DAMAGE", notes: "Broken cup" });
  check("damage write-off records a ledger entry", r.status === 201 && r.data.onHand === espressoStart - 2, r);
  r = await admin.post("/api/v1/stock/adjust", { productId: bySku["DR-001"].id, quantity: -9999, movementType: "ADJUSTMENT", notes: "Count" });
  check("adjustment cannot make stock negative (422)", r.status === 422, r);
  r = await admin.post("/api/v1/stock/adjust", { productId: bySku["DR-001"].id, quantity: 5, movementType: "PURCHASE_RECEIPT", unitCost: 90, notes: "Delivery" });
  check("receiving stock also updates the cost price", r.status === 201, r);
  r = await admin.get("/api/v1/products?active=all");
  check("cost price updated to 90 after receiving", r.data.find((p) => p.sku === "DR-001").costPrice === 90);
  r = await admin.get("/api/v1/stock/ledger?productId=" + bySku["DR-001"].id);
  check("ledger has entries for the espresso product", r.status === 200 && r.data.length >= 5, r.data?.length);

  // ---------- Customer payment on account ----------
  r = await admin.post(`/api/v1/customers/${custId}/payments`, { amount: 99999, method: "CASH" });
  check("payment on account cannot exceed the balance (422)", r.status === 422, r);
  // Balance is 0 now, so take a fresh credit sale first
  r = await cashier.post("/api/v1/sales", { clientSaleUuid: "sale-H-0000009", shiftId, customerId: custId, items: [{ productId: oj.id, quantity: 2 }], payments: [{ method: "CREDIT", amount: 840 }] });
  check("credit sale H of 840 on the account", r.status === 201, r);
  r = await cashier.post(`/api/v1/customers/${custId}/payments`, { amount: 100, method: "CASH", notes: "Part payment" });
  check("cash payment of 100 on account is accepted", r.status === 201 && r.data.creditBalance === 740, r);

  // ---------- Reports ----------
  const start = new Date(); start.setHours(0, 0, 0, 0);
  const from = encodeURIComponent(start.toISOString());
  const to = encodeURIComponent(new Date(Date.now() + 60000).toISOString());
  r = await admin.get(`/api/v1/reports/summary?from=${from}&to=${to}`);
  const rep = r.data;
  check("report returns totals", r.status === 200 && rep?.totals, r);
  // Live sales: A (435 net, 61 tax), F (250 net, 35 tax), H (840 gross => 2 OJ net 840, tax 0), plus B and C fully refunded, E voided.
  check("report: revenue ex tax = 435 + 250 + 840 = 1525", rep?.totals.revenueExTax === 1525, rep?.totals);
  check("report: tax collected = 61 + 35 = 96", rep?.totals.tax === 96, rep?.totals);
  check("report: takings incl. tax = 1621", rep?.totals.takings === 1621, rep?.totals);
  check("report: cost = 180 (cinnamon) + 60 (espresso at sale) + 440 (2 OJ) = 680", rep?.totals.cost === 680, rep?.totals.cost);
  check("report: gross profit = 1525 - 680 = 845", rep?.totals.grossProfit === 845, rep?.totals.grossProfit);
  check("report: refunds total 990 (B 570 + C 420)", rep?.totals.refunds === 990, rep?.totals.refunds);
  check("report: transactions = A, B, C, F, H (E voided excluded)", rep?.totals.transactions === 5, rep?.totals.transactions);
  check("report includes a tax-by-rate breakdown", Array.isArray(rep?.taxByRate) && rep.taxByRate.length >= 2);
  check("report includes category and payment method breakdowns", rep?.categories?.length > 0 && rep?.paymentMethods?.length > 0);
  check("report includes cashier performance", rep?.cashiers?.[0]?.name === "Cashier", rep?.cashiers);

  r = await admin.get("/api/v1/dashboard");
  check("dashboard agrees with the report (takings)", r.data?.todayRevenue === rep?.totals.takings, { dash: r.data?.todayRevenue, rep: rep?.totals.takings });

  r = await admin.get(`/api/v1/reports/transactions?from=${from}&to=${to}`);
  check("transactions export lists all receipts including voided", r.status === 200 && r.data.length === 6, r.data?.length);

  // ---------- Cash-up ----------
  // Expected cash: float 10000 + A 496 + B cash 270 - B refunds cash 570 + account cash 100 = 10296
  r = await cashier.post("/api/v1/shifts/close", { actualCash: 10290 });
  check("shift closes with expected cash 102.96", r.status === 200 && r.data.expectedCash === 10296, r);
  check("variance is -6.00 when 102.90 is counted", r.data?.variance === -6, r.data);

  r = await cashier.post("/api/v1/sales", { clientSaleUuid: "after-close-sale-1", shiftId, items: [{ productId: oj.id, quantity: 1 }], payments: [{ method: "CASH", amount: 500 }] });
  check("selling after shift close is refused (409)", r.status === 409, r);

  // ---------- Catalogue & settings ----------
  r = await admin.post("/api/v1/products", { sku: "NEW-1", name: "New Item", sellingPrice: 300, costPrice: 100, taxRate: 14, barcode: "600000000099" });
  check("create product with barcode", r.status === 201, r);
  const newId = r.data?.id;
  r = await admin.post("/api/v1/products", { sku: "NEW-2", name: "Dup barcode", sellingPrice: 300, barcode: "600000000099" });
  check("duplicate barcode is refused (409)", r.status === 409, r);
  r = await admin.patch(`/api/v1/products/${newId}`, { sellingPrice: 350, isPublicOnWebsite: true });
  check("edit product price and website flag", r.status === 200 && r.data.sellingPrice === 350 && r.data.isPublicOnWebsite === true, r);
  r = await admin.post("/api/v1/categories", { name: "Temporary" });
  const catId = r.data?.id;
  r = await admin.patch(`/api/v1/categories/${catId}`, { name: "Renamed" });
  check("rename a category", r.status === 200 && r.data.name === "Renamed", r);
  r = await admin.del(`/api/v1/categories/${catId}`);
  check("delete an empty category", r.status === 200, r);
  r = await admin.patch("/api/v1/business", { defaultTaxRate: 14, tagline: "Test tagline" });
  check("business settings save default tax rate", r.status === 200 && Number(r.data.defaultTaxRate) === 14, r);
  r = await fetch(BASE + "/api/v1/inquiries", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ name: "Ann", email: "ann@example.com", message: "Do you open Sundays?" }) });
  check("public contact inquiry is accepted (201)", r.status === 201);
  r = await admin.get("/api/v1/inquiries");
  check("back office can read inquiries", r.status === 200 && r.data.length >= 1, r);

  // ---------- Staff ----------
  r = await admin.post("/api/v1/users", { name: "Temp Staff", email: "temp@example.com", password: "TempPass123!", role: "CASHIER", branchId: (await admin.get("/api/v1/auth/me")).data.branch.id, pin: "5555" });
  check("admin creates a staff account", r.status === 201, r);
  const tempId = r.data?.id;
  const temp = new Client("temp");
  r = await temp.post("/api/v1/auth/login", { email: "temp@example.com", password: "TempPass123!" });
  check("new staff member can log in", r.status === 200, r);
  r = await admin.patch(`/api/v1/users/${tempId}`, { isActive: false });
  check("admin deactivates staff account", r.status === 200 && r.data.isActive === false, r);
  const temp2 = new Client("temp2");
  r = await temp2.post("/api/v1/auth/login", { email: "temp@example.com", password: "TempPass123!" });
  check("deactivated staff can no longer log in (401)", r.status === 401, r);
  r = await admin.patch(`/api/v1/users/${(await admin.get("/api/v1/auth/me")).data.id}`, { isActive: false });
  check("admin cannot deactivate their own account (409)", r.status === 409, r);

  // ---------- Refresh and PIN switch ----------
  const oldRefresh = cashier.cookies.pos_refresh;
  r = await cashier.post("/api/v1/auth/refresh", {});
  check("refresh issues a new access token and rotates the refresh token", r.status === 200 && cashier.cookies.pos_refresh && cashier.cookies.pos_refresh !== oldRefresh, r);
  const reused = new Client("reuse");
  reused.cookies.pos_refresh = oldRefresh;
  r = await reused.post("/api/v1/auth/refresh", {});
  check("a used refresh token cannot be reused (401)", r.status === 401, r);

  r = await cashier.post("/api/v1/auth/pin-switch", { pin: "1234" });
  check("PIN switch on the terminal switches to the admin", r.status === 200 && r.data.name === "Admin", r);
  r = await cashier.get("/api/v1/auth/me");
  check("after PIN switch the session is the admin", r.data?.name === "Admin", r);
  r = await cashier.post("/api/v1/auth/refresh", {});
  check("refresh after PIN switch keeps the admin identity", r.status === 200 && r.data.name === "Admin", r);
  r = await cashier.post("/api/v1/auth/pin-switch", { pin: "9999" });
  check("unknown PIN is refused (401)", r.status === 401, r);

  // ---------- CRM: leads, pipeline, activities, convert ----------
  // A fresh cashier login: the `cashier` client above was switched to the admin identity by the PIN test.
  const cashierCrm = new Client("cashier-crm");
  await cashierCrm.post("/api/v1/auth/login", { email: "cashier@example.com", password: "ChangeMeNow!2026" });
  r = await cashierCrm.get("/api/v1/crm/leads");
  check("cashier cannot read the CRM pipeline (403)", r.status === 403, r);

  r = await admin.get("/api/v1/auth/me");
  const adminId = r.data.id;
  r = await admin.post("/api/v1/crm/leads", { name: "Ada Buyer", company: "Harbour Cafe", title: "Coffee for 40 staff", expectedRevenue: 250000, source: "Referral" });
  check("admin creates a lead in the New stage (201)", r.status === 201 && r.data.stage === "NEW", r);
  check("a new lead defaults to 10% and is owned by its creator", r.data?.probability === 10 && r.data?.ownerId === adminId, r.data);
  const leadA = r.data;
  r = await admin.post("/api/v1/crm/leads", { name: "Ben Supplier", title: "Espresso machine", expectedRevenue: 90000, stage: "WON" });
  check("a lead created as Won is closed at 100%", r.status === 201 && r.data.probability === 100 && r.data.closedAt !== null, r);
  r = await admin.post("/api/v1/crm/leads", { name: "X", title: "Nope" });
  check("a lead with a one-letter name is refused", r.status >= 400 && r.status < 500, r);

  r = await admin.patch(`/api/v1/crm/leads/${leadA.id}`, { stage: "QUALIFIED" });
  check("moving to Qualified sets the stage default of 25%", r.status === 200 && r.data.stage === "QUALIFIED" && r.data.probability === 25, r);
  r = await admin.patch(`/api/v1/crm/leads/${leadA.id}`, { stage: "PROPOSITION", probability: 40 });
  check("an explicit probability overrides the stage default", r.data?.probability === 40, r);
  r = await admin.patch(`/api/v1/crm/leads/${leadA.id}`, { stage: "LOST" });
  check("moving to Lost closes the lead at 0%", r.data?.closedAt && r.data?.probability === 0, r);
  r = await admin.patch(`/api/v1/crm/leads/${leadA.id}`, { stage: "QUALIFIED" });
  check("reopening a lost lead clears closedAt", r.data?.closedAt === null && r.data?.stage === "QUALIFIED", r);

  r = await admin.get("/api/v1/crm/leads?stage=QUALIFIED");
  check("the stage filter returns only leads in that stage", r.status === 200 && r.data.length >= 1 && r.data.every((l) => l.stage === "QUALIFIED"), r);
  r = await admin.get("/api/v1/crm/leads?q=harbour");
  check("search matches the company name, case-insensitively", r.status === 200 && r.data.some((l) => l.id === leadA.id), r.data);
  r = await admin.get("/api/v1/crm/leads/does-not-exist");
  check("an unknown lead is 404", r.status === 404, r);
  r = await admin.post("/api/v1/crm/leads", { name: "Cy Owner", title: "Test", ownerId: "not-a-real-user" });
  check("assigning a lead to a user outside the business is refused (422)", r.status === 422, r);

  const future = new Date(Date.now() + 86400000 * 3).toISOString();
  r = await admin.post("/api/v1/crm/activities", { leadId: leadA.id, type: "CALL", summary: "Ring about the tasting", dueAt: future });
  check("an activity is added to a lead (201, open)", r.status === 201 && r.data.done === false, r);
  const actFuture = r.data;
  r = await admin.post("/api/v1/crm/activities", { leadId: leadA.id, type: "MEETING", summary: "Overdue walkthrough", dueAt: "2020-01-01T10:00:00.000Z" });
  check("a past-due activity is accepted", r.status === 201, r);
  const actPast = r.data;
  r = await admin.get("/api/v1/crm/activities?scope=overdue");
  check("the overdue list shows the past-due activity only", r.status === 200 && r.data.some((a) => a.id === actPast.id) && !r.data.some((a) => a.id === actFuture.id), r);
  r = await admin.patch(`/api/v1/crm/activities/${actPast.id}`, { done: true });
  check("marking an activity done records doneAt", r.status === 200 && r.data.done === true && r.data.doneAt !== null, r);
  r = await admin.get("/api/v1/crm/activities?scope=overdue");
  check("a done activity leaves the overdue list", !r.data.some((a) => a.id === actPast.id), r);
  r = await admin.get(`/api/v1/crm/leads/${leadA.id}`);
  check("the lead detail lists its activities", r.status === 200 && r.data.activities.length === 2, r);
  r = await admin.del(`/api/v1/crm/activities/${actFuture.id}`);
  check("an activity can be deleted", r.status === 200, r);

  r = await cashierCrm.post(`/api/v1/crm/leads/${leadA.id}/convert`, {});
  check("a cashier cannot convert a lead (403)", r.status === 403, r);
  r = await admin.post(`/api/v1/crm/leads/${leadA.id}/convert`, {});
  check("converting a lead creates a customer named after the company (201)", r.status === 201 && r.data.customer.name === "Harbour Cafe" && r.data.lead.customerId === r.data.customer.id, r);
  r = await admin.post(`/api/v1/crm/leads/${leadA.id}/convert`, {});
  check("converting the same lead twice is refused (409)", r.status === 409, r);
  r = await admin.get("/api/v1/crm/owners");
  check("the owners list holds active staff with names and roles only", r.status === 200 && r.data.length >= 2 && r.data.every((u) => u.name && u.role && !("email" in u) && !("passwordHash" in u)), r);

  // ---------- Accounting: chart, journal, reversal, reports ----------
  r = await cashierCrm.get("/api/v1/accounts");
  check("cashier cannot read the chart of accounts (403)", r.status === 403, r);
  r = await admin.post("/api/v1/accounts/standard-chart", {});
  check("admin creates the standard chart (201, 15 accounts)", r.status === 201 && r.data.created === 15, r);
  r = await admin.post("/api/v1/accounts/standard-chart", {});
  check("the standard chart is refused once accounts exist (409)", r.status === 409, r);
  r = await admin.get("/api/v1/accounts");
  const codes = (r.data ?? []).map((a) => a.code);
  check("the chart is listed in code order", r.status === 200 && codes.length === 15 && codes.every((c, i) => i === 0 || c > codes[i - 1]), codes);
  const acct = Object.fromEntries((r.data ?? []).map((a) => [a.code, a.id]));
  r = await admin.post("/api/v1/accounts", { code: "1000", name: "Duplicate cash", type: "ASSET" });
  check("a duplicate account code is refused (409)", r.status === 409, r);
  r = await admin.post("/api/v1/accounts", { code: "bad code!", name: "Odd", type: "ASSET" });
  check("an account code with spaces is refused", r.status >= 400 && r.status < 500, r);
  r = await admin.post("/api/v1/accounts", { code: "1300", name: "Petty cash", type: "ASSET" });
  check("a new account can be added to the chart (201)", r.status === 201 && r.data.code === "1300", r);

  r = await admin.post("/api/v1/journal", { entryDate: "2026-06-01", memo: "Unbalanced test", lines: [
    { accountId: acct["1000"], debit: 1000 }, { accountId: acct["4000"], credit: 900 }] });
  check("an unbalanced entry is refused", r.status >= 400 && r.status < 500, r);
  r = await admin.post("/api/v1/journal", { entryDate: "2026-06-01", memo: "Both sides test", lines: [
    { accountId: acct["1000"], debit: 500, credit: 500 }, { accountId: acct["4000"], credit: 0 }] });
  check("a line with both a debit and a credit is refused", r.status >= 400 && r.status < 500, r);

  r = await admin.post("/api/v1/journal", { entryDate: "2026-06-01", memo: "Cash sales", lines: [
    { accountId: acct["1000"], debit: 50000 }, { accountId: acct["4000"], credit: 50000 }] });
  check("a balanced sales entry posts (201)", r.status === 201 && r.data.number > 0, r);
  const saleEntry = r.data;
  r = await admin.post("/api/v1/journal", { entryDate: "2026-06-05", memo: "June rent", lines: [
    { accountId: acct["6000"], debit: 20000 }, { accountId: acct["1000"], credit: 20000 }] });
  check("a rent entry posts and takes the next entry number", r.status === 201 && r.data.number === saleEntry.number + 1, r);

  r = await admin.patch(`/api/v1/accounts/${acct["4100"]}`, { isArchived: true });
  check("an account can be archived", r.status === 200 && r.data.isArchived === true, r);
  r = await admin.post("/api/v1/journal", { entryDate: "2026-06-02", memo: "To archived", lines: [
    { accountId: acct["1000"], debit: 100 }, { accountId: acct["4100"], credit: 100 }] });
  check("an archived account cannot take new entries (422)", r.status === 422, r);
  await admin.patch(`/api/v1/accounts/${acct["4100"]}`, { isArchived: false });

  r = await admin.get("/api/v1/accounting/reports?report=trial-balance&from=2026-06-01&to=2026-06-30");
  check("the June trial balance balances", r.status === 200 && r.data.balanced === true && r.data.totalDebit === 70000 && r.data.totalCredit === 70000, r);
  r = await admin.get("/api/v1/accounting/reports?report=profit-loss&from=2026-06-01&to=2026-06-30");
  check("the June profit and loss shows 30000 net profit", r.status === 200 && r.data.totalIncome === 50000 && r.data.totalExpenses === 20000 && r.data.netProfit === 30000, r);
  r = await admin.get("/api/v1/accounting/reports?report=ledger&accountId=" + acct["1000"] + "&from=2026-06-01&to=2026-06-30");
  check("the cash ledger carries a running balance", r.status === 200 && r.data.rows.length === 2 && r.data.rows[0].balance === 50000 && r.data.rows[1].balance === 30000 && r.data.closing === 30000, r);

  r = await admin.post(`/api/v1/journal/${saleEntry.id}/reverse`, {});
  check("a posted entry can be reversed (201)", r.status === 201 && r.data.reversesId === saleEntry.id && r.data.memo.startsWith("Reversal of JE-"), r);
  const reversalEntry = r.data;
  r = await admin.post(`/api/v1/journal/${saleEntry.id}/reverse`, {});
  check("reversing the same entry twice is refused (409)", r.status === 409, r);
  r = await admin.post(`/api/v1/journal/${reversalEntry.id}/reverse`, {});
  check("a reversal cannot be reversed (409)", r.status === 409, r);
  r = await admin.get("/api/v1/accounting/reports?report=balance-sheet&asOf=2099-12-31");
  check("the whole-book balance sheet balances after a reversal", r.status === 200 && r.data.balanced === true && r.data.totalAssets === -20000, r);
  r = await admin.get("/api/v1/accounting/reports?report=ledger&accountId=" + acct["1000"] + "&from=2000-01-01&to=2099-12-31");
  check("the cash ledger closes at -20000 once the sale is reversed", r.status === 200 && r.data.closing === -20000 && r.data.rows.length === 3, r);

  r = await cashierCrm.get("/api/v1/journal");
  check("cashier cannot read the journal (403)", r.status === 403, r);
  r = await admin.get("/api/v1/accounting/reports?report=trial-balance&from=2026-06-30&to=2026-06-01");
  check("a report with the from date after the to date is refused (400)", r.status === 400, r);
  r = await admin.get("/api/v1/accounting/reports?report=nonsense&from=2026-06-01&to=2026-06-30");
  check("an unknown report is refused (400)", r.status === 400, r);
  r = await admin.get("/api/v1/accounting/reports?report=balance-sheet");
  check("the balance sheet needs an as-of date (400)", r.status === 400, r);

  // ---------- HR: employees, attendance, leave ----------
  r = await cashierCrm.get("/api/v1/hr/employees");
  check("cashier cannot list employee records (403)", r.status === 403, r);
  r = await cashierCrm.get("/api/v1/auth/me");
  const cashierUserId = r.data.id;
  r = await admin.post("/api/v1/hr/employees", { name: "Casey Cashier", userId: cashierUserId, jobTitle: "Cashier", startDate: "2026-01-05" });
  check("admin creates an employee linked to the cashier login (201)", r.status === 201 && r.data.userId === cashierUserId, r);
  const casey = r.data;
  r = await admin.post("/api/v1/hr/employees", { name: "Morgan Manager", email: "" });
  check("admin creates an unlinked employee; a blank email is stored as none", r.status === 201 && r.data.email === null, r);
  const morgan = r.data;
  r = await admin.post("/api/v1/hr/employees", { name: "Second Casey", userId: cashierUserId });
  check("one login cannot be linked to two employees (409)", r.status === 409, r);
  r = await admin.post("/api/v1/hr/employees", { name: "Ghost", userId: "not-a-user" });
  check("linking to a login outside the business is refused (422)", r.status === 422, r);

  r = await admin.post("/api/v1/hr/leave-types", { name: "Annual leave", daysPerYear: 10 });
  check("admin creates a leave type (201)", r.status === 201 && r.data.daysPerYear === 10, r);
  const annual = r.data;
  r = await admin.post("/api/v1/hr/leave-types", { name: "Archive me", daysPerYear: 2 });
  const archiveMe = r.data;
  r = await cashierCrm.get("/api/v1/hr/leave-types");
  check("cashier sees the active leave types", r.status === 200 && r.data.some((t) => t.id === annual.id), r);

  r = await admin.post("/api/v1/hr/attendance/check-in", {});
  check("a login with no employee record cannot check in (422)", r.status === 422, r);
  r = await cashierCrm.post("/api/v1/hr/attendance/check-in", {});
  check("the cashier checks in (201, not yet out)", r.status === 201 && r.data.checkOut === null, r);
  r = await cashierCrm.post("/api/v1/hr/attendance/check-in", {});
  check("a second check-in the same day is refused (409)", r.status === 409, r);
  r = await cashierCrm.post("/api/v1/hr/attendance/check-out", {});
  check("the cashier checks out (200)", r.status === 200 && r.data.checkOut !== null, r);
  r = await cashierCrm.post("/api/v1/hr/attendance/check-out", {});
  check("a second check-out is refused (409)", r.status === 409, r);
  r = await cashierCrm.get("/api/v1/hr/attendance?from=2000-01-01&to=2099-12-31");
  check("the cashier sees only their own attendance", r.status === 200 && r.data.length === 1 && r.data[0].employee.id === casey.id, r);
  r = await admin.get("/api/v1/hr/attendance?from=2000-01-01&to=2099-12-31");
  check("admin sees the attendance record", r.status === 200 && r.data.length >= 1, r);
  r = await admin.get("/api/v1/hr/attendance?from=2026-06-30&to=2026-06-01");
  check("attendance with the from date after the to date is refused (400)", r.status === 400, r);

  r = await cashierCrm.post("/api/v1/hr/leave-requests", { leaveTypeId: annual.id, startDate: "2026-06-08", endDate: "2026-06-10", reason: "Family wedding" });
  check("the cashier requests three days of leave (201, pending)", r.status === 201 && r.data.days === 3 && r.data.status === "PENDING", r);
  const reqOne = r.data;
  r = await cashierCrm.post("/api/v1/hr/leave-requests", { leaveTypeId: annual.id, startDate: "2026-06-09", endDate: "2026-06-11" });
  check("an overlapping request is refused (409)", r.status === 409, r);
  r = await cashierCrm.post("/api/v1/hr/leave-requests", { leaveTypeId: annual.id, startDate: "2026-06-12", endDate: "2026-06-11" });
  check("a request ending before it starts is refused (4xx)", r.status >= 400 && r.status < 500, r);
  r = await cashierCrm.post("/api/v1/hr/leave-requests", { leaveTypeId: annual.id, startDate: "2026-06-20", endDate: "2026-06-20", employeeId: morgan.id });
  check("the cashier cannot request leave for someone else (403)", r.status === 403, r);
  r = await cashierCrm.patch(`/api/v1/hr/leave-requests/${reqOne.id}`, { decision: "APPROVE" });
  check("the cashier cannot approve their own leave (403)", r.status === 403, r);
  r = await admin.patch(`/api/v1/hr/leave-requests/${reqOne.id}`, { decision: "APPROVE" });
  check("admin approves the request (200, decided by admin)", r.status === 200 && r.data.status === "APPROVED" && r.data.decidedById, r);
  r = await admin.patch(`/api/v1/hr/leave-requests/${reqOne.id}`, { decision: "APPROVE" });
  check("an approved request cannot be decided again (409)", r.status === 409, r);
  r = await admin.get("/api/v1/hr/leave-balances?year=2026");
  const caseyRow = (r.data ?? []).find((x) => x.employeeId === casey.id && x.leaveTypeId === annual.id);
  check("the balance shows 10 allowed, 3 taken, 7 left", r.status === 200 && caseyRow?.allowance === 10 && caseyRow?.taken === 3 && caseyRow?.remaining === 7, caseyRow);

  r = await admin.post("/api/v1/hr/leave-requests", { leaveTypeId: annual.id, startDate: "2026-07-01", endDate: "2026-07-10", employeeId: casey.id });
  check("a 10-day request is filed for the cashier (201)", r.status === 201 && r.data.days === 10, r);
  const big = r.data;
  r = await admin.patch(`/api/v1/hr/leave-requests/${big.id}`, { decision: "APPROVE" });
  check("approval is refused when the balance is too low (422)", r.status === 422, r);
  r = await admin.patch(`/api/v1/hr/leave-requests/${big.id}`, { decision: "REFUSE" });
  check("refusing without a reason is refused (4xx)", r.status >= 400 && r.status < 500, r);
  r = await admin.patch(`/api/v1/hr/leave-requests/${big.id}`, { decision: "REFUSE", note: "Too many days this quarter" });
  check("admin refuses with a reason (200)", r.status === 200 && r.data.status === "REFUSED" && r.data.decisionNote, r);

  r = await cashierCrm.post("/api/v1/hr/leave-requests", { leaveTypeId: annual.id, startDate: "2026-08-03", endDate: "2026-08-03" });
  const oneDay = r.data;
  r = await cashierCrm.patch(`/api/v1/hr/leave-requests/${oneDay.id}`, { decision: "CANCEL" });
  check("the cashier cancels their own pending request (200)", r.status === 200 && r.data.status === "CANCELLED", r);
  r = await cashierCrm.patch(`/api/v1/hr/leave-requests/${reqOne.id}`, { decision: "CANCEL" });
  check("the cashier cannot cancel an approved request (403)", r.status === 403, r);
  r = await cashierCrm.get("/api/v1/hr/leave-requests");
  check("the cashier sees only their own leave requests", r.status === 200 && r.data.length === 3 && r.data.every((x) => x.employee.id === casey.id), r);

  r = await admin.patch(`/api/v1/hr/employees/${morgan.id}`, { isActive: false });
  check("an employee can be deactivated", r.status === 200 && r.data.isActive === false, r);
  r = await admin.post("/api/v1/hr/leave-requests", { leaveTypeId: annual.id, startDate: "2026-09-01", endDate: "2026-09-01", employeeId: morgan.id });
  check("leave cannot be requested for a deactivated employee (422)", r.status === 422, r);
  await admin.patch(`/api/v1/hr/employees/${morgan.id}`, { isActive: true });

  r = await admin.patch(`/api/v1/hr/leave-types/${archiveMe.id}`, { isArchived: true });
  check("a leave type can be archived", r.status === 200 && r.data.isArchived === true, r);
  r = await cashierCrm.get("/api/v1/hr/leave-types");
  check("archived leave types are hidden from the cashier", r.status === 200 && !r.data.some((t) => t.id === archiveMe.id), r);
  r = await cashierCrm.post("/api/v1/hr/leave-requests", { leaveTypeId: archiveMe.id, startDate: "2026-10-01", endDate: "2026-10-01" });
  check("an archived leave type cannot be requested (422)", r.status === 422, r);
  r = await admin.get("/api/v1/hr/employees");
  check("admin lists the employee records", r.status === 200 && r.data.length >= 2, r);

  // ---------- Projects: projects, tasks, board stages ----------
  r = await cashierCrm.get("/api/v1/projects");
  check("cashier cannot read projects (403)", r.status === 403, r);
  r = await admin.post("/api/v1/projects", { name: "Website refresh", description: "Spring update" });
  check("admin creates a project (201)", r.status === 201 && r.data.isArchived === false, r);
  const proj = r.data;
  r = await admin.post("/api/v1/projects", { name: "X" });
  check("a one-letter project name is refused (4xx)", r.status >= 400 && r.status < 500, r);

  r = await admin.post("/api/v1/tasks", { projectId: proj.id, title: "Write the copy", priority: "HIGH", dueDate: "2026-06-01" });
  check("a task is created in To do with its priority and due date", r.status === 201 && r.data.stage === "TODO" && r.data.priority === "HIGH" && r.data.completedAt === null, r);
  const taskA = r.data;
  r = await admin.post("/api/v1/tasks", { projectId: proj.id, title: "Pick photos", stage: "DONE" });
  check("a task created as Done records when it was completed", r.status === 201 && r.data.completedAt !== null, r);
  const taskB = r.data;
  r = await admin.post("/api/v1/tasks", { projectId: "no-such-project", title: "Orphan" });
  check("a task for an unknown project is refused (404)", r.status === 404, r);

  r = await admin.patch(`/api/v1/tasks/${taskA.id}`, { stage: "DOING" });
  check("moving a task to In progress keeps it open", r.status === 200 && r.data.stage === "DOING" && r.data.completedAt === null, r);
  r = await admin.patch(`/api/v1/tasks/${taskA.id}`, { stage: "DONE" });
  check("moving a task to Done records completion", r.status === 200 && r.data.completedAt !== null, r);
  r = await admin.patch(`/api/v1/tasks/${taskA.id}`, { stage: "REVIEW" });
  check("reopening a task from Done clears completion", r.status === 200 && r.data.completedAt === null, r);
  const me = await admin.get("/api/v1/auth/me");
  r = await admin.patch(`/api/v1/tasks/${taskA.id}`, { assigneeId: "not-a-user" });
  check("assigning a task to someone outside the business is refused (422)", r.status === 422, r);
  r = await admin.patch(`/api/v1/tasks/${taskA.id}`, { assigneeId: me.data.id });
  check("a task can be assigned to a staff member", r.status === 200 && r.data.assigneeId === me.data.id, r);

  r = await admin.get(`/api/v1/tasks?projectId=${proj.id}`);
  check("the project lists its two tasks", r.status === 200 && r.data.length === 2, r);
  r = await admin.get(`/api/v1/tasks?projectId=${proj.id}&assigneeId=${me.data.id}`);
  check("the assignee filter narrows the tasks", r.status === 200 && r.data.length === 1 && r.data[0].id === taskA.id, r);
  r = await admin.get("/api/v1/tasks");
  check("listing tasks without a project is refused (400)", r.status === 400, r);
  r = await cashierCrm.get(`/api/v1/tasks?projectId=${proj.id}`);
  check("cashier cannot read tasks (403)", r.status === 403, r);

  r = await admin.get("/api/v1/projects");
  const card = (r.data ?? []).find((p) => p.id === proj.id);
  check("the project shows 1 open and 1 done task", card?.openTasks === 1 && card?.doneTasks === 1, card);
  r = await admin.patch(`/api/v1/projects/${proj.id}`, { isArchived: true });
  check("a project can be archived", r.status === 200 && r.data.isArchived === true, r);
  r = await admin.get("/api/v1/projects");
  check("archived projects are hidden by default", !(r.data ?? []).some((p) => p.id === proj.id), r);
  r = await admin.post("/api/v1/tasks", { projectId: proj.id, title: "Late add" });
  check("tasks cannot be added to an archived project (422)", r.status === 422, r);
  await admin.patch(`/api/v1/projects/${proj.id}`, { isArchived: false });

  r = await admin.del(`/api/v1/tasks/${taskB.id}`);
  check("a task can be deleted", r.status === 200, r);
  r = await admin.get(`/api/v1/tasks?projectId=${proj.id}`);
  check("the deleted task is gone", r.status === 200 && r.data.length === 1, r);

  // ---------- Cashier access to the back office ----------
  r = await cashierCrm.get("/api/v1/dashboard");
  check("cashier sees the dashboard without gross profit", r.status === 200 && r.data.todayGrossProfit === null, r);
  r = await admin.get("/api/v1/dashboard");
  check("admin sees gross profit on the dashboard", r.status === 200 && typeof r.data.todayGrossProfit === "number", r);
  r = await cashierCrm.get("/api/v1/reports/summary?from=2026-06-01&to=2026-06-30");
  check("cashier cannot open the profit reports (403)", r.status === 403, r);
  r = await cashierCrm.get("/api/v1/shifts");
  check("cashier cannot list shifts for the back office (403)", r.status === 403, r);
  r = await cashierCrm.get("/api/v1/customers");
  check("cashier can read the customer list the POS uses (200)", r.status === 200, r);
  r = await cashierCrm.post("/api/v1/customers", { name: "Walk-in Cash Ltd" });
  check("cashier cannot create a customer (403)", r.status === 403, r);
  r = await cashierCrm.get("/api/v1/sales");
  check("cashier can read sales (200)", r.status === 200, r);
  r = await cashierCrm.get("/api/v1/products");
  check("cashier can read the product list (200)", r.status === 200, r);
  r = await cashierCrm.get("/api/v1/hr/attendance?from=2000-01-01&to=2099-12-31");
  check("cashier can read their own attendance (200)", r.status === 200, r);
  r = await cashierCrm.post("/api/v1/purchase-orders", {});
  check("cashier cannot raise a purchase order (403)", r.status === 403, r);
  r = await cashierCrm.post("/api/v1/stocktakes", {});
  check("cashier cannot start a stocktake (403)", r.status === 403, r);
  r = await cashierCrm.post("/api/v1/transfers", {});
  check("cashier cannot send stock between branches (403)", r.status === 403, r);
  r = await cashierCrm.get("/api/v1/transfers");
  check("cashier cannot read transfers (403)", r.status === 403, r);
  r = await admin.post("/api/v1/purchase-orders", {});
  check("admin passes the purchase-order gate (not 403)", r.status !== 403, r);

  r = await admin.post("/api/v1/auth/logout", {});
  check("logout succeeds", r.status === 200);
  const afterLogout = await admin.post("/api/v1/auth/refresh", {});
  check("refresh after logout is refused (401)", afterLogout.status === 401, afterLogout);

  // ---------- Login throttle (last: it blocks this email+IP for 15 minutes) ----------
  let lastStatus = 0;
  for (let i = 0; i < 11; i++) lastStatus = (await new Client("x").post("/api/v1/auth/login", { email: "cashier@example.com", password: "nope-nope-nope" })).status;
  check("login is throttled after 10 failures (429)", lastStatus === 429, lastStatus);

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) console.log("Failed:\n - " + fails.join("\n - "));
  process.exit(failed ? 1 : 0);
}

main().catch((e) => { console.error("TEST CRASH", e); process.exit(2); });
