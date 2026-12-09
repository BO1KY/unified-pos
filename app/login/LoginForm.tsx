"use client";

import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { api, ApiClientError } from "../../lib/api-client";

const field =
  "mt-1.5 block min-h-11 w-full rounded-control border border-line-strong bg-card px-3 py-2 text-base text-ink placeholder:text-muted focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand sm:text-sm";

// Role-based landing page. The `next` param is honoured only if it stays inside /app.
export default function LoginForm() {
  const router = useRouter();
  const params = useSearchParams();
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setBusy(true);
    setError("");
    const form = new FormData(e.currentTarget);
    try {
      const user = await api<{ role: "ADMIN" | "MANAGER" | "CASHIER" }>("/api/v1/auth/login", {
        body: { email: form.get("email"), password: form.get("password") },
      });
      const next = params.get("next");
      const roleHome = user.role === "CASHIER" ? "/app/pos" : "/app/back-office";
      router.replace(next && next.startsWith("/app") ? next : roleHome);
    } catch (err) {
      setError(err instanceof ApiClientError ? err.message : "Could not sign in. Check your connection.");
      setBusy(false);
    }
  }

  return (
    <form onSubmit={onSubmit} className="space-y-4">
      <label className="block text-sm font-medium text-ink">
        Email
        <input name="email" type="email" required autoComplete="username" className={field} />
      </label>
      <label className="block text-sm font-medium text-ink">
        Password
        <input name="password" type="password" required autoComplete="current-password" className={field} />
      </label>
      {error && (
        <p role="alert" className="rounded-control bg-danger/10 px-3 py-2 text-sm text-danger">
          {error}
        </p>
      )}
      <button
        disabled={busy}
        className="min-h-11 w-full rounded-control bg-brand px-4 py-2.5 font-semibold text-white hover:bg-brand-dark focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-brand disabled:opacity-60"
      >
        {busy ? "Signing in…" : "Sign in"}
      </button>
    </form>
  );
}
