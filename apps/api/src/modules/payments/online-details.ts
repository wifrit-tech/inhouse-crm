import { ApiError } from "../../lib/errors.js";
import { tenantPrisma } from "../../lib/prisma.js";
import { razorpayPayments } from "./razorpay-client.js";

const VIEWER_ROLES = ["ACCOUNTS", "CRM_ORGANIZATION_ADMIN"];

/** Payment permissions can be granted to other roles, but these details are only for Accounts and the admin. */
const requireViewer = async (organizationId: string, userId: string) => {
  const user = await tenantPrisma.user.findFirst({ where: { id: userId, organizationId, status: "ACTIVE" }, select: { role: true } });
  if (!user || !VIEWER_ROLES.includes(user.role))
    throw new ApiError(403, "FORBIDDEN", "Only Accounts and the organization administrator can view online payment details.");
};

export const getOnlinePaymentDetails = async (organizationId: string, userId: string, paymentId: string) => {
  await requireViewer(organizationId, userId);
  const link = await tenantPrisma.paymentLink.findFirst({
    where: { organizationId, paymentId },
    select: {
      razorpayLinkId: true,
      razorpayPaymentId: true,
      student: { select: { fullName: true, registrationId: true } },
      createdBy: { select: { name: true } },
      payment: { select: { amount: true, amountPaid: true, status: true, verifiedAt: true } },
    },
  });
  if (!link?.payment) throw new ApiError(404, "NOT_FOUND", "Online payment not found.");
  const { payment } = link;
  // The saved details are still useful when Razorpay does not answer.
  const live = link.razorpayPaymentId ? await razorpayPayments.fetch(link.razorpayPaymentId).catch(() => null) : null;
  const bank = live?.acquirer_data;
  return {
    studentName: link.student.fullName,
    registrationId: link.student.registrationId,
    amount: Number(payment.amountPaid ?? payment.amount),
    status: payment.status,
    paidAt: live?.created_at ? new Date(live.created_at * 1000) : payment.verifiedAt,
    method: live?.method ?? null,
    razorpayPaymentId: link.razorpayPaymentId,
    razorpayLinkId: link.razorpayLinkId,
    bankReference: bank?.rrn ?? bank?.bank_transaction_id ?? bank?.upi_transaction_id ?? null,
    createdBy: link.createdBy.name,
    razorpayReachable: Boolean(live),
  };
};
