// Real-life business scenarios, run end to end against the app. Run on a freshly seeded database,
// after scripts/api-test.mjs, and only once per seed: the last scenario triggers a 15-minute PIN lockout.
//
//   BASE=http://127.0.0.1:3100 node scripts/scenario-test.mjs
//
// Scenarios: a corner cafe (cash, card, split, receipt order), a regular on account (credit limit,
// paying down a tab), a customer who moves away (archiving), a shop that stops overselling,
// a second branch, a till that goes offline (receipt blocks), offline cashier switching, a PIN
// lockout, and a cash-up that balances to the cent.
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
