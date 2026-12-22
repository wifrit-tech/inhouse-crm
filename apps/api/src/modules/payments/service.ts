import { tenantPrisma, tenantTransaction } from "../../lib/prisma.js";
import { ApiError } from "../../lib/errors.js";

type Decision = "VERIFIED" | "REJECTED";

export const listAccountPayments = (organizationId: string, status?: string) =>
  tenantPrisma.payment.findMany({
    where: { organizationId, stage: "REGISTRATION", ...(status ? { status: status as never } : {}) },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: { id: true, studentId: true, stage: true, amount: true, paidOn: true, utr: true, proofFileKey: true, attemptNo: true, status: true, remarks: true, rejectionReason: true, createdAt: true, student: { select: { fullName: true, registrationId: true, phone: true } } },
  });

export const accountPaymentCounts = async (organizationId: string) => {
  const rows = await tenantPrisma.payment.groupBy({ by: ["status"], where: { organizationId, stage: "REGISTRATION" }, _count: { _all: true } });
  return rows.reduce<Record<string, number>>((out, row) => ({ ...out, [row.status]: row._count._all }), {});
};

export const verifyPayment = (input: { organizationId: string; actorUserId: string; paymentId: string; decision: Decision; utr?: string; reason?: string }) =>
  tenantTransaction(input.organizationId, async (tx) => {
    const payment = await tx.payment.findFirst({ where: { id: input.paymentId, organizationId: input.organizationId, stage: "REGISTRATION", status: "PENDING" }, select: { id: true, studentId: true, proofFileKey: true, student: { select: { fullName: true, registrationId: true, userId: true, lead: { select: { assignedToId: true } } } } } });
    if (!payment) throw new ApiError(409, "PAYMENT_ALREADY_REVIEWED", "This registration payment has already been reviewed.");
    if (input.decision === "REJECTED" && !input.reason?.trim()) throw new ApiError(400, "VALIDATION_ERROR", "Enter a reason for rejection.");
    const updated = await tx.payment.updateMany({ where: { id: payment.id, organizationId: input.organizationId, status: "PENDING" }, data: { status: input.decision, utr: input.utr?.trim() || undefined, rejectionReason: input.decision === "REJECTED" ? input.reason?.trim() : null, remarks: input.reason?.trim() || null, verifiedById: input.actorUserId, verifiedAt: new Date() } });
    if (updated.count !== 1) throw new ApiError(409, "PAYMENT_ALREADY_REVIEWED", "This registration payment has already been reviewed.");
    await tx.auditLog.create({ data: { organizationId: input.organizationId, actorUserId: input.actorUserId, action: `accounts.registration_payment_${input.decision.toLowerCase()}`, recordType: "Payment", recordId: payment.id, metadata: { studentId: payment.studentId } } });
    const recipients = [payment.student.userId, payment.student.lead?.assignedToId].filter((id): id is string => Boolean(id));
    if (recipients.length) await tx.notification.createMany({ data: [...new Set(recipients)].map((userId) => ({ organizationId: input.organizationId, userId, type: `payment.registration_${input.decision.toLowerCase()}`, payload: { paymentId: payment.id, message: input.decision === "REJECTED" ? `Registration payment rejected: ${input.reason!.trim()}` : "Registration confirmed." } })) });
    return { id: payment.id, status: input.decision, registrationConfirmed: input.decision === "VERIFIED" };
  });
