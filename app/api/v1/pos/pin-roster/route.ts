import { prisma } from "../../../../../lib/db";
import { ok, requireSession, route } from "../../../../../lib/http";

// Cashiers on this branch who have a PIN verifier, for switching offline. Empty unless the admin
// has allowed offline PIN switching, because the verifiers let a till try PIN guesses on its own.
export const GET = route(async () => {
  const session = await requireSession();
  const business = await prisma.business.findUniqueOrThrow({
    where: { id: session.businessId },
    select: { allowOfflinePinSwitch: true },
  });
  if (!business.allowOfflinePinSwitch) return ok({ enabled: false, cashiers: [] });

  const users = await prisma.user.findMany({
    where: { businessId: session.businessId, branchId: session.branchId, isActive: true, pinVerifier: { not: null } },
    select: { id: true, name: true, role: true, pinVerifier: true },
    orderBy: { name: "asc" },
  });
  return ok({
    enabled: true,
    cashiers: users.map((u) => ({ id: u.id, name: u.name, role: u.role, verifier: u.pinVerifier })),
  });
});
