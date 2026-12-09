import nodemailer from "nodemailer";

// Outgoing email for receipts, website enquiries and test messages. It is set up only through
// environment variables (SMTP_*), so the SMTP password never sits in the database or on a screen.

export class MailError extends Error {}

type Settings = { host: string; port: number; secure: boolean; user?: string; pass?: string; from: string };

function settings(): Settings | null {
  const host = process.env.SMTP_HOST?.trim();
  if (!host) return null;
  const port = Number(process.env.SMTP_PORT ?? 587);
  return {
    host,
    port,
    // Port 465 uses TLS from the first byte; other ports use STARTTLS when the server offers it.
    secure: process.env.SMTP_SECURE === "true" || port === 465,
    user: process.env.SMTP_USER || undefined,
    pass: process.env.SMTP_PASS || undefined,
    from: process.env.SMTP_FROM || process.env.SMTP_USER || "",
  };
}

export const mailConfigured = () => settings() !== null;

// What the admin screen may show. The password is deliberately absent.
export function mailStatus() {
  const s = settings();
  if (!s) return { configured: false as const, host: null, port: null, secure: null, from: null };
  return { configured: true as const, host: s.host, port: s.port, secure: s.secure, from: s.from };
}

export async function sendMail(message: { to: string; subject: string; text: string; replyTo?: string }) {
  const s = settings();
  if (!s) throw new MailError("Email is not set up. Add the SMTP_* settings to .env and restart the app.");
  if (!s.from) throw new MailError("Set SMTP_FROM to the address that mail is sent from.");
  const transport = nodemailer.createTransport({
    host: s.host,
    port: s.port,
    secure: s.secure,
    auth: s.user ? { user: s.user, pass: s.pass ?? "" } : undefined,
    connectionTimeout: 10_000,
    greetingTimeout: 10_000,
    socketTimeout: 20_000,
  });
  try {
    await transport.sendMail({
      from: s.from,
      to: message.to,
      subject: message.subject,
      text: message.text,
      replyTo: message.replyTo,
    });
  } catch (err) {
    // Log the reason on the server only; the caller gets a message that is safe to show.
    console.error("[mail] send failed:", err instanceof Error ? err.message : err);
    throw new MailError("The message could not be sent. Check the SMTP settings and try again.");
  } finally {
    transport.close();
  }
}
