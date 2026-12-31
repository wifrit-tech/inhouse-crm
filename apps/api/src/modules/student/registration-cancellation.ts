import type { Prisma } from "../../generated/prisma/client.js";
import { ApiError } from "../../lib/errors.js";
import { readFeeTotals, rupees } from "../consultancy/fees.js";
import { hasOpenPaymentLink } from "../payments/link-service.js";
import { hasOpenAttempt, lockStudentPayments } from "../payments/registration-fee.js";

export type StudentRegistrationActor = {
  organizationId: string;
  userId: string;
  role: string;
  /** The leads a LEAD_MANAGER can see. Required for that role. */
  leadWhere?: Prisma.LeadWhereInput;
};

const assertStaffRole = ({ role, leadWhere }: StudentRegistrationActor) => {
  if (role !== "CRM_ORGANIZATION_ADMIN" && role !== "COUNSELLOR" && !(role === "LEAD_MANAGER" && leadWhere)) {
    throw new ApiError(403, "FORBIDDEN", "You cannot manage student registrations.");
  }
};

const studentScope = (actor: StudentRegistrationActor, studentId: string) => ({
  id: studentId,
  organizationId: actor.organizationId,
  ...(actor.role === "COUNSELLOR" ? { lead: { assignedToId: actor.userId } } : {}),
  ...(actor.role === "LEAD_MANAGER" && Object.keys(actor.leadWhere ?? {}).length ? { lead: actor.leadWhere } : {}),
});

export const cancelStudentRegistrationInTransaction = async (
  tx: Prisma.TransactionClient,
  actor: StudentRegistrationActor,
  studentId: string,
  reason: string,
  /** The admin was told how much the student paid, and confirmed. */
  confirmPaid = false,
) => {
  assertStaffRole(actor);
  const student = await tx.student.findFirst({
    where: studentScope(actor, studentId),
    select: { id: true, organizationId: true, userId: true, cancelledAt: true },
  });
  if (!student) throw new ApiError(404, "NOT_FOUND", "Student registration not found.");
  if (student.cancelledAt) throw new ApiError(409, "REGISTRATION_ALREADY_CANCELLED", "This student registration is already cancelled.");

  await lockStudentPayments(tx, actor.organizationId, student.id);
  if (await hasOpenPaymentLink(tx, actor.organizationId, student.id))
    throw new ApiError(409, "PAYMENT_LINK_ACTIVE", "This student has an active payment link. Cancel the link before cancelling the registration.");
  if (await hasOpenAttempt(tx, actor.organizationId, student.id))
    throw new ApiError(409, "PAYMENT_IN_PROGRESS", "This student has a payment in progress. Wait until it is finished, at most one hour, and try again.");
  // The verified registration fee and the consultancy payments that were not reversed.
  const fee = await readFeeTotals(tx, actor.organizationId, student.id);
  if (fee.chequesPending.greaterThan(0))
    throw new ApiError(409, "CHEQUE_PENDING", `A consultancy cheque of ${rupees(fee.chequesPending)} is still pending. Mark it cleared or bounced on the student's statement, then cancel the registration.`);
  const received = fee.registration.plus(fee.paid);
  if (received.greaterThan(0)) {
    if (actor.role !== "CRM_ORGANIZATION_ADMIN")
      throw new ApiError(
        409,
        fee.registration.greaterThan(0) ? "VERIFIED_REGISTRATION_PAYMENT" : "CONSULTANCY_FEE_PAID",
        "This student has already paid, so only your Organization Admin can cancel the registration.",
      );
    if (!confirmPaid)
      throw new ApiError(
        409,
        "CONFIRM_PAID_CANCELLATION",
        `This student has paid ${rupees(received)}. The payments stay on record and nothing is refunded automatically. No more fees can be collected while the registration is cancelled.`,
      );
  }

  const cancelledAt = new Date();
  const updated = await tx.student.updateMany({
    where: {
      id: student.id,
      organizationId: actor.organizationId,
      cancelledAt: null,
    },
    data: {
      cancelledAt,
      cancelledById: actor.userId,
      cancelReason: reason.trim(),
    },
  });
  if (updated.count !== 1) throw new ApiError(409, "REGISTRATION_ALREADY_CANCELLED", "This student registration is already cancelled.");

  let accountDisabled = false;
  if (student.userId) {
    const disabled = await tx.user.updateMany({
      where: {
        id: student.userId,
        organizationId: actor.organizationId,
        role: "STUDENT",
        status: "ACTIVE",
      },
      data: { status: "DISABLED" },
    });
    accountDisabled = disabled.count === 1;
  }

  await tx.auditLog.create({
    data: {
      organizationId: actor.organizationId,
      actorUserId: actor.userId,
      action: "student.registration_cancelled",
      recordType: "Student",
      recordId: student.id,
      metadata: {
        reason: reason.trim(),
        cancelledAt: cancelledAt.toISOString(),
        accountDisabledByCancellation: accountDisabled,
        paid: received.toFixed(2),
        concession: fee.concession.toFixed(2),
        dues: fee.dues?.toFixed(2) ?? null,
      },
      createdAt: cancelledAt,
    },
  });

  return { studentId: student.id, status: "Cancelled", cancelledAt };
};

export const restoreStudentRegistrationInTransaction = async (
  tx: Prisma.TransactionClient,
  actor: StudentRegistrationActor,
  studentId: string,
) => {
  if (actor.role !== "CRM_ORGANIZATION_ADMIN") {
    throw new ApiError(403, "FORBIDDEN", "Only an organization administrator can restore a student registration.");
  }
  const student = await tx.student.findFirst({
    where: { id: studentId, organizationId: actor.organizationId },
    select: { id: true, userId: true, cancelledAt: true },
  });
  if (!student) throw new ApiError(404, "NOT_FOUND", "Student registration not found.");
  if (!student.cancelledAt) throw new ApiError(409, "REGISTRATION_NOT_CANCELLED", "This student registration is not cancelled.");

  const cancellationAudit = await tx.auditLog.findFirst({
    where: {
      organizationId: actor.organizationId,
      action: "student.registration_cancelled",
      recordType: "Student",
      recordId: student.id,
      metadata: { path: ["cancelledAt"], equals: student.cancelledAt.toISOString() },
    },
    select: { metadata: true },
  });
  const auditMetadata = cancellationAudit?.metadata as { accountDisabledByCancellation?: unknown } | null;
  let accountReenabled = false;
  if (student.userId && auditMetadata?.accountDisabledByCancellation === true) {
    const enabled = await tx.user.updateMany({
      where: {
        id: student.userId,
        organizationId: actor.organizationId,
        role: "STUDENT",
        status: "DISABLED",
      },
      data: { status: "ACTIVE" },
    });
    accountReenabled = enabled.count === 1;
  }

  const restored = await tx.student.updateMany({
    where: {
      id: student.id,
      organizationId: actor.organizationId,
      cancelledAt: student.cancelledAt,
    },
    data: { cancelledAt: null, cancelledById: null, cancelReason: null },
  });
  if (restored.count !== 1) throw new ApiError(409, "REGISTRATION_STATE_CHANGED", "The student registration changed. Refresh and try again.");

  await tx.auditLog.create({
    data: {
      organizationId: actor.organizationId,
      actorUserId: actor.userId,
      action: "student.registration_restored",
      recordType: "Student",
      recordId: student.id,
      metadata: { accountReenabled },
    },
  });
  return { studentId: student.id, status: "Active", accountReenabled };
};
