// Real-life business scenarios, run end to end against the app. Run on a freshly seeded database,
// after scripts/api-test.mjs, and only once per seed: the last scenario triggers a 15-minute PIN lockout.
//
//   BASE=http://127.0.0.1:3100 node scripts/scenario-test.mjs
//
// Scenarios: a corner cafe (cash, card, split, receipt order), a regular on account (credit limit,
// paying down a tab), a customer who moves away (archiving), a shop that stops overselling,
// a second branch, purchasing and stock (orders, receipts, stocktakes, transfers), a till that goes
// offline (receipt blocks), offline cashier switching, held carts, quotes, invoices and expenses,
// a PIN lockout, and a cash-up that balances to the cent.
import { pbkdf2Sync, randomUUID } from "node:crypto";

const BASE = process.env.BASE ?? "http://127.0.0.1:3100";
const ADMIN = {
  email: process.env.SEED_ADMIN_EMAIL ?? "admin@example.com",
  password: process.env.SEED_ADMIN_PASSWORD ?? "ChangeMeNow!2026",
};
const CASHIER = {
  email: process.env.SEED_CASHIER_EMAIL ?? "cashier@example.com",
  password: process.env.SEED_CASHIER_PASSWORD ?? "ChangeMeNow!2026",
};

let passed = 0;
let failed = 0;
const fails = [];

function check(name, cond, extra) {
  if (cond) {
    passed++;
    console.log("PASS", name);
  } else {
    failed++;
    fails.push(name);
    console.log("FAIL", name, extra !== undefined ? JSON.stringify(extra).slice(0, 400) : "");
  }
}

const section = (title) => console.log(`\n== ${title}`);

class Client {
  constructor(label) {
    this.label = label;
    this.cookies = {};
  }
  async req(method, path, body) {
    const headers = { "content-type": "application/json" };
    const ck = Object.entries(this.cookies).map(([k, v]) => `${k}=${v}`).join("; ");
    if (ck) headers.cookie = ck;
    const res = await fetch(BASE + path, {
      method,
      headers,
      body: body !== undefined ? JSON.stringify(body) : undefined,
      redirect: "manual",
    });
    for (const sc of res.headers.getSetCookie()) {
      const [kv] = sc.split(";");
      const i = kv.indexOf("=");
      const name = kv.slice(0, i);
      const val = kv.slice(i + 1);
      if (val === "") delete this.cookies[name];
      else this.cookies[name] = val;
    }
    const json = await res.json().catch(() => null);
    return { status: res.status, body: json, data: json?.data, error: json?.error };
  }
  get(p) {
    return this.req("GET", p);
  }
  post(p, b) {
    return this.req("POST", p, b ?? {});
  }
  patch(p, b) {
    return this.req("PATCH", p, b ?? {});
  }
}

// Integer tax as the server computes it: per line, rounded to the cent.
const taxOn = (net, ratePercent) => Math.round((net * ratePercent) / 100);
const pad = (n) => String(n).padStart(6, "0");
const seqOf = (receipt) => Number(String(receipt).split("-").pop());

async function productBySku(client, sku) {
  const r = await client.get("/api/v1/products");
  const p = r.data?.find((x) => x.sku === sku);
  if (!p) throw new Error(`Seed product ${sku} not found`);
  return p;
}

async function stockOf(client, sku) {
  const r = await client.get("/api/v1/products");
  return r.data.find((x) => x.sku === sku)?.stock;
}

