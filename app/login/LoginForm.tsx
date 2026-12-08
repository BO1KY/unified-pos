"use client";

import { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { api, ApiClientError } from "../../lib/api-client";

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
      <label className="block text-sm font-medium">Email
        <input name="email" type="email" required autoComplete="username" className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" />
      </label>
      <label className="block text-sm font-medium">Password
        <input name="password" type="password" required autoComplete="current-password" className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" />
      </label>
      {error && <p className="text-sm text-red-600">{error}</p>}
      <button disabled={busy} className="w-full rounded-lg bg-[var(--brand)] py-2.5 font-semibold text-white disabled:opacity-60">
        {busy ? "Signing in…" : "Sign in"}
      </button>
    </form>
  );
}
