"use client";

import { useEffect, useState } from "react";
import { api } from "../../lib/api-client";
import { Card, btn, input, useAction } from "./shared";

type MailStatus = {
  configured: boolean;
  host: string | null;
  port: number | null;
  secure: boolean | null;
  from: string | null;
  defaultRecipient: string | null;
};

// Shows whether SMTP is set up and sends a test message. Set-up happens in .env (see the README), so the
// SMTP password is never typed into the browser or stored in the database.
export function EmailSettings() {
  const { error, message, run } = useAction();
  const [status, setStatus] = useState<MailStatus | null>(null);
  const [to, setTo] = useState("");

  useEffect(() => {
    run(async () => setStatus(await api<MailStatus>("/api/v1/settings/email")));
  }, []);

  async function sendTest(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    await run(
      () => api("/api/v1/settings/email/test", { body: to.trim() ? { to: to.trim() } : {} }),
      "Test email sent. Check the inbox and the spam folder.",
    );
  }

  return (
    <Card title="Email">
      <div className="space-y-3 text-sm">
        {status?.configured ? (
          <p>
            Connected to <code>{status.host}:{status.port}</code>
            {status.secure ? " over TLS" : ""}, sending from <code>{status.from}</code>.
          </p>
        ) : (
          <p className="rounded-lg bg-amber-50 p-3 text-amber-800">
            Email is not set up yet. Add the SMTP settings to <code>.env</code> and restart the app.
            Until then, website enquiries are still saved in the back office, and receipts cannot be emailed.
          </p>
        )}
        <p className="text-slate-600">
          Used for website enquiries (the business email is notified, and replying answers the customer directly) and for
          receipts emailed from the till.
        </p>
        <pre className="overflow-x-auto rounded-lg bg-slate-50 p-3 text-xs text-slate-700">{`SMTP_HOST=smtp.example.com
SMTP_PORT=587
SMTP_USER=orders@example.com
SMTP_PASS=your-app-password
SMTP_FROM="Your Shop <orders@example.com>"`}</pre>
        {error && <p className="rounded-lg bg-red-50 p-3 text-red-700">{error}</p>}
        {message && <p className="rounded-lg bg-green-50 p-3 text-green-800">{message}</p>}
        <form onSubmit={sendTest} className="flex flex-wrap gap-2">
          <input
            type="email"
            value={to}
            onChange={(e) => setTo(e.target.value)}
            placeholder={status?.defaultRecipient ?? "address to send the test to"}
            aria-label="Address for the test email"
            className={`${input} max-w-xs`}
          />
          <button disabled={!status?.configured} className={btn}>Send test email</button>
        </form>
      </div>
    </Card>
  );
}
