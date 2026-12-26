import { tenantPrisma, tenantTransaction } from "../../lib/prisma.js";
import { ApiError } from "../../lib/errors.js";
import { handoffVerifiedStudent } from "../admissions/payment-handoff.js";

type Decision = "VERIFIED" | "REJECTED";
export const canUserDecidePayment = (role: string | undefined, scope: string) =>
  role !== undefined && role !== "CRM_ORGANIZATION_ADMIN" && scope !== "NONE";

/** Amounts are stored with two decimals, so anything smaller would be saved as zero. */
export const MIN_PAYMENT_AMOUNT = 0.01;

export const hasSubmittedPaymentProof = (payment: { amount: number | { toString(): string }; proofFileKey: string }) =>
  Number(payment.amount) > 0 && Boolean(payment.proofFileKey.trim());

/** Older registrations left empty pending rows. They are not payments and are never listed. */
export const isListedPayment = (payment: { status: string; amount: number | { toString(): string }; proofFileKey: string }) =>
  payment.status !== "PENDING" || hasSubmittedPaymentProof(payment);

export const paymentDecisionNotifications = (input: {
  organizationId: string;
  paymentId: string;
  studentId: string;
  decision: Decision;
  reason?: string;
  studentUserId: string | null;
  counsellorUserId: string | null;
  decidedAt?: Date;
}) => [...new Set([input.studentUserId, input.counsellorUserId].filter((id): id is string => Boolean(id)))].map((userId) => ({
  organizationId: input.organizationId,
  userId,
  type: `payment.registration_${input.decision.toLowerCase()}`,
    payload: {
    paymentId: input.paymentId,
    studentId: input.studentId,
    link: userId === input.studentUserId
      ? "/student/portal#payment-proof"
      : `/dashboard/students/${encodeURIComponent(input.studentId)}`,
    message: input.decision === "REJECTED"
      ? `Registration payment rejected: ${input.reason!.trim()}`
      : `Registration done · ${new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" }).format(input.decidedAt ?? new Date())}`,
  },
}));

export const listAccountPayments = async (organizationId: string, status?: string) => {
  if (status && !["PENDING", "VERIFIED", "REJECTED"].includes(status))
    throw new ApiError(400, "VALIDATION_ERROR", "Choose Pending, Verified or Rejected.");
  const rows = await tenantPrisma.payment.findMany({
    where: {
      organizationId,
      stage: "REGISTRATION",
      ...(status ? { status: status as never } : {}),
    },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: {
      id: true,
      studentId: true,
      stage: true,
      amount: true,
      amountPaid: true,
      paidOn: true,
      utr: true,
      proofFileKey: true,
      attemptNo: true,
      status: true,
      remarks: true,
      rejectionReason: true,
      createdAt: true,
      student: {
        select: { fullName: true, registrationId: true, phone: true },
      },
      proofs: { orderBy: { uploadedAt: "desc" }, take: 1, select: { uploadedAt: true } },
    },
  });
  return rows.filter(isListedPayment).map(({ proofs, ...payment }) => ({
    ...payment,
    submittedAt: proofs[0]?.uploadedAt ?? payment.paidOn ?? payment.createdAt,
  }));
};

export const accountPaymentCounts = async (organizationId: string) => {
  const rows = await tenantPrisma.payment.groupBy({
    by: ["status"],
    where: { organizationId, stage: "REGISTRATION" },
    _count: { _all: true },
  });
  const counts = rows.reduce<Record<string, number>>(
    (out, row) => ({ ...out, [row.status]: row._count._all }),
    {},
  );
  counts.PENDING = (await listAccountPayments(organizationId, "PENDING")).length;
  return counts;
};

