import { prisma } from "./db";

// Failed sign-in and PIN attempts are counted in the database, so every app instance shares one
// limit: 10 failures per key within 15 minutes. A restart does not clear it.
const WINDOW_MS = 15 * 60 * 1000;
const MAX_FAILURES = 10;

export async function loginBlocked(key: string): Promise<boolean> {
  const row = await prisma.loginAttempt.findUnique({ where: { key } });
  if (!row || Date.now() - row.windowStart.getTime() > WINDOW_MS) return false;
  return row.failures >= MAX_FAILURES;
}

export async function recordLoginFailure(key: string): Promise<void> {
  const now = new Date();
  const row = await prisma.loginAttempt.findUnique({ where: { key } });
  if (!row || now.getTime() - row.windowStart.getTime() > WINDOW_MS) {
    await prisma.loginAttempt.upsert({
      where: { key },
      create: { key, failures: 1, windowStart: now },
      update: { failures: 1, windowStart: now },
    });
  } else {
    await prisma.loginAttempt.update({ where: { key }, data: { failures: { increment: 1 } } });
  }
  // Expired windows carry no information, so remove them to keep the table small.
  await prisma.loginAttempt.deleteMany({ where: { windowStart: { lt: new Date(now.getTime() - WINDOW_MS) } } });
}

export async function clearLoginFailures(key: string): Promise<void> {
  await prisma.loginAttempt.deleteMany({ where: { key } });
}
