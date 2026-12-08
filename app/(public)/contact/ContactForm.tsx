"use client";

import { useState } from "react";
import { api, ApiClientError } from "../../../lib/api-client";

export default function ContactForm() {
  const [status, setStatus] = useState<"idle" | "sending" | "sent" | "error">("idle");
  const [message, setMessage] = useState("");

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    setStatus("sending");
    try {
      await api("/api/v1/inquiries", {
        body: {
          name: form.get("name"),
          email: form.get("email"),
          message: form.get("message"),
        },
      });
      setStatus("sent");
      (e.target as HTMLFormElement).reset();
    } catch (err) {
      setStatus("error");
      setMessage(err instanceof ApiClientError ? err.message : "Could not send. Please try again.");
    }
  }

  if (status === "sent") return <p className="rounded-lg bg-green-50 p-4 text-green-800">Thanks, we have your message and will reply soon.</p>;

  return (
    <form onSubmit={onSubmit} className="space-y-4 rounded-xl bg-white p-6 shadow-sm">
      <label className="block text-sm font-medium">Name
        <input name="name" required className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" />
      </label>
      <label className="block text-sm font-medium">Email
        <input name="email" type="email" required className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" />
      </label>
      <label className="block text-sm font-medium">Message
        <textarea name="message" required rows={5} minLength={5} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" />
      </label>
      {status === "error" && <p className="text-sm text-red-600">{message}</p>}
      <button disabled={status === "sending"} className="rounded-lg bg-[var(--brand)] px-5 py-2.5 font-semibold text-white disabled:opacity-60">
        {status === "sending" ? "Sending…" : "Send message"}
      </button>
    </form>
  );
}
