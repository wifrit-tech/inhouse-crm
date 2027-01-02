import { ApiError } from "../../lib/errors.js";
import { tenantPrisma, tenantTransaction } from "../../lib/prisma.js";
import { requirePayingStudent, type StudentActor } from "./attempt-service.js";
import { razorpayPayments } from "./razorpay-client.js";

const VIEWER_ROLES = ["ACCOUNTS", "CRM_ORGANIZATION_ADMIN"];
/** The longest a student waits for Razorpay after opening the details, for all requests together. */
export const STUDENT_WAIT_MS = 5_000;

/** Payment permissions can be granted to other roles, but these details are only for Accounts and the admin. */
const requireViewer = async (organizationId: string, userId: string) => {
  const user = await tenantPrisma.user.findFirst({ where: { id: userId, organizationId, status: "ACTIVE" }, select: { role: true } });
  if (!user || !VIEWER_ROLES.includes(user.role))
    throw new ApiError(403, "FORBIDDEN", "Only Accounts and the organization administrator can view online payment details.");
};

const findOnlinePayment = async (where: { organizationId: string; paymentId: string; studentId?: string }) => {
  const link = await tenantPrisma.paymentLink.findFirst({
    where,
    select: {
      razorpayLinkId: true,
      razorpayPaymentId: true,
      student: { select: { fullName: true, registrationId: true } },
      createdBy: { select: { name: true } },
      payment: { select: { amount: true, amountPaid: true, status: true, verifiedAt: true } },
    },
  });
  const attempt = link ? null : await tenantPrisma.paymentAttempt.findFirst({
    where: { ...where, razorpayOrderId: { not: null } },
    select: {
      razorpayOrderId: true,
      razorpayPaymentId: true,
      student: { select: { fullName: true, registrationId: true } },
      payment: { select: { amount: true, amountPaid: true, status: true, verifiedAt: true } },
    },
  });
  const online = link ?? attempt;
  if (!online?.payment) throw new ApiError(404, "NOT_FOUND", "Online payment not found.");
  return { link, attempt, online, payment: online.payment };
};

/** Everything that is asked from Razorpay for these details. The saved details are still useful when it does not answer. */
const readLive = async (razorpayPaymentId: string | null, verifiedAt: Date | null) => {
  const live = razorpayPaymentId ? await razorpayPayments.fetch(razorpayPaymentId).catch(() => null) : null;
  const bank = live?.acquirer_data;
  return {
    paidAt: live?.created_at ? new Date(live.created_at * 1000) : verifiedAt,
    method: live?.method ?? null,
    bankReference: bank?.rrn ?? bank?.bank_transaction_id ?? bank?.upi_transaction_id ?? null,
    razorpayReachable: Boolean(live),
  };
};

/** One limit for the whole work, however many requests it makes. Gives null when the time is over. */
export const withinTime = async <T>(ms: number, work: Promise<T>): Promise<T | null> => {
  let timer: NodeJS.Timeout | undefined;
  const timeout = new Promise<null>((resolve) => { timer = setTimeout(() => resolve(null), ms); });
  try {
    return await Promise.race([work, timeout]);
  } finally {
    clearTimeout(timer);
  }
};

export const getOnlinePaymentDetails = async (organizationId: string, userId: string, paymentId: string) => {
  await requireViewer(organizationId, userId);
  const { link, attempt, online, payment } = await findOnlinePayment({ organizationId, paymentId });
  const live = await readLive(online.razorpayPaymentId, payment.verifiedAt);
  return {
    studentName: online.student.fullName,
    registrationId: online.student.registrationId,
    amount: Number(payment.amountPaid ?? payment.amount),
    status: payment.status,
    paidAt: live.paidAt,
    method: live.method,
    razorpayPaymentId: online.razorpayPaymentId,
    razorpayLinkId: link?.razorpayLinkId ?? null,
    razorpayOrderId: attempt?.razorpayOrderId ?? null,
    bankReference: live.bankReference,
    /** Who made the old payment link. Students start payments themselves now. */
    createdBy: link?.createdBy.name ?? null,
    razorpayReachable: live.razorpayReachable,
  };
};

/**
 * For the student who paid. Another student's payment is reported as missing before Razorpay is asked. Only these five
 * fields are returned: never staff names, and nothing else from Razorpay's reply.
 */
export const getOwnOnlineDetails = async (actor: StudentActor, paymentId: string) => {
  const { organizationId } = actor;
  const { id: studentId } = await tenantTransaction(organizationId, (tx) => requirePayingStudent(tx, actor));
  const { online, payment } = await findOnlinePayment({ organizationId, paymentId, studentId });
  const live = await withinTime(STUDENT_WAIT_MS, readLive(online.razorpayPaymentId, payment.verifiedAt));
  return {
    paidAt: live?.paidAt ?? payment.verifiedAt,
    method: live?.method ?? null,
    bankReference: live?.bankReference ?? null,
    razorpayPaymentId: online.razorpayPaymentId,
    razorpayReachable: live?.razorpayReachable ?? false,
  };
};
