import { ok, readJson, requireSession, route } from "../../../../../lib/http";
import { syncSchema } from "../../../../../lib/schemas";
import { createSale } from "../../../../../lib/sales";

// Receives sales queued offline. Processed oldest-first; each sale is idempotent on clientSaleUuid,
// so retries after a dropped connection never create duplicates.
export const POST = route(async (req) => {
  const session = await requireSession();
  const { sales } = syncSchema.parse(await readJson(req));
  const ordered = [...sales].sort(
    (a, b) => (a.offlineCreatedAt ? new Date(a.offlineCreatedAt).getTime() : 0) - (b.offlineCreatedAt ? new Date(b.offlineCreatedAt).getTime() : 0),
  );

  const results: { clientSaleUuid: string; status: string; receiptNumber?: string; error?: string }[] = [];
  for (const s of ordered) {
    try {
      const { sale, duplicate } = await createSale(session, { ...s, offlineCreatedAt: s.offlineCreatedAt ?? new Date() });
      results.push({ clientSaleUuid: s.clientSaleUuid, status: duplicate ? "duplicate" : "synced", receiptNumber: sale.receiptNumber });
    } catch (err) {
      results.push({
        clientSaleUuid: s.clientSaleUuid,
        status: "failed",
        error: err instanceof Error ? err.message : "Sync failed",
      });
    }
  }
  return ok({ results });
});