export const verifyPayment = (input: {
  organizationId: string;
  actorUserId: string;
  paymentId: string;
  decision: Decision;
  utr?: string;
  amountPaid?: number;
  reason?: string;
}) => {
  if (input.decision === "REJECTED" && !input.reason?.trim()) throw new ApiError(400, "VALIDATION_ERROR", "Enter a reason for rejection.");
  if (input.decision === "VERIFIED" && (!input.utr?.trim() || !Number.isFinite(input.amountPaid) || input.amountPaid! < MIN_PAYMENT_AMOUNT)) throw new ApiError(400, "VALIDATION_ERROR", "Enter a real UTR and an amount of at least ₹0.01.");
  return tenantTransaction(input.organizationId, async (tx) => {
    const actor = await tx.user.findFirst({
      where: { id: input.actorUserId, organizationId: input.organizationId, status: "ACTIVE" },
      select: { role: true },
    });
    if (!actor)
      throw new ApiError(403, "FORBIDDEN", "This user cannot decide payment reviews.");
    const { getUserEffectivePermissionScope } = await import("../../lib/access/effective-permissions.js");
    if (!canUserDecidePayment(actor.role, await getUserEffectivePermissionScope(tx as unknown as import("../../generated/prisma/client.js").PrismaClient, input.organizationId, input.actorUserId, "payments:verify")))
      throw new ApiError(403, "FORBIDDEN", "You need the payments:verify permission to approve or reject payments.");
    const payment = await tx.payment.findFirst({
      where: {
        id: input.paymentId,
        organizationId: input.organizationId,
        stage: "REGISTRATION",
        status: "PENDING",
      },
      select: {
        id: true,
        studentId: true,
        amount: true,
        proofFileKey: true,
        student: {
          select: {
            fullName: true,
            registrationId: true,
            userId: true,
            lead: { select: { assignedToId: true } },
          },
        },
      },
    });
    if (payment && !hasSubmittedPaymentProof(payment))
      throw new ApiError(409, "PAYMENT_PROOF_REQUIRED", "This payment has no submitted proof to review.");
    if (!payment)
      throw new ApiError(
        409,
        "PAYMENT_ALREADY_REVIEWED",
        "This registration payment has already been reviewed.",
      );
    const amountDiffers = input.decision === "VERIFIED" && Number(payment.amount) !== input.amountPaid;
    if (amountDiffers && !input.reason?.trim())
      throw new ApiError(400, "VALIDATION_ERROR", "Explain why the received amount differs from the submitted amount.");
    const normalizedUtr = input.utr?.trim();
    if (input.decision === "VERIFIED" && normalizedUtr) {
      const duplicate = await tx.payment.findFirst({ where: { organizationId: input.organizationId, stage: "REGISTRATION", status: "VERIFIED", utr: { equals: normalizedUtr, mode: "insensitive" } }, select: { id: true } });
      if (duplicate && duplicate.id !== payment.id) throw new ApiError(409, "UTR_ALREADY_USED", "This UTR has already been used for a verified registration payment.");
    }
    const lookup = await tx.lookupValue.findFirst({ where: { organizationId: input.organizationId, category: "payment.verification_decision", code: input.decision, isActive: true }, select: { id: true } });
    if (!lookup) throw new ApiError(500, "PAYMENT_DECISION_LOOKUP_MISSING", "Payment decision lookup is missing. Run the organization lookup seed.");
    const updated = await tx.payment.updateMany({
      where: {
        id: payment.id,
        organizationId: input.organizationId,
        status: "PENDING",
      },
      data: {
        status: input.decision,
        utr: normalizedUtr || undefined,
        amountPaid: input.decision === "VERIFIED" ? input.amountPaid : null,
        rejectionReason:
          input.decision === "REJECTED" ? input.reason?.trim() : null,
        remarks: input.reason?.trim() || null,
        verifiedById: input.actorUserId,
        verifiedAt: new Date(),
      },
    });
    if (updated.count !== 1)
      throw new ApiError(
        409,
        "PAYMENT_ALREADY_REVIEWED",
        "This registration payment has already been reviewed.",
      );
    await tx.paymentVerification.create({ data: { organizationId: input.organizationId, paymentId: payment.id, decisionId: lookup.id, utr: normalizedUtr || null, remarks: input.reason?.trim() || null, decidedById: input.actorUserId } });
    await tx.auditLog.create({
      data: {
        organizationId: input.organizationId,
        actorUserId: input.actorUserId,
        action: `accounts.registration_payment_${input.decision.toLowerCase()}`,
        recordType: "Payment",
        recordId: payment.id,
        metadata: { studentId: payment.studentId },
      },
    });
    const notifications = paymentDecisionNotifications({
      organizationId: input.organizationId,
      paymentId: payment.id,
      studentId: payment.studentId,
      decision: input.decision,
      reason: input.reason,
      studentUserId: payment.student.userId,
      counsellorUserId: payment.student.lead?.assignedToId ?? null,
      decidedAt: new Date(),
    });
    if (notifications.length) await tx.notification.createMany({ data: notifications });
    if (input.decision === "VERIFIED") {
      await tx.studentUpdate.create({ data: { organizationId: input.organizationId, studentId: payment.studentId, typeId: lookup.id, title: "Registration done", message: `Your registration payment was verified on ${new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" }).format(new Date())}.`, createdById: input.actorUserId } });
      await handoffVerifiedStudent(tx, {
        organizationId: input.organizationId,
        studentId: payment.studentId,
        actorUserId: input.actorUserId,
      });
    }
    return {
      id: payment.id,
      status: input.decision,
      amount: Number(payment.amount),
      amountPaid: input.decision === "VERIFIED" ? input.amountPaid : null,
      amountDiffers,
      registrationConfirmed: input.decision === "VERIFIED",
    };
  }).catch((error: unknown) => {
    const dbError = error as { code?: string; constraint?: string; meta?: { target?: string[]; constraint?: string } };
    if ((dbError.code === "23505" || dbError.code === "P2002") && (dbError.constraint === "Payment_verified_registration_utr_unique" || dbError.meta?.constraint === "Payment_verified_registration_utr_unique" || dbError.meta?.target?.includes("Payment_verified_registration_utr_unique")))
      throw new ApiError(409, "UTR_ALREADY_USED", "This UTR has already been used for a verified registration payment.");
    throw error;
  });
};
