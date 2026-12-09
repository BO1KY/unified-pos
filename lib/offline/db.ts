import Dexie, { type Table } from "dexie";

export type CachedProduct = {
  id: string;
  sku: string;
  barcode: string | null;
  name: string;
  sellingPrice: number;
  taxRate: number;
  trackInventory: boolean;
  stock: number | null;
};

export type QueuedSale = {
  clientSaleUuid: string;
  offlineCreatedAt: string;
  payload: {
    clientSaleUuid: string;
    shiftId: string | null;
    customerId: string | null;
    items: { productId: string; quantity: number; unitPrice: number; discount: number }[];
    payments: { method: string; amount: number }[];
    cartDiscount: number;
    offlineCreatedAt: string;
    // The cashier switched to offline, if any, and the receipt number taken from the till's block.
    cashierId?: string | null;
    offlineReceiptNumber?: string | null;
  };
  status: "pending" | "failed";
  lastError?: string;
  localReceiptNumber: string;
};

export type MetaRow = { key: string; value: unknown };

class PosDb extends Dexie {
  products!: Table<CachedProduct, string>;
  queue!: Table<QueuedSale, string>;
  meta!: Table<MetaRow, string>;

  constructor() {
    super("pos-offline");
    this.version(1).stores({
      products: "id, barcode, sku, name",
      queue: "clientSaleUuid, offlineCreatedAt, status",
      meta: "key",
    });
  }
}

// Created lazily in the browser only. Dexie needs IndexedDB, which does not exist on the server.
let instance: PosDb | null = null;
export function getDb(): PosDb {
  if (!instance) instance = new PosDb();
  return instance;
}