async function main() {
  const admin = new Client("admin");
  const cashier = new Client("cashier");

  let r = await admin.post("/api/v1/auth/login", ADMIN);
  check("admin signs in", r.status === 200, r);
  r = await cashier.post("/api/v1/auth/login", CASHIER);
  check("cashier signs in", r.status === 200, r);

  const me = (await cashier.get("/api/v1/auth/me")).data;
  const mainBranchId = me.branch.id;

  // Shared drawer arithmetic: every cash amount that should be in the till at close.
  let drawerCash = 0;

  // ---------------------------------------------------------------------------------------------
  section("Corner cafe: opening the till, cash, card and split payments");
  r = await cashier.get("/api/v1/shifts/current");
  check("no shift is open at the start (run on a fresh seed)", r.data === null, r.data);
  r = await cashier.post("/api/v1/shifts", { openingFloat: 20000 });
  check("till opened with a $200.00 float", r.status === 201, r);
  const mainShift = r.data;

  const croissant = await productBySku(cashier, "BK-002");
  const espresso = await productBySku(cashier, "DR-001");
  const eggs = await productBySku(cashier, "GR-001");
  const honey = await productBySku(cashier, "GR-004");
  const coldBrew = await productBySku(cashier, "DR-002");
  const sourdough = await productBySku(cashier, "BK-003");

  // Two croissants ($3.60, 14% tax) and one espresso ($2.50, 14% tax): $11.06 total.
  const cashSaleTotal = 2 * 360 + taxOn(2 * 360, 14) + 250 + taxOn(250, 14);
  r = await cashier.post("/api/v1/sales", {
    clientSaleUuid: randomUUID(),
    shiftId: mainShift.id,
    items: [
      { productId: croissant.id, quantity: 2 },
      { productId: espresso.id, quantity: 1 },
    ],
    payments: [{ method: "CASH", amount: 1200 }],
  });
  check("cash sale totals $11.06 including tax", r.status === 201 && r.data.grandTotal === cashSaleTotal, r);
  check("cash sale gives $0.94 change from $12.00", r.data?.changeGiven === 1200 - cashSaleTotal, r.data);
  const firstReceipt = r.data?.receiptNumber;
  check("receipt number is branch code plus six digits", /^MAIN-\d{6}$/.test(firstReceipt ?? ""), firstReceipt);
  drawerCash += cashSaleTotal;

  r = await cashier.post("/api/v1/sales", {
    clientSaleUuid: randomUUID(),
    shiftId: mainShift.id,
    items: [{ productId: eggs.id, quantity: 1 }],
    payments: [{ method: "CARD", amount: 540 }],
  });
  check("card sale of eggs (no tax) is accepted", r.status === 201 && r.data.paymentMethod === "CARD", r);
  check("receipts are issued in order, one after another", seqOf(r.data?.receiptNumber) === seqOf(firstReceipt) + 1, [firstReceipt, r.data?.receiptNumber]);

  // Espresso x2 = $5.00 + $0.70 tax = $5.70. Customer pays $3.00 cash and the rest by card.
  r = await cashier.post("/api/v1/sales", {
    clientSaleUuid: randomUUID(),
    shiftId: mainShift.id,
    items: [{ productId: espresso.id, quantity: 2 }],
    payments: [
      { method: "CASH", amount: 300 },
      { method: "CARD", amount: 270 },
    ],
  });
  check("split sale (cash and card) is recorded as SPLIT", r.status === 201 && r.data.paymentMethod === "SPLIT", r);
  drawerCash += 300;

  section("Register items: cash in and out, X report, Z report");
  r = await cashier.post("/api/v1/shifts/current/cash-movements", { kind: "PAID_OUT", amount: 500, reason: "Milk delivery" });
  check("cashier pays $5.00 out of the drawer for a milk delivery", r.status === 201 && r.data.kind === "PAID_OUT", r);
  r = await cashier.post("/api/v1/shifts/current/cash-movements", { kind: "PAID_IN", amount: 300, reason: "Coins from the safe" });
  check("cashier puts $3.00 back in from the safe", r.status === 201 && r.data.kind === "PAID_IN", r);
  drawerCash += 300 - 500;
  r = await cashier.post("/api/v1/shifts/current/cash-movements", { kind: "PAID_OUT", amount: 0, reason: "Nothing" });
  check("a zero cash movement is refused", r.status === 422, r);
  r = await cashier.post("/api/v1/shifts/current/cash-movements", { kind: "PAID_OUT", amount: 100, reason: " " });
  check("a cash movement needs a reason", r.status === 422, r);

  r = await cashier.get("/api/v1/shifts/current/x-report");
  check(
    "cashier X report lists both movements and their totals",
    r.status === 200 && r.data.cashMovements.items.length === 2 && r.data.cashMovements.paidOut === 500 && r.data.cashMovements.paidIn === 300,
    r.data,
  );
  check("cashier X report hides expected cash and the cash breakdown", r.data && !("expectedCash" in r.data) && !("paymentsByMethod" in r.data), r.data);
  r = await admin.get("/api/v1/shifts/current/x-report");
  check("manager X report counts the movements into expected cash", r.status === 200 && r.data.expectedCash === 20000 + drawerCash, [r.data?.expectedCash, 20000 + drawerCash]);
  check("manager X report splits cash takings out from card", r.data?.paymentsByMethod?.CASH === cashSaleTotal + 300, r.data?.paymentsByMethod);
  r = await admin.get(`/api/v1/shifts/${mainShift.id}/z-report`);
  check("Z report is refused while the shift is still open", r.status === 409, r);
  r = await cashier.get(`/api/v1/shifts/${mainShift.id}/z-report`);
  check("cashiers cannot read the Z report", r.status === 403, r);

  // ---------------------------------------------------------------------------------------------
  section("Regular on account: credit limit and paying down the tab");
  r = await admin.post("/api/v1/customers", { name: "Riverside Office", phone: "+1 555 0142", creditLimit: 2000 });
  check("admin opens a $20.00 account for Riverside Office", r.status === 201, r);
  const riverside = r.data;

  // Two cold brews on account: $7.00 + $0.98 tax = $7.98.
  r = await cashier.post("/api/v1/sales", {
    clientSaleUuid: randomUUID(),
    shiftId: mainShift.id,
    customerId: riverside.id,
    items: [{ productId: coldBrew.id, quantity: 2 }],
    payments: [{ method: "CREDIT", amount: 798 }],
  });
  check("credit sale within the limit is accepted", r.status === 201, r);

  // Three sourdough loaves on account: $19.50, which would take the balance past the $20.00 limit.
  r = await cashier.post("/api/v1/sales", {
    clientSaleUuid: randomUUID(),
    shiftId: mainShift.id,
    customerId: riverside.id,
    items: [{ productId: sourdough.id, quantity: 3 }],
    payments: [{ method: "CREDIT", amount: 1950 }],
  });
  check("credit sale over the limit is refused", r.status === 422, r);
  check("refusal says how much credit is left ($12.02)", r.error?.details?.available === 2000 - 798, r.error);

  r = await cashier.post(`/api/v1/customers/${riverside.id}/payments`, { amount: 798, method: "CASH", notes: "Settled week one" });
  check("customer pays the tab in cash", r.status === 201 && r.data.creditBalance === 0, r);
  drawerCash += 798;

  r = await cashier.post("/api/v1/sales", {
    clientSaleUuid: randomUUID(),
    shiftId: mainShift.id,
    customerId: riverside.id,
    items: [{ productId: sourdough.id, quantity: 3 }],
    payments: [{ method: "CREDIT", amount: 1950 }],
  });
  check("same order is accepted once the tab is paid down", r.status === 201, r);
  r = await admin.get(`/api/v1/customers/${riverside.id}`);
  check("statement shows $19.50 owed", r.data?.creditBalance === 1950, r.data);

  // ---------------------------------------------------------------------------------------------
  section("A customer moves away: archive, then restore");
  r = await admin.patch(`/api/v1/customers/${riverside.id}`, { isArchived: true });
  check("archiving is refused while $19.50 is owed", r.status === 422, r);

  r = await cashier.post(`/api/v1/customers/${riverside.id}/payments`, { amount: 1950, method: "CASH", notes: "Final settlement" });
  check("final settlement recorded", r.status === 201 && r.data.creditBalance === 0, r);
  drawerCash += 1950;

  r = await admin.patch(`/api/v1/customers/${riverside.id}`, { isArchived: true });
  check("archiving succeeds once the balance is zero", r.status === 200 && r.data.isArchived === true, r);
  r = await admin.get("/api/v1/customers");
  check("archived customer is hidden from the default list", !r.data.some((c) => c.id === riverside.id), r.data?.length);
  r = await admin.get("/api/v1/customers?includeArchived=1");
  check("archived customer still appears when asked for", r.data.some((c) => c.id === riverside.id), r.data?.length);
  r = await cashier.post("/api/v1/sales", {
    clientSaleUuid: randomUUID(),
    shiftId: mainShift.id,
    customerId: riverside.id,
    items: [{ productId: espresso.id, quantity: 1 }],
    payments: [{ method: "CREDIT", amount: 285 }],
  });
  check("sale to an archived customer is refused", r.status === 422 && /archived/i.test(r.error?.message ?? ""), r);
  r = await admin.patch(`/api/v1/customers/${riverside.id}`, { isArchived: false });
  check("restoring the customer brings them back", r.status === 200 && r.data.isArchived === false, r);

  // ---------------------------------------------------------------------------------------------
  section("Shop that stops overselling: stock on hand is enforced");
  r = await admin.patch("/api/v1/business", { allowNegativeStock: false });
  check("admin turns off selling below zero stock", r.status === 200 && r.data.allowNegativeStock === false, r);

  const onHand = await stockOf(cashier, "GR-004");
  const honeyTotal = (q) => q * 790 + taxOn(q * 790, 14);
  r = await cashier.post("/api/v1/sales", {
    clientSaleUuid: randomUUID(),
    shiftId: mainShift.id,
    items: [{ productId: honey.id, quantity: onHand + 1 }],
    payments: [{ method: "CARD", amount: honeyTotal(onHand + 1) }],
  });
  check("selling more honey than on hand is refused", r.status === 422 && /Not enough stock/.test(r.error?.message ?? ""), r);
  check("refusal reports the stock on hand", r.error?.details?.onHand === onHand, [onHand, r.error?.details]);

  r = await cashier.post("/api/v1/sales", {
    clientSaleUuid: randomUUID(),
    shiftId: mainShift.id,
    items: [{ productId: honey.id, quantity: onHand }],
    payments: [{ method: "CARD", amount: honeyTotal(onHand) }],
  });
  check("selling exactly the stock on hand is accepted", r.status === 201, r);
  check("stock on hand is now zero", (await stockOf(cashier, "GR-004")) === 0);

  r = await admin.patch("/api/v1/business", { allowNegativeStock: true });
  check("admin turns selling below zero back on", r.status === 200, r);
  r = await cashier.post("/api/v1/sales", {
    clientSaleUuid: randomUUID(),
    shiftId: mainShift.id,
    items: [{ productId: honey.id, quantity: 1 }],
    payments: [{ method: "CARD", amount: honeyTotal(1) }],
  });
  check("with the setting on, a sale with no stock is still taken", r.status === 201, r);
  check("stock shows -1 for the shop to count and adjust", (await stockOf(cashier, "GR-004")) === -1);

  // ---------------------------------------------------------------------------------------------
  section("Second shop: a Harbour branch with its own staff, numbers and stock");
  r = await admin.post("/api/v1/branches", { code: "harbour", name: "Harbour Street", address: "9 Harbour Road", phone: "+1 555 0199" });
  check("admin adds the Harbour branch (code is upper-cased)", r.status === 201 && r.data.code === "HARBOUR", r);
  const harbour = r.data;

  r = await admin.post("/api/v1/branches", { code: "HARBOUR", name: "Duplicate" });
  check("a second branch with the same code is refused", r.status === 409, r);
  r = await admin.post("/api/v1/branches", { code: "bad code", name: "Spaces" });
  check("a branch code with a space is refused", r.status === 422, r);

  r = await admin.post("/api/v1/users", {
    name: "Harbour Cashier",
    email: "harbour@example.com",
    password: "HarbourCashier!2026",
    role: "CASHIER",
    branchId: "not-a-real-branch",
  });
  check("staff cannot be placed in a branch that does not exist", r.status === 422, r);
  r = await admin.post("/api/v1/users", {
    name: "Harbour Cashier",
    email: "harbour@example.com",
    password: "HarbourCashier!2026",
    role: "CASHIER",
    branchId: harbour.id,
  });
  check("cashier is added to the Harbour branch", r.status === 201 && r.data.branchId === harbour.id, r);
  const harbourCashierId = r.data?.id;

  const harbourCashier = new Client("harbour");
  r = await harbourCashier.post("/api/v1/auth/login", { email: "harbour@example.com", password: "HarbourCashier!2026" });
  check("Harbour cashier signs in", r.status === 200, r);
  r = await harbourCashier.post("/api/v1/shifts", { openingFloat: 5000 });
  check("Harbour opens its own till", r.status === 201, r);
  const harbourShift = r.data;

  const mainEspressoBefore = await stockOf(cashier, "DR-001");
  r = await harbourCashier.post("/api/v1/sales", {
    clientSaleUuid: randomUUID(),
    shiftId: harbourShift.id,
    items: [{ productId: espresso.id, quantity: 1 }],
    payments: [{ method: "CARD", amount: 285 }],
  });
  check("Harbour sale is numbered from its own branch code", r.status === 201 && r.data.receiptNumber === "HARBOUR-000001", r);
  check("Main branch stock is untouched by a Harbour sale", (await stockOf(cashier, "DR-001")) === mainEspressoBefore);

  r = await cashier.get("/api/v1/sales");
  check("Main cashier does not see Harbour receipts", !r.data.some((s) => String(s.receiptNumber).startsWith("HARBOUR-")), r.data?.length);

  r = await harbourCashier.post("/api/v1/shifts/close", { actualCash: 5000 });
  check("Harbour closes with no cash variance (card sale only)", r.status === 200 && r.data.variance === 0, r);

  // ---------------------------------------------------------------------------------------------
  section("Purchasing and stock: orders, receipts, stocktakes and transfers");
  const mainCode = me.branch.code;
  r = await admin.get("/api/v1/auth/me");
  check("admin works from the Main branch, the same as the cashier", r.data.branch.id === mainBranchId, r);

  r = await admin.post("/api/v1/suppliers", { name: "Roast and Bake Wholesale", email: "orders@example.com", phone: "+1 555 0140" });
  check("admin adds a supplier", r.status === 201, r);
  const supplier = r.data;

  r = await cashier.get("/api/v1/purchase-orders");
  check("cashier cannot see purchase orders", r.status === 403, r);
  r = await cashier.post("/api/v1/purchase-orders", { supplierId: supplier.id, lines: [{ productId: espresso.id, quantity: 1, unitCost: 60 }] });
  check("cashier cannot raise a purchase order", r.status === 403, r);
  r = await cashier.get("/api/v1/stocktakes");
  check("cashier cannot see stocktakes", r.status === 403, r);
  r = await cashier.get("/api/v1/transfers");
  check("cashier cannot see transfers", r.status === 403, r);

  const coldBefore = await stockOf(cashier, "DR-002");
  const sourBefore = await stockOf(cashier, "BK-003");

  // Purchase orders: validation, then a full delivery in two parts.
  r = await admin.post("/api/v1/purchase-orders", { supplierId: "not-a-supplier", lines: [{ productId: coldBrew.id, quantity: 1, unitCost: 300 }] });
  check("a purchase order for an unknown supplier is refused", r.status === 422, r);
  r = await admin.post("/api/v1/purchase-orders", { supplierId: supplier.id, lines: [] });
  check("a purchase order with no lines is refused", r.status === 422, r);
  r = await admin.post("/api/v1/purchase-orders", {
    supplierId: supplier.id,
    lines: [
      { productId: coldBrew.id, quantity: 2, unitCost: 300 },
      { productId: coldBrew.id, quantity: 3, unitCost: 300 },
    ],
  });
  check("a product can appear only once on an order", r.status === 422, r);

  r = await admin.post("/api/v1/purchase-orders", {
    supplierId: supplier.id,
    notes: "Weekly bake and brew order",
    lines: [
      { productId: coldBrew.id, quantity: 10, unitCost: 300 },
      { productId: sourdough.id, quantity: 6, unitCost: 450 },
    ],
  });
  check("a draft order is numbered from the branch code", r.status === 201 && r.data.number === `PO-${mainCode}-000001` && r.data.status === "DRAFT", r);
  const po1 = r.data;
  const coldLine = po1.lines.find((l) => l.productId === coldBrew.id);
  const sourLine = po1.lines.find((l) => l.productId === sourdough.id);

  r = await admin.post(`/api/v1/purchase-orders/${po1.id}/receive`, { lines: [{ lineId: coldLine.id, quantity: 1 }] });
  check("stock cannot be received against a draft order", r.status === 409, r);
  r = await admin.post(`/api/v1/purchase-orders/${po1.id}/order`, {});
  check("the order is sent to the supplier", r.status === 200 && r.data.status === "ORDERED" && r.data.orderedAt !== null, r);
  r = await admin.post(`/api/v1/purchase-orders/${po1.id}/order`, {});
  check("an order cannot be sent twice", r.status === 409, r);
  r = await admin.post(`/api/v1/purchase-orders/${po1.id}/receive`, { lines: [{ lineId: coldLine.id, quantity: 11 }] });
  check("more cold brew cannot be received than is outstanding", r.status === 422, r);
  r = await admin.post(`/api/v1/purchase-orders/${po1.id}/receive`, { lines: [{ lineId: coldLine.id, quantity: 4 }] });
  check("a part delivery moves the order to partly received", r.status === 200 && r.data.status === "PARTIAL", r);
  check("received cold brew is added to the branch", (await stockOf(cashier, "DR-002")) === coldBefore + 4);
  r = await admin.post(`/api/v1/purchase-orders/${po1.id}/cancel`, {});
  check("an order with stock already received cannot be cancelled", r.status === 409, r);
  r = await admin.get("/api/v1/products");
  check("receiving sets the cost price to what was paid", r.data.find((p) => p.sku === "DR-002")?.costPrice === 300, r.data?.length);

  r = await admin.post(`/api/v1/purchase-orders/${po1.id}/receive`, {
    lines: [
      { lineId: coldLine.id, quantity: 6 },
      { lineId: sourLine.id, quantity: 6 },
    ],
  });
  check("the rest of the delivery closes the order as received", r.status === 200 && r.data.status === "RECEIVED" && r.data.closedAt !== null, r);
  check("the full order is in stock: cold brew up 10, sourdough up 6", (await stockOf(cashier, "DR-002")) === coldBefore + 10 && (await stockOf(cashier, "BK-003")) === sourBefore + 6);
  r = await admin.post(`/api/v1/purchase-orders/${po1.id}/receive`, { lines: [{ lineId: sourLine.id, quantity: 1 }] });
  check("a received order cannot be received again", r.status === 409, r);

  // A short delivery: close the rest without waiting for it.
  r = await admin.post("/api/v1/purchase-orders", { supplierId: supplier.id, lines: [{ productId: sourdough.id, quantity: 5, unitCost: 450 }] });
  const po2 = r.data;
  await admin.post(`/api/v1/purchase-orders/${po2.id}/order`, {});
  r = await admin.post(`/api/v1/purchase-orders/${po2.id}/receive`, { lines: [{ lineId: po2.lines[0].id, quantity: 3 }] });
  check("a short delivery is partly received", r.status === 200 && r.data.status === "PARTIAL", r);
  r = await admin.post(`/api/v1/purchase-orders/${po2.id}/close`, {});
  check("the outstanding two loaves are closed short", r.status === 200 && r.data.status === "RECEIVED" && r.data.closedAt !== null, r);
  check("only the 3 delivered loaves from that order are added", (await stockOf(cashier, "BK-003")) === sourBefore + 9);

  r = await admin.post("/api/v1/purchase-orders", { supplierId: supplier.id, lines: [{ productId: coldBrew.id, quantity: 4, unitCost: 300 }] });
  const po3 = r.data;
  r = await admin.post(`/api/v1/purchase-orders/${po3.id}/cancel`, {});
  check("a draft order can be cancelled", r.status === 200 && r.data.status === "CANCELLED", r);
  r = await admin.post(`/api/v1/purchase-orders/${po3.id}/order`, {});
  check("a cancelled order cannot be sent", r.status === 409, r);

  // Stocktake: the count starts from the stock shown now. Count espresso over, sourdough under.
  r = await admin.post("/api/v1/stocktakes", { name: "Monthly count" });
  check("a stocktake lists every active tracked product", r.status === 201 && r.data.status === "OPEN", r);
  const count = r.data;
  const trackedCount = (await admin.get("/api/v1/products")).data.filter((p) => p.trackInventory && p.isActive).length;
  check("the count covers every active tracked product", count.lines.length === trackedCount, [count.lines.length, trackedCount]);
  const espressoLine = count.lines.find((l) => l.product.sku === "DR-001");
  const sourdoughLine = count.lines.find((l) => l.product.sku === "BK-003");
  check("expected quantities are what the branch holds at the start", espressoLine.expectedQuantity === (await stockOf(cashier, "DR-001")));
  r = await admin.post("/api/v1/stocktakes", { name: "Second count" });
  check("only one count can be open per branch", r.status === 409, r);
  r = await admin.post(`/api/v1/stocktakes/${count.id}/complete`, {});
  check("a count with nothing counted cannot be completed", r.status === 422, r);
  r = await admin.req("PUT", `/api/v1/stocktakes/${count.id}/counts`, { counts: [{ productId: "not-on-this-count", countedQuantity: 1 }] });
  check("a count for a product not on the stocktake is refused", r.status === 422, r);

  const sourdoughCounted = Math.max(0, sourdoughLine.expectedQuantity - 2);
  r = await admin.req("PUT", `/api/v1/stocktakes/${count.id}/counts`, {
    counts: [
      { productId: espressoLine.productId, countedQuantity: espressoLine.expectedQuantity + 3 },
      { productId: sourdoughLine.productId, countedQuantity: sourdoughCounted },
    ],
  });
  check("two products are counted and saved", r.status === 200 && r.data.lines.filter((l) => l.countedQuantity !== null).length === 2, r);
  r = await admin.post(`/api/v1/stocktakes/${count.id}/complete`, {});
  check("completing the count reports the adjustments", r.status === 200 && r.data.adjusted >= 1 && r.data.notCounted === trackedCount - 2, r);
  check("espresso stock is set to the count (surplus of 3)", (await stockOf(cashier, "DR-001")) === espressoLine.expectedQuantity + 3);
  check("sourdough stock is set to the count (shortage of 2)", (await stockOf(cashier, "BK-003")) === sourdoughCounted);
  r = await admin.req("PUT", `/api/v1/stocktakes/${count.id}/counts`, { counts: [{ productId: espressoLine.productId, countedQuantity: 1 }] });
  check("a completed count cannot be changed", r.status === 409, r);
  r = await admin.post(`/api/v1/stocktakes/${count.id}/complete`, {});
  check("a completed count cannot be completed twice", r.status === 409, r);
  r = await admin.post("/api/v1/stocktakes", { name: "Spot check" });
  const spot = r.data;
  check("a new count can start once the last one is finished", r.status === 201, r);
  r = await admin.post(`/api/v1/stocktakes/${spot.id}/cancel`, {});
  check("a count can be cancelled without adjusting stock", r.status === 200 && r.data.status === "CANCELLED", r);
  check("cancelling changed no stock", (await stockOf(cashier, "DR-001")) === espressoLine.expectedQuantity + 3);

  // Transfers: Main sends to Harbour, Harbour receives, and the sender can cancel before that.
  r = await admin.post("/api/v1/users", {
    name: "Harbour Manager",
    email: "harbour.manager@example.com",
    password: "HarbourManager!2026",
    role: "MANAGER",
    branchId: harbour.id,
  });
  check("a manager is added to the Harbour branch", r.status === 201 && r.data.branchId === harbour.id, r);
  const harbourManager = new Client("harbour-manager");
  r = await harbourManager.post("/api/v1/auth/login", { email: "harbour.manager@example.com", password: "HarbourManager!2026" });
  check("the Harbour manager signs in", r.status === 200, r);

  r = await admin.post("/api/v1/transfers", { toBranchId: mainBranchId, lines: [{ productId: coldBrew.id, quantity: 1 }] });
  check("a branch cannot send stock to itself", r.status === 422, r);
  const coldBeforeTransfer = await stockOf(cashier, "DR-002");
  r = await admin.post("/api/v1/transfers", { toBranchId: harbour.id, lines: [{ productId: coldBrew.id, quantity: 999999 }] });
  check("a transfer is refused when the branch lacks the stock", r.status === 422 && /Not enough stock to transfer/.test(r.error?.message ?? ""), r);
  check("a refused transfer moves no stock", (await stockOf(cashier, "DR-002")) === coldBeforeTransfer);

  const coldMainBefore = await stockOf(cashier, "DR-002");
  const sourMainBefore = await stockOf(cashier, "BK-003");
  const harbourColdBefore = await stockOf(harbourManager, "DR-002");
  const harbourSourBefore = await stockOf(harbourManager, "BK-003");
  r = await admin.post("/api/v1/transfers", {
    toBranchId: harbour.id,
    notes: "Harbour weekend stock",
    lines: [
      { productId: coldBrew.id, quantity: 3 },
      { productId: sourdough.id, quantity: 2 },
    ],
  });
  check("a transfer is numbered from the sending branch", r.status === 201 && r.data.number === `TR-${mainCode}-000001` && r.data.status === "SENT", r);
  const tr1 = r.data;
  check("sending takes the stock out of this branch straight away", (await stockOf(cashier, "DR-002")) === coldMainBefore - 3 && (await stockOf(cashier, "BK-003")) === sourMainBefore - 2);
  r = await admin.post(`/api/v1/transfers/${tr1.id}/receive`, {});
  check("the sending branch cannot receive its own transfer", r.status === 404, r);
  r = await harbourManager.post(`/api/v1/transfers/${tr1.id}/cancel`, {});
  check("the receiving branch cannot cancel a transfer it did not send", r.status === 404, r);
  check("Harbour has no extra stock until it receives the transfer", (await stockOf(harbourManager, "DR-002")) === harbourColdBefore);
  r = await harbourManager.post(`/api/v1/transfers/${tr1.id}/receive`, {});
  check("Harbour receives the transfer", r.status === 200 && r.data.status === "RECEIVED" && r.data.receivedAt !== null, r);
  check("Harbour stock goes up by what arrived", (await stockOf(harbourManager, "DR-002")) === harbourColdBefore + 3 && (await stockOf(harbourManager, "BK-003")) === harbourSourBefore + 2);
  r = await harbourManager.post(`/api/v1/transfers/${tr1.id}/receive`, {});
  check("a received transfer cannot be received twice", r.status === 409, r);

  r = await admin.post("/api/v1/transfers", { toBranchId: harbour.id, lines: [{ productId: espresso.id, quantity: 5 }] });
  const tr2 = r.data;
  const espressoAfterSend = await stockOf(cashier, "DR-001");
  r = await admin.post(`/api/v1/transfers/${tr2.id}/cancel`, {});
  check("the sender can cancel a transfer that has not been received, and the stock comes back", r.status === 200 && r.data.status === "CANCELLED" && (await stockOf(cashier, "DR-001")) === espressoAfterSend + 5, r);
  r = await harbourManager.post(`/api/v1/transfers/${tr2.id}/receive`, {});
  check("a cancelled transfer cannot be received", r.status === 409, r);

  r = await admin.get("/api/v1/stock/ledger");
  check("transfers and receipts appear in the stock ledger", r.data.some((x) => x.movementType === "TRANSFER" && x.quantityChange === -3) && r.data.some((x) => x.movementType === "PURCHASE_RECEIPT"), r.data?.length);

  // ---------------------------------------------------------------------------------------------
  section("Brand colour, public profile and email set-up");
  r = await admin.req("PATCH", "/api/v1/business", { brandColor: "#ffffff" });
  check("a near-white brand colour is refused: the white button text would be unreadable", r.status === 422, r);
  r = await admin.req("PATCH", "/api/v1/business", { brandColor: "blue" });
  check("a colour name is refused: hex only", r.status === 422, r);
  r = await cashier.req("PATCH", "/api/v1/business", { brandColor: "#123456" });
  check("cashier cannot change the brand colour", r.status === 403, r);
  r = await admin.req("PATCH", "/api/v1/business", { brandColor: "#7a3e9d" });
  check("admin saves a dark brand colour", r.status === 200 && r.data.brandColor === "#7a3e9d", r);
  r = await cashier.get("/api/v1/business");
  check("the saved colour is what the till reads", r.data.brandColor === "#7a3e9d", r);

  const publicRes = await fetch(BASE + "/api/v1/public/business", { headers: { origin: "https://existing-site.test" } });
  const publicJson = await publicRes.json();
  check("the public profile allows any site to read it (CORS)", publicRes.headers.get("access-control-allow-origin") === "*", [...publicRes.headers.keys()]);
  check("the public profile carries the brand colour and name", publicJson.data?.brandColor === "#7a3e9d" && typeof publicJson.data?.name === "string", publicJson);
  check("the public profile leaves out the tax ID and receipt settings", publicJson.data && !("taxId" in publicJson.data) && !("receiptFooter" in publicJson.data), publicJson.data && Object.keys(publicJson.data));
  const anonBiz = await fetch(BASE + "/api/v1/business");
  check("the full business profile (tax ID, branches) needs a sign-in", anonBiz.status === 401, anonBiz.status);
  const rootRes = await fetch(BASE + "/", { redirect: "manual" });
  check("the ERP root sends visitors to staff sign-in (no storefront inside the ERP)", rootRes.status >= 300 && rootRes.status < 400 && (rootRes.headers.get("location") ?? "").endsWith("/login"), rootRes.status);
  const embedRes = await fetch(BASE + "/embed.js");
  check("the store widget for existing websites is served", embedRes.status === 200 && (await embedRes.text()).includes("data-target"), embedRes.status);
  const preflight = await fetch(BASE + "/api/v1/inquiries", { method: "OPTIONS" });
  check("an enquiry form on another site can pass the browser's preflight check", preflight.status === 204 && preflight.headers.get("access-control-allow-origin") === "*", preflight.status);
  const enquiry = await fetch(BASE + "/api/v1/inquiries", {
    method: "POST",
    headers: { "content-type": "application/json", origin: "https://existing-site.test" },
    body: JSON.stringify({ name: "Web Visitor", email: "visitor@example.com", message: "Do you deliver on Sundays?" }),
  });
  check("an enquiry from another site is saved and answered with CORS headers", enquiry.status === 201 && enquiry.headers.get("access-control-allow-origin") === "*", enquiry.status);
  const badEnquiry = await fetch(BASE + "/api/v1/inquiries", {
    method: "POST",
    headers: { "content-type": "application/json", origin: "https://existing-site.test" },
    body: JSON.stringify({ name: "", email: "not-an-email", message: "x" }),
  });
  check("a bad enquiry gets a readable error that another site can show", badEnquiry.status === 422 && badEnquiry.headers.get("access-control-allow-origin") === "*", badEnquiry.status);

  r = await admin.get("/api/v1/settings/email");
  const mailOn = r.data?.configured === true;
  check("email status is visible to the admin and never shows the SMTP password", r.status === 200 && !JSON.stringify(r.data).includes("SMTP_PASS") && !("pass" in (r.data ?? {})), r);
  r = await cashier.get("/api/v1/settings/email");
  check("cashier cannot read the email settings", r.status === 403, r);
  const someSale = (await cashier.get("/api/v1/sales")).data?.[0];
  r = await cashier.post(`/api/v1/sales/${someSale.id}/email`, { to: "not-an-address" });
  check("a receipt cannot be emailed to something that is not an address", r.status === 422, r);
  if (mailOn) {
    console.log("SKIP: SMTP is configured here, so the checks that would send mail are not run");
  } else {
    r = await admin.post("/api/v1/settings/email/test", {});
    check("a test email is refused until SMTP is set up", r.status === 422, r);
    r = await cashier.post(`/api/v1/sales/${someSale.id}/email`, { to: "customer@example.com" });
    check("a receipt email is refused until SMTP is set up, and the sale is unchanged", r.status === 422 && /not set up/.test(r.error?.message ?? ""), r);
  }

  // ---------------------------------------------------------------------------------------------
  section("Till goes offline: numbered receipts from a reserved block");
  r = await cashier.post("/api/v1/pos/receipt-block", {});
  check("till reserves a block of 25 receipt numbers", r.status === 201 && r.data.to - r.data.from + 1 === 25, r);
  const block = r.data;
  check("block belongs to the Main branch", block?.prefix === "MAIN", block);

  r = await cashier.post("/api/v1/sales", {
    clientSaleUuid: randomUUID(),
    shiftId: mainShift.id,
    items: [{ productId: espresso.id, quantity: 1 }],
    payments: [{ method: "CARD", amount: 285 }],
  });
  check("an online sale after the block gets a number past the block", seqOf(r.data?.receiptNumber) > block.to, [block, r.data?.receiptNumber]);

  const syncOffline = (uuid, receiptNumber, at, cashierId) => ({
    clientSaleUuid: uuid,
    shiftId: mainShift.id,
    items: [{ productId: espresso.id, quantity: 1, unitPrice: 250 }],
    payments: [{ method: "CARD", amount: 285 }],
    offlineCreatedAt: new Date(at).toISOString(),
    offlineReceiptNumber: receiptNumber,
    cashierId: cashierId ?? null,
  });
  const offlineUuids = [randomUUID(), randomUUID(), randomUUID(), randomUUID(), randomUUID()];
  const t0 = Date.now() - 60_000;
  const requested = [
    `MAIN-${pad(block.from)}`,
    `MAIN-${pad(block.from)}`,
    `MAIN-${pad(block.from + 1)}`,
    "HARBOUR-000001",
    "MAIN-000001",
  ];
  r = await cashier.post("/api/v1/pos/sync", {
    sales: requested.map((n, i) => syncOffline(offlineUuids[i], n, t0 + i * 1000)),
  });
  const byUuid = new Map((r.data?.results ?? []).map((x) => [x.clientSaleUuid, x]));
  const got = offlineUuids.map((u) => byUuid.get(u));
  check("offline sales sync", got.every((x) => x && x.status === "synced"), got);
  check("offline sale keeps the printed number when it is in the block", got[0]?.receiptNumber === requested[0], got[0]);
  check("second offline sale with the same number is renumbered, not duplicated", got[1]?.receiptNumber !== requested[1] && /^MAIN-/.test(got[1]?.receiptNumber ?? ""), got[1]);
  check("next block number is kept", got[2]?.receiptNumber === requested[2], got[2]);
  check("a number from another branch is replaced", got[3]?.receiptNumber !== "HARBOUR-000001" && got[3]?.receiptNumber?.startsWith("MAIN-"), got[3]);
  check("a number outside any block is replaced", got[4]?.receiptNumber !== "MAIN-000001", got[4]);
  check("no two synced receipts share a number", new Set(got.map((x) => x?.receiptNumber)).size === got.length, got.map((x) => x?.receiptNumber));

  // ---------------------------------------------------------------------------------------------
  section("Offline cashier switching by PIN");
  r = await admin.patch("/api/v1/business", { allowOfflinePinSwitch: true });
  check("admin allows PIN switching on tills while offline", r.status === 200, r);
  r = await admin.post("/api/v1/users", {
    name: "Night Cashier",
    email: "night@example.com",
    password: "NightCashier!2026",
    role: "CASHIER",
    branchId: mainBranchId,
    pin: "246810",
  });
  check("night cashier is added with a 6-digit PIN", r.status === 201, r);
  const night = r.data;

  r = await cashier.get("/api/v1/pos/pin-roster");
  const names = (r.data?.cashiers ?? []).map((c) => c.name);
  check("PIN roster is enabled for the till", r.data?.enabled === true, r.data);
  check("roster lists Main branch staff with PINs", names.includes("Night Cashier") && names.includes("Admin"), names);
  check("roster leaves out Harbour staff", !names.includes("Harbour Cashier"), names);

  const nightEntry = r.data.cashiers.find((c) => c.name === "Night Cashier");
  const [algo, iters, saltB64, hashB64] = nightEntry.verifier.split("$");
  const derived = pbkdf2Sync("246810", Buffer.from(saltB64, "base64"), Number(iters), 32, "sha256").toString("base64");
  check("verifier from the server matches PBKDF2 computed independently", algo === "pbkdf2-sha256" && derived === hashB64);
  const wrong = pbkdf2Sync("246811", Buffer.from(saltB64, "base64"), Number(iters), 32, "sha256").toString("base64");
  check("a wrong PIN does not match the verifier", wrong !== hashB64);

  r = await cashier.post("/api/v1/pos/sync", {
    sales: [syncOffline(randomUUID(), null, Date.now() - 5000, night.id)],
  });
  const nightSync = r.data?.results?.[0];
  check("offline sale attributed to the switched cashier syncs", nightSync?.status === "synced", nightSync);
  r = await admin.get("/api/v1/sales");
  const nightSale = r.data.find((s) => s.receiptNumber === nightSync?.receiptNumber);
  check("the sale is recorded under Night Cashier", nightSale?.cashier?.name === "Night Cashier", nightSale?.cashier);

  r = await cashier.post("/api/v1/pos/sync", {
    sales: [syncOffline(randomUUID(), null, Date.now() - 4000, harbourCashierId)],
  });
  check("a cashier from another branch is refused", r.data?.results?.[0]?.status === "failed" && /not recognised/.test(r.data?.results?.[0]?.error ?? ""), r.data);
  r = await cashier.post("/api/v1/pos/sync", {
    sales: [syncOffline(randomUUID(), null, Date.now() - 3000, "no-such-user")],
  });
  check("an unknown cashier is refused", r.data?.results?.[0]?.status === "failed", r.data);

  r = await cashier.post("/api/v1/auth/pin-switch", { pin: "246810" });
  check("online PIN switch still works", r.status === 200, r);
  r = await cashier.get("/api/v1/auth/me");
  check("session is now Night Cashier", r.data?.name === "Night Cashier", r.data);

  // ---------------------------------------------------------------------------------------------
  {
    // Held carts, quotes, invoices and expenses. Quotes and voids are paid by card, so the drawer is unchanged.
    section("Phase 1: held carts, quotes, invoices and expenses");
    const currentShift = (await cashier.get("/api/v1/shifts/current")).data;
    const lineTotalsOf = (p, qty, disc = 0) => {
      const gross = p.sellingPrice * qty;
      const net = gross - Math.min(disc, gross);
      const tax = taxOn(net, Number(p.taxRate));
      return { net, tax, total: net + tax };
    };

    // Held carts: parked on the server, no stock moved, and picked up once.
    const espressoBeforeHold = await stockOf(cashier, "DR-001");
    r = await cashier.post("/api/v1/held-sales", {
      items: [{ productId: espresso.id, quantity: 2, discount: 0 }, { productId: croissant.id, quantity: 1, discount: 0 }],
    });
    check("a cart can be held for later", r.status === 201 && Boolean(r.data?.id), r);
    const heldA = r.data;
    check("holding a cart moves no stock", (await stockOf(cashier, "DR-001")) === espressoBeforeHold);
    r = await cashier.get("/api/v1/held-sales");
    check("the held cart is listed for this branch", r.data?.some((h) => h.id === heldA.id), r.data);
    r = await cashier.post("/api/v1/held-sales", { items: [] });
    check("an empty cart cannot be held", r.status === 422, r);
    r = await cashier.post("/api/v1/held-sales", { items: [{ productId: espresso.id, quantity: 1 }, { productId: espresso.id, quantity: 1 }] });
    check("a product can appear only once in a held cart", r.status === 422, r);
    r = await cashier.post("/api/v1/held-sales", { items: [{ productId: "no-such-product", quantity: 1 }] });
    check("a held cart with an unknown product is refused", r.status === 422, r);
    r = await harbourManager.get("/api/v1/held-sales");
    check("another branch cannot see this branch's held carts", r.status === 200 && !r.data.some((h) => h.id === heldA.id), r.data);
    r = await cashier.post(`/api/v1/held-sales/${heldA.id}/recall`);
    check("recalling a held cart returns its lines", r.status === 200 && r.data.payload.items.length === 2, r);
    r = await cashier.post(`/api/v1/held-sales/${heldA.id}/recall`);
    check("a held cart can be picked up only once", r.status === 404, r);
    check("recalling a held cart moves no stock either", (await stockOf(cashier, "DR-001")) === espressoBeforeHold);
    r = await cashier.post("/api/v1/held-sales", { items: [{ productId: croissant.id, quantity: 1 }] });
    const heldB = r.data;
    r = await cashier.req("DELETE", `/api/v1/held-sales/${heldB.id}`);
    check("a held cart can be discarded", r.status === 200, r);
    r = await cashier.req("DELETE", `/api/v1/held-sales/${heldB.id}`);
    check("a discarded cart is gone", r.status === 404, r);

    // Quotes: priced like a sale, numbered per branch, no stock moved until they are paid.
    const espressoBeforeQuote = await stockOf(cashier, "DR-001");
    const expectQ1 = [lineTotalsOf(espresso, 3, 0), lineTotalsOf(croissant, 2, 100)];
    const q1Grand = expectQ1.reduce((s, l) => s + l.total, 0);
    r = await cashier.post("/api/v1/quotes", {
      items: [{ productId: espresso.id, quantity: 3, discount: 0 }, { productId: croissant.id, quantity: 2, discount: 100 }],
      notes: "Office order, invoice on delivery",
    });
    check("a quote is priced and numbered", r.status === 201 && /^QT-.+-\d{6}$/.test(r.data?.number ?? ""), r);
    const q1 = r.data;
    check("quote totals match the till's own pricing", q1?.grandTotal === q1Grand && q1?.subtotal === expectQ1.reduce((s, l) => s + l.net, 0), { expected: q1Grand, got: q1?.grandTotal });
    check("creating a quote moves no stock", (await stockOf(cashier, "DR-001")) === espressoBeforeQuote);
    r = await cashier.get(`/api/v1/quotes/${q1.id}`);
    check("a quote reads back with its lines and status OPEN", r.status === 200 && r.data.lines.length === 2 && r.data.status === "OPEN", r);

    const customer = (await cashier.get("/api/v1/customers")).data?.find((c) => !c.isArchived);
    r = await cashier.post("/api/v1/quotes", {
      items: [{ productId: espresso.id, quantity: 1 }],
      cartDiscount: 100,
      customerId: customer?.id ?? null,
    });
    check("a cart discount comes off a quote", r.status === 201 && r.data.discountTotal === 100 && r.data.grandTotal === lineTotalsOf(espresso, 1, 100).total, r);
    const q2 = r.data;

    // Paying a quote: the server sells what was quoted, whatever cart the till sends.
    r = await cashier.post("/api/v1/sales", {
      clientSaleUuid: randomUUID(),
      shiftId: currentShift.id,
      items: [{ productId: espresso.id, quantity: 99 }],
      payments: [{ method: "CARD", amount: q1Grand }],
      quoteId: q1.id,
    });
    check("a quote is sold as offered, whatever cart the till sends", r.status === 201 && r.data.grandTotal === q1Grand && r.data.items.length === 2, r);
    const q1Sale = r.data;
    check("selling the quote takes out exactly the quoted stock", (await stockOf(cashier, "DR-001")) === espressoBeforeQuote - 3);
    r = await cashier.get(`/api/v1/quotes/${q1.id}`);
    check("the quote is marked converted to that sale", r.data?.status === "CONVERTED" && r.data?.convertedSaleId === q1Sale.id, r.data);
    r = await cashier.post("/api/v1/sales", {
      clientSaleUuid: randomUUID(),
      shiftId: currentShift.id,
      items: [{ productId: espresso.id, quantity: 1 }],
      payments: [{ method: "CARD", amount: 1 }],
      quoteId: q1.id,
    });
    check("a converted quote cannot be sold twice", r.status === 409, r);
    r = await cashier.post(`/api/v1/quotes/${q1.id}/cancel`);
    check("a converted quote cannot be cancelled", r.status === 409, r);

    r = await cashier.post("/api/v1/sales", {
      clientSaleUuid: randomUUID(),
      shiftId: currentShift.id,
      items: [{ productId: espresso.id, quantity: 1 }],
      payments: [{ method: "CARD", amount: q2.grandTotal }],
      quoteId: q2.id,
    });
    check("the quote's customer is carried onto the sale", r.status === 201 && r.data.customerId === (customer?.id ?? null) && r.data.grandTotal === q2.grandTotal, r);

    r = await cashier.post("/api/v1/quotes", { items: [{ productId: croissant.id, quantity: 1 }] });
    const q3 = r.data;
    r = await cashier.post(`/api/v1/quotes/${q3.id}/cancel`);
    check("an open quote can be cancelled", r.status === 200 && r.data.status === "CANCELLED", r);
    r = await cashier.post(`/api/v1/quotes/${q3.id}/cancel`);
    check("a cancelled quote cannot be cancelled again", r.status === 409, r);
    r = await cashier.post("/api/v1/sales", {
      clientSaleUuid: randomUUID(),
      shiftId: currentShift.id,
      items: [{ productId: croissant.id, quantity: 1 }],
      payments: [{ method: "CARD", amount: 999999 }],
      quoteId: q3.id,
    });
    check("a cancelled quote cannot be sold", r.status === 409, r);

    // Offline sales cannot complete a quote: the quote needs the server's stock and numbering.
    r = await cashier.post("/api/v1/quotes", { items: [{ productId: espresso.id, quantity: 1 }] });
    const q4 = r.data;
    r = await cashier.post("/api/v1/pos/sync", {
      sales: [{
        clientSaleUuid: randomUUID(),
        items: [{ productId: espresso.id, quantity: 1 }],
        payments: [{ method: "CARD", amount: 1 }],
        quoteId: q4.id,
        offlineCreatedAt: new Date().toISOString(),
      }],
    });
    check("an offline sale cannot complete a quote", r.status === 200 && r.data.results[0].status === "failed", r);
    r = await cashier.get(`/api/v1/quotes/${q4.id}`);
    check("the quote stays open after the refused offline sale", r.data?.status === "OPEN", r.data);

    // Invoices: numbered on first print, the same number after that, and never for voided sales.
    r = await cashier.post(`/api/v1/sales/${q1Sale.id}/invoice`);
    check("a completed sale gets an invoice number", r.status === 200 && /^INV-.+-\d{6}$/.test(r.data?.invoiceNumber ?? ""), r);
    const invoiceNo = r.data.invoiceNumber;
    check("the invoice lists the sold lines and the total", r.data.items.length === 2 && r.data.grandTotal === q1Grand, r.data);
    r = await cashier.post(`/api/v1/sales/${q1Sale.id}/invoice`);
    check("printing the invoice again shows the same number", r.status === 200 && r.data.invoiceNumber === invoiceNo, r);
    r = await cashier.get(`/api/v1/sales/${q1Sale.id}`);
    check("the invoice number is kept on the sale", r.data?.invoiceNumber === invoiceNo, r.data);
    r = await cashier.post("/api/v1/sales", {
      clientSaleUuid: randomUUID(),
      shiftId: currentShift.id,
      items: [{ productId: espresso.id, quantity: 1 }],
      payments: [{ method: "CARD", amount: lineTotalsOf(espresso, 1).total }],
    });
    const secondSale = r.data;
    r = await cashier.post(`/api/v1/sales/${secondSale.id}/invoice`);
    check("the next invoice takes the next number", r.status === 200 && seqOf(r.data.invoiceNumber) === seqOf(invoiceNo) + 1, { invoiceNo, got: r.data?.invoiceNumber });
    r = await cashier.post("/api/v1/sales", {
      clientSaleUuid: randomUUID(),
      shiftId: currentShift.id,
      items: [{ productId: croissant.id, quantity: 1 }],
      payments: [{ method: "CARD", amount: lineTotalsOf(croissant, 1).total }],
    });
    const voidable = r.data;
    // Only a manager or admin can void, so the admin session does it.
    r = await admin.post(`/api/v1/sales/${voidable.id}/void`, { reason: "Rang up twice" });
    check("a sale can be voided within its shift", r.status === 200 && r.data.status === "VOIDED", r);
    r = await cashier.post(`/api/v1/sales/${voidable.id}/invoice`);
    check("a voided sale cannot be invoiced", r.status === 409, r);

    // Expenses: managers and admins record them, only admins delete, and cashiers see none of it.
    const today = new Date().toISOString().slice(0, 10);
    r = await admin.post("/api/v1/expenses", { category: "Repairs", description: "Coffee machine service", amount: 4500, taxAmount: 500, paidBy: "CARD", expenseDate: today });
    check("an admin records an expense with its tax part", r.status === 201 && r.data.amount === 4500 && r.data.taxAmount === 500, r);
    const expense = r.data;
    r = await admin.post("/api/v1/expenses", { category: "Repairs", amount: 1000, taxAmount: 2000, paidBy: "CASH" });
    check("the tax part cannot be more than the amount", r.status === 422, r);
    r = await cashier.post("/api/v1/expenses", { category: "Snacks", amount: 300, paidBy: "CASH" });
    check("cashiers cannot record expenses", r.status === 403, r);
    r = await admin.get(`/api/v1/expenses?from=${today}&to=${today}`);
    check(
      "the day's spending totals include the tax split out",
      r.status === 200 && r.data.total >= 4500 && r.data.taxTotal >= 500 && r.data.byCategory.some((c) => c.category === "Repairs" && c.amount >= 4500),
      r.data,
    );
    r = await cashier.get(`/api/v1/expenses?from=${today}&to=${today}`);
    check("cashiers cannot read the expense book", r.status === 403, r);
    r = await admin.get("/api/v1/expenses?from=2026-13");
    check("a malformed date is refused", r.status === 422, r);
    r = await cashier.req("DELETE", `/api/v1/expenses/${expense.id}`);
    check("cashiers cannot delete an expense", r.status === 403, r);
    r = await admin.req("DELETE", `/api/v1/expenses/${expense.id}`);
    check("an admin can delete a mistaken expense", r.status === 200, r);
    r = await admin.req("DELETE", `/api/v1/expenses/${expense.id}`);
    check("a deleted expense is gone", r.status === 404, r);
  }

  // ---------------------------------------------------------------------------------------------
  {
    // Discounts: a customer's default, a percentage or an amount on a line, and a percentage on the cart.
    // Expected figures are worked out here from the seed prices, the way the till and the server both do it.
    section("Phase 2: customer default discounts, line and cart percentages");
    const openShift = (await cashier.get("/api/v1/shifts/current")).data;
    const pct = (amount, hundredths) => Math.round((amount * hundredths) / 10000);
    const rateE = Number(espresso.taxRate);
    const rateC = Number(croissant.taxRate);
    // One line as the server records it: the discount comes off the gross, then tax on what is left.
    const lineOf = (p, qty, discount) => {
      const gross = p.sellingPrice * qty;
      const net = gross - Math.min(discount, gross);
      const tax = taxOn(net, Number(p.taxRate));
      return { discount: gross - net, net, tax, total: net + tax };
    };

    r = await admin.post("/api/v1/customers", { name: "Club Ten Percent", discountKind: "PERCENT", discountValue: 1000 });
    check("a customer can have a percentage default discount", r.status === 201 && r.data.discountKind === "PERCENT" && r.data.discountValue === 1000, r);
    const pctCust = r.data;
    r = await admin.post("/api/v1/customers", { name: "Staff Fifty Cents", discountKind: "FIXED", discountValue: 50 });
    check("a customer can have an amount default discount", r.status === 201 && r.data.discountKind === "FIXED" && r.data.discountValue === 50, r);
    const fixCust = r.data;
    r = await admin.post("/api/v1/customers", { name: "Over Hundred", discountKind: "PERCENT", discountValue: 10001 });
    check("a percentage default cannot be more than 100%", r.status === 422, r);
    r = await admin.post("/api/v1/customers", { name: "Unknown Kind", discountKind: "BOGUS", discountValue: 5 });
    check("an unknown default discount type is refused", r.status === 422, r);
    r = await admin.patch(`/api/v1/customers/${pctCust.id}`, { discountKind: "PERCENT", discountValue: 10001 });
    check("a percentage default cannot be more than 100% when editing", r.status === 422, r);

    // The customer's default applies to a line with no discount of its own.
    const d2 = lineOf(espresso, 2, pct(espresso.sellingPrice * 2, 1000));
    r = await cashier.post("/api/v1/sales", {
      clientSaleUuid: randomUUID(), shiftId: openShift.id, customerId: pctCust.id,
      items: [{ productId: espresso.id, quantity: 2 }],
      payments: [{ method: "CARD", amount: d2.total }],
    });
    check("a customer's default percentage comes off a line with no discount of its own", r.status === 201 && r.data.discountTotal === d2.discount && r.data.grandTotal === d2.total, { expected: d2, got: r.data });

    // A line's own discount replaces the default.
    const own = lineOf(espresso, 1, 100);
    r = await cashier.post("/api/v1/sales", {
      clientSaleUuid: randomUUID(), shiftId: openShift.id, customerId: pctCust.id,
      items: [{ productId: espresso.id, quantity: 1, discount: 100 }],
      payments: [{ method: "CARD", amount: own.total }],
    });
    check("a line's own amount discount replaces the customer's default", r.status === 201 && r.data.discountTotal === 100, r);

    // A line's own percentage replaces the default too.
    const linePct = lineOf(espresso, 1, pct(espresso.sellingPrice, 2500));
    r = await cashier.post("/api/v1/sales", {
      clientSaleUuid: randomUUID(), shiftId: openShift.id, customerId: pctCust.id,
      items: [{ productId: espresso.id, quantity: 1, discountPercent: 2500 }],
      payments: [{ method: "CARD", amount: linePct.total }],
    });
    check("a line's own percentage replaces the customer's default", r.status === 201 && r.data.discountTotal === linePct.discount, { expected: linePct.discount, got: r.data?.discountTotal });

    // An amount default is cents off each unit, so 3 units take 3 x 0.50 off.
    const fix3 = lineOf(espresso, 3, 50 * 3);
    r = await cashier.post("/api/v1/sales", {
      clientSaleUuid: randomUUID(), shiftId: openShift.id, customerId: fixCust.id,
      items: [{ productId: espresso.id, quantity: 3 }],
      payments: [{ method: "CARD", amount: fix3.total }],
    });
    check("an amount default is taken off each unit", r.status === 201 && r.data.discountTotal === fix3.discount, { expected: fix3.discount, got: r.data?.discountTotal });

    // Walk-in sales get no default.
    r = await cashier.post("/api/v1/sales", {
      clientSaleUuid: randomUUID(), shiftId: openShift.id,
      items: [{ productId: espresso.id, quantity: 1 }],
      payments: [{ method: "CARD", amount: lineOf(espresso, 1, 0).total }],
    });
    check("a walk-in sale gets no default discount", r.status === 201 && r.data.discountTotal === 0, r);

    // A line cannot carry both a percentage and an amount, and neither can the cart.
    r = await cashier.post("/api/v1/sales", {
      clientSaleUuid: randomUUID(), shiftId: openShift.id,
      items: [{ productId: espresso.id, quantity: 1, discount: 100, discountPercent: 1000 }],
      payments: [{ method: "CARD", amount: 999999 }],
    });
    check("a line cannot have both a percentage and an amount", r.status === 422, r);
    r = await cashier.post("/api/v1/sales", {
      clientSaleUuid: randomUUID(), shiftId: openShift.id,
      items: [{ productId: espresso.id, quantity: 1 }],
      cartDiscount: 100, cartDiscountPercent: 1000,
      payments: [{ method: "CARD", amount: 999999 }],
    });
    check("the cart cannot have both a percentage and an amount", r.status === 422, r);

    // A percentage on the cart is taken off the net after line discounts, shared across lines by weight.
    const gE = espresso.sellingPrice * 2;
    const gC = croissant.sellingPrice * 1;
    const netAll = gE + gC;
    const cartDisc = pct(netAll, 1000);
    const shareE = Math.floor((cartDisc * gE) / netAll);
    const shareC = Math.floor((cartDisc * gC) / netAll);
    const shareEFinal = shareE + (cartDisc - shareE - shareC); // the rounding remainder goes to the first line
    const cartTotal = (gE - shareEFinal) + taxOn(gE - shareEFinal, rateE) + (gC - shareC) + taxOn(gC - shareC, rateC);
    r = await cashier.post("/api/v1/sales", {
      clientSaleUuid: randomUUID(), shiftId: openShift.id,
      items: [{ productId: espresso.id, quantity: 2 }, { productId: croissant.id, quantity: 1 }],
      cartDiscountPercent: 1000,
      payments: [{ method: "CARD", amount: cartTotal }],
    });
    check("a cart percentage is shared across the lines and recorded in full", r.status === 201 && r.data.discountTotal === cartDisc && r.data.grandTotal === cartTotal, { expected: { cartDisc, cartTotal }, got: r.data });

    // Held carts keep their percentages and their customer.
    r = await cashier.post("/api/v1/held-sales", {
      items: [{ productId: espresso.id, quantity: 1, discountPercent: 1000 }],
      cartDiscountPercent: 500,
      customerId: pctCust.id,
    });
    check("a held cart keeps its percentages and customer", r.status === 201 && r.data.payload.items[0].discountPercent === 1000 && r.data.payload.cartDiscountPercent === 500 && r.data.payload.customerId === pctCust.id, r);
    const heldPct = r.data;
    r = await cashier.post(`/api/v1/held-sales/${heldPct.id}/recall`);
    check("a recalled cart returns its percentages", r.status === 200 && r.data.payload.items[0].discountPercent === 1000 && r.data.payload.cartDiscountPercent === 500, r);

    // A quote takes the default when it is made. The default is removed afterwards, and the quote still sells at its offered price.
    const qd = pct(espresso.sellingPrice, 1000);
    const qNet = espresso.sellingPrice - qd;
    const qTotal = qNet + taxOn(qNet, rateE);
    r = await cashier.post("/api/v1/quotes", { items: [{ productId: espresso.id, quantity: 1 }], customerId: pctCust.id });
    check("a quote takes the customer's default discount", r.status === 201 && r.data.discountTotal === qd && r.data.grandTotal === qTotal, { expected: { qd, qTotal }, got: r.data });
    const qPct = r.data;
    r = await admin.patch(`/api/v1/customers/${pctCust.id}`, { discountKind: null });
    check("a customer's default discount can be removed", r.status === 200 && r.data.discountKind === null && r.data.discountValue === 0, r);
    r = await cashier.post("/api/v1/sales", {
      clientSaleUuid: randomUUID(), shiftId: openShift.id,
      items: [{ productId: espresso.id, quantity: 1 }],
      payments: [{ method: "CARD", amount: qTotal }],
      quoteId: qPct.id,
    });
    check("a quote sells at the discount it was offered with, even after the default is removed", r.status === 201 && r.data.discountTotal === qd && r.data.grandTotal === qTotal, r);
    r = await admin.patch(`/api/v1/customers/${pctCust.id}`, { discountKind: "PERCENT", discountValue: 1000 });
    check("the percentage default is restored", r.status === 200 && r.data.discountKind === "PERCENT", r);

    // Offline: the till charged the default and sends it with the line. The server does not look the customer's
    // settings up again, so changing the default afterwards cannot change the sale.
    r = await admin.patch(`/api/v1/customers/${fixCust.id}`, { discountKind: "FIXED", discountValue: 200 });
    check("the default can be changed while the till is offline", r.status === 200 && r.data.discountValue === 200, r);
    // Sale A: the till wrote the default (50 each, so 100 on two units) into the line. The default is now 200.
    // Sale B: the till sent no discount on its line. The server must not add today's default offline.
    const offA = lineOf(espresso, 2, 50 * 2);
    const offB = lineOf(espresso, 1, 0);
    r = await cashier.post("/api/v1/pos/sync", {
      sales: [
        {
          clientSaleUuid: randomUUID(),
          customerId: fixCust.id,
          items: [{ productId: espresso.id, quantity: 2, unitPrice: espresso.sellingPrice, discount: 100, discountPercent: 0 }],
          payments: [{ method: "CARD", amount: offA.total }],
          offlineCreatedAt: new Date().toISOString(),
        },
        {
          clientSaleUuid: randomUUID(),
          customerId: fixCust.id,
          items: [{ productId: espresso.id, quantity: 1, unitPrice: espresso.sellingPrice, discount: 0, discountPercent: 0 }],
          payments: [{ method: "CARD", amount: offB.total }],
          offlineCreatedAt: new Date().toISOString(),
        },
      ],
    });
    check("offline sales with their customer's discounts are synced", r.status === 200 && r.data.results.every((x) => x.status === "synced"), r);
    // The sales list's "to" is an instant, so it runs to tomorrow's midnight to take in everything from today.
    const todayIso = new Date().toISOString().slice(0, 10);
    const tomorrowIso = new Date(Date.now() + 86_400_000).toISOString().slice(0, 10);
    r = await admin.get(`/api/v1/sales?from=${todayIso}&to=${tomorrowIso}`);
    const todaysSales = r.data ?? [];
    const saleA = todaysSales.find((s) => s.customerId === fixCust.id && s.grandTotal === offA.total && s.discountTotal === 100);
    check("the offline sale keeps the discount the till charged", Boolean(saleA), { expected: { discount: 100, total: offA.total } });
    const saleB = todaysSales.find((s) => s.customerId === fixCust.id && s.grandTotal === offB.total && s.discountTotal === 0);
    check("the server does not add today's default to an offline sale", Boolean(saleB), { expected: { discount: 0, total: offB.total } });
    r = await admin.patch(`/api/v1/customers/${fixCust.id}`, { discountKind: "FIXED", discountValue: 50 });

    // The default is shown on the customer list.
    r = await cashier.get("/api/v1/customers");
    const listed = r.data?.find((c) => c.id === fixCust.id);
    check("the customer list shows each customer's default discount", listed?.discountKind === "FIXED" && listed?.discountValue === 50, listed);
  }

  section("PIN lockout: wrong PINs are throttled");
  let lastStatus = 0;
  for (let i = 0; i < 10; i++) {
    lastStatus = (await cashier.post("/api/v1/auth/pin-switch", { pin: "1111" })).status;
  }
  check("ten wrong PINs are each refused with 401", lastStatus === 401, lastStatus);
  r = await cashier.post("/api/v1/auth/pin-switch", { pin: "246810" });
  check("the correct PIN is refused once the till is locked", r.status === 429, r);

  // ---------------------------------------------------------------------------------------------
  section("Cash-up: the drawer balances to the cent");
  r = await admin.patch("/api/v1/business", { allowOfflinePinSwitch: false });
  check("admin turns offline PIN switching off again", r.status === 200, r);
  r = await admin.get("/api/v1/business");
  check("business settings are back to the defaults", r.data?.allowNegativeStock === true && r.data?.allowOfflinePinSwitch === false, r.data);

  // The lockout above applies to PIN switching only; closing the shift uses the session.
  r = await cashier.post("/api/v1/shifts/close", { actualCash: 20000 + drawerCash });
  check("Main shift closes with expected cash equal to counted cash", r.status === 200 && r.data.expectedCash === 20000 + drawerCash, r.data);
  check("cash variance is exactly zero", r.data?.variance === 0, r.data);
  check("close returns the Z report with the cash movements", r.data?.report?.cashMovements?.paidOut === 500 && r.data?.report?.cashMovements?.paidIn === 300, r.data?.report);
  check("Z report expected cash matches the count", r.data?.report?.expectedCash === 20000 + drawerCash, r.data?.report);

  r = await admin.get(`/api/v1/shifts/${mainShift.id}/z-report`);
  check(
    "Z report for the closed shift matches the close",
    r.status === 200 && r.data.expectedCash === 20000 + drawerCash && r.data.actualCash === 20000 + drawerCash && r.data.variance === 0,
    r.data,
  );
  check("Z report lists each cash movement with its reason", r.data?.cashMovements?.items?.map((m) => m.reason).join("|") === "Milk delivery|Coins from the safe", r.data?.cashMovements);
  r = await cashier.post("/api/v1/shifts/current/cash-movements", { kind: "PAID_OUT", amount: 100, reason: "After close" });
  check("no cash can be moved once the shift is closed", r.status === 409, r);

  console.log(`\n${passed} passed, ${failed} failed`);
  if (failed) {
    console.log("Failed:", fails.join("; "));
    process.exitCode = 1;
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
