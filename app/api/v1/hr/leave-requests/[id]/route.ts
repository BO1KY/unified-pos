import { prisma } from "../../../../../../lib/db";
import { ApiError, ok, readJson, requireSession, route } from "../../../../../../lib/http";
import { assertNoOverlap, balanceFor, leaveDecisionSchema, ownEmployee } from "../../../../../../lib/hr";
import { can } from "../../../../../../lib/rbac";

type Ctx = { params: Promise<{ id: string }> };

// Decide a request. Managers approve or refuse pending requests, and can cancel pending or approved ones.
// The person who asked can cancel their own pending request.
export const PATCH = route<Ctx>(async (req, { params }) => {
  const session = await requireSession();
  const { id } = await params;
  const body = leaveDecisionSchema.parse(await readJson(req));
  const request = await prisma.leaveRequest.findFirst({ where: { id, businessId: session.businessId } });
  if (!request) throw new ApiError(404, "Leave request not found");
  const manager = can.manageStaffRecords(session.role);
  const decidedAt = new Date();

  if (body.decision === "CANCEL") {
    const own = await ownEmployee(session.businessId, session.sub);
    const isOwn = own?.id === request.employeeId;
    const allowed = (manager && (request.status === "PENDING" || request.status === "APPROVED")) || (isOwn && request.status === "PENDING");
    if (!allowed) throw new ApiError(403, "You cannot cancel this request");
    return ok(
      await prisma.leaveRequest.update({
        where: { id: request.id },
        data: { status: "CANCELLED", decidedById: session.sub, decidedAt, decisionNote: body.note || null },
      }),
    );
  }

  if (!manager) throw new ApiError(403, "Only managers can approve or refuse leave");
  if (request.status !== "PENDING") throw new ApiError(409, "Only a pending request can be approved or refused");

  if (body.decision === "REFUSE") {
    return ok(
      await prisma.leaveRequest.update({
        where: { id: request.id },
        data: { status: "REFUSED", decidedById: session.sub, decidedAt, decisionNote: body.note },
      }),
    );
  }

  // APPROVE: the dates must be free and the person must have enough of this leave type left.
  const start = request.startDate.toISOString().slice(0, 10);
  const end = request.endDate.toISOString().slice(0, 10);
  await assertNoOverlap(session.businessId, request.employeeId, start, end, ["APPROVED"], request.id);
  const balance = await balanceFor(session.businessId, request.employeeId, request.leaveTypeId, String(request.startDate.getUTCFullYear()));
  if (balance.remaining < request.days) {
    throw new ApiError(422, `Only ${Math.max(balance.remaining, 0)} day(s) of this leave are left, and the request asks for ${request.days}`);
  }
  return ok(
    await prisma.leaveRequest.update({
      where: { id: request.id },
      data: { status: "APPROVED", decidedById: session.sub, decidedAt, decisionNote: body.note || null },
    }),
  );
});
