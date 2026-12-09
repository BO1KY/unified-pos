import { readJson, requireSession, ok, route } from "../../../../../lib/http";
import { receiptBlockSchema } from "../../../../../lib/schemas";
import { reserveReceiptBlock } from "../../../../../lib/receipts";

// A till reserves a block of receipt numbers before it goes offline. Any signed-in till may ask.
export const POST = route(async (req) => {
  const session = await requireSession();
  const body = receiptBlockSchema.parse(await readJson(req));
  return ok(await reserveReceiptBlock(session, body.size), 201);
});
