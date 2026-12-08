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
