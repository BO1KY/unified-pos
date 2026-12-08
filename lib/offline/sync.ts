import { api, NetworkError } from "../api-client";
import { getDb } from "./db";

type SyncResponse = { results: { clientSaleUuid: string; status: "synced" | "duplicate" | "failed"; error?: string }[] };

// Pushes queued offline sales oldest-first in batches. Synced and duplicate rows are removed.
// Failed rows stay in the queue, marked, so a manager can see why they were refused.
export async function flushQueue(): Promise<{ synced: number; failed: number; pending: number }> {
  const db = getDb();
  const rows = await db.queue.orderBy("offlineCreatedAt").toArray();
  let synced = 0;
  let failed = 0;

  for (let i = 0; i < rows.length; i += 50) {
    const batch = rows.slice(i, i + 50);
    let response: SyncResponse;
    try {
      response = await api<SyncResponse>("/api/v1/pos/sync", { body: { sales: batch.map((r) => r.payload) } });
    } catch (err) {
      if (err instanceof NetworkError) break; // still offline; try again later
      throw err;
    }
    const byUuid = new Map(response.results.map((r) => [r.clientSaleUuid, r]));
    for (const row of batch) {
      const result = byUuid.get(row.clientSaleUuid);
      if (!result) continue;
      if (result.status === "failed") {
        failed++;
        await db.queue.update(row.clientSaleUuid, { status: "failed", lastError: result.error });
      } else {
        synced++;
        await db.queue.delete(row.clientSaleUuid);
      }
    }
  }
  const pending = await db.queue.count();
  return { synced, failed, pending };
}
