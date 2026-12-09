import { api, NetworkError } from "../api-client";
import { checkPinVerifier } from "../pin";
import { getDb } from "./db";

// Client-side state for a till that may go offline: its receipt-number block, the cashier PIN
// roster (when the business allows offline switching), and which cashier is active offline.

export type ReceiptBlock = { prefix: string; next: number; to: number };
export type PinRoster = { enabled: boolean; cashiers: { id: string; name: string; role: string; verifier: string }[] };
export type OfflineCashier = { id: string; name: string };

// Ask for a new block when fewer numbers than this remain.
const LOW_WATER = 5;

// Refreshes the receipt block while online. Numbers left over from an old block become gaps,
// which is why the block is only replaced when it is nearly used up.
export async function refreshReceiptBlock(): Promise<void> {
  const db = getDb();
  const current = (await db.meta.get("receiptBlock"))?.value as ReceiptBlock | undefined;
  if (current && current.to - current.next + 1 >= LOW_WATER) return;
  try {
    const block = await api<{ prefix: string; from: number; to: number }>("/api/v1/pos/receipt-block", { body: {} });
    await db.meta.put({ key: "receiptBlock", value: { prefix: block.prefix, next: block.from, to: block.to } });
  } catch (err) {
    if (!(err instanceof NetworkError)) throw err;
  }
}

// Takes the next printed receipt number from the block, or null once the block is used up.
export async function takeOfflineReceiptNumber(): Promise<string | null> {
  const db = getDb();
  return db.transaction("rw", db.meta, async () => {
    const block = (await db.meta.get("receiptBlock"))?.value as ReceiptBlock | undefined;
    if (!block || block.next > block.to) return null;
    const n = block.next;
    await db.meta.put({ key: "receiptBlock", value: { ...block, next: n + 1 } });
    return `${block.prefix}-${String(n).padStart(6, "0")}`;
  });
}

export async function refreshPinRoster(): Promise<PinRoster> {
  const db = getDb();
  const roster = await api<PinRoster>("/api/v1/pos/pin-roster");
  await db.meta.put({ key: "pinRoster", value: roster });
  return roster;
}

export async function cachedPinRoster(): Promise<PinRoster | null> {
  return ((await getDb().meta.get("pinRoster"))?.value as PinRoster | undefined) ?? null;
}

// Finds the cashier whose PIN matches, using the verifiers cached on this till.
export async function findCashierByPin(pin: string): Promise<OfflineCashier | null> {
  const roster = await cachedPinRoster();
  if (!roster?.enabled) return null;
  for (const c of roster.cashiers) {
    if (await checkPinVerifier(pin, c.verifier)) return { id: c.id, name: c.name };
  }
  return null;
}

export async function getOfflineCashier(): Promise<OfflineCashier | null> {
  return ((await getDb().meta.get("offlineCashier"))?.value as OfflineCashier | undefined) ?? null;
}

export async function setOfflineCashier(cashier: OfflineCashier | null): Promise<void> {
  const db = getDb();
  if (cashier) await db.meta.put({ key: "offlineCashier", value: cashier });
  else await db.meta.delete("offlineCashier");
}
