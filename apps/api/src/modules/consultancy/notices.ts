import type { Prisma } from "../../generated/prisma/client.js";
import { notifyRole } from "../payments/service.js";

type NoticeType = "consultancy.payment_added" | "consultancy.cheque_received" | "consultancy.cheque_cleared" | "consultancy.cheque_bounced" | "consultancy.payment_reversed" | "refund.paid" | "refund.kept";

/** Tells the student, their counsellor and Accounts, in the transaction of the change itself. */
export const notifyPaymentChange = async (
  tx: Prisma.TransactionClient,
  organizationId: string,
  studentId: string,
  type: NoticeType,
  /** `forStudent` speaks to the student. Staff get `forStaff` after the student's name. */
  { forStudent, forStaff }: { forStudent: string; forStaff: string },
) => {
  const student = await tx.student.findFirst({
    where: { id: studentId, organizationId },
    select: { userId: true, fullName: true, lead: { select: { assignedToId: true } } },
  });
  if (!student) return;
  const staffMessage = `${student.fullName}: ${forStaff}`, counsellorId = student.lead?.assignedToId;
  const data = [
    ...(student.userId ? [{ userId: student.userId, link: "/student-portal", message: forStudent }] : []),
    ...(counsellorId ? [{ userId: counsellorId, link: `/dashboard/students/${encodeURIComponent(studentId)}`, message: staffMessage }] : []),
  ].map(({ userId, link, message }) => ({ organizationId, userId, type, payload: { studentId, link, message } }));
  if (data.length) await tx.notification.createMany({ data });
  await notifyRole(tx, organizationId, "ACCOUNTS", type, { studentId, link: `/consultancy/receivables/statement/${encodeURIComponent(studentId)}`, message: staffMessage });
};
