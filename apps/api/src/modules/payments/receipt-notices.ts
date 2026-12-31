import type { Prisma } from "../../generated/prisma/client.js";
import { findPermissionHolders } from "../../lib/access/effective-permissions.js";
import { inRupees } from "./registration-fee.js";
import { notifyRole } from "./service.js";

const TYPE = "payment.registration_proof_uploaded";

/**
 * Tells the staff who can check a receipt that a student sent one: Accounts, and everybody with Verify Student Receipts
 * who may see this student. The Organization Admin hears of it only when nobody has that permission, to give it out.
 */
export const notifyReceiptSent = async (
  tx: Prisma.TransactionClient,
  { organizationId, studentId, paymentId, amount, paidTo }: { organizationId: string; studentId: string; paymentId: string; amount: Prisma.Decimal; /** The receiving account, when the student was given one. */ paidTo?: string },
) => {
  const student = await tx.student.findFirst({ where: { id: studentId, organizationId }, select: { fullName: true, lead: { select: { assignedToId: true } } } });
  const sent = `${student?.fullName ?? "A student"} sent a receipt for ${inRupees(amount)}${paidTo ? ` paid to ${paidTo}` : ""}.`;
  await notifyRole(tx, organizationId, "ACCOUNTS", TYPE, { paymentId, studentId, message: `${sent} Open Payments to review it.` });

  const holders = await findPermissionHolders(tx, organizationId, {}, ["consultancy:verify-receipts"]);
  const admins = holders.filter(({ role }) => role === "CRM_ORGANIZATION_ADMIN");
  // The same people as in consultancyUser: Admission staff never, counsellors for their own students.
  const checkers = holders.filter(({ id, role, ownOnly }) =>
    role !== "CRM_ORGANIZATION_ADMIN" && role !== "ADMISSION" && (!(role === "COUNSELLOR" || ownOnly) || id === student?.lead?.assignedToId));
  const recipients = checkers.length ? checkers.filter(({ role }) => role !== "ACCOUNTS") : admins;
  if (!recipients.length) return;
  const task = checkers.length ? "Open Student Receipts to check it." : "Nobody has the Verify Student Receipts permission for this student except Accounts.";
  await tx.notification.createMany({
    data: recipients.map(({ id }) => ({ organizationId, userId: id, type: TYPE, payload: { paymentId, studentId, link: "/consultancy/receipts", message: `${sent} ${task}` } })),
  });
};
