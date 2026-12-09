"use client";

import { useState } from "react";
import { api } from "../../lib/api-client";

// Sends the receipt of a completed sale to a customer's email. Only shown when the sale reached the
// server (online); an offline sale has no server record to email until it syncs.
export function EmailReceipt({ saleId }: { saleId: string }) {
  const [to, setTo] = useState("");
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<{ ok: boolean; text: string } | null>(null);

  async function send(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const address = to.trim();
    setBusy(true);
    setNote(null);
    try {
      await api(`/api/v1/sales/${saleId}/email`, { body: { to: address } });
      setNote({ ok: true, text: `Receipt sent to ${address}` });
      setTo("");
    } catch (err) {
      setNote({ ok: false, text: err instanceof Error ? err.message : "The receipt could not be sent" });
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={send} className="mt-4 space-y-2">
      <div className="flex gap-2">
        <input
          type="email"
          required
          value={to}
          onChange={(e) => setTo(e.target.value)}
          placeholder="Email this receipt to…"
          aria-label="Customer email for the receipt"
          className="flex-1 rounded-lg border border-line-strong px-3 py-2 text-sm"
        />
        <button disabled={busy || !to.trim()} className="rounded-lg border border-line-strong px-4 py-2 text-sm font-semibold disabled:opacity-50">
          {busy ? "Sending…" : "Email"}
        </button>
      </div>
      {note && <p className={`text-sm ${note.ok ? "text-green-700" : "text-danger"}`}>{note.text}</p>}
    </form>
  );
}
