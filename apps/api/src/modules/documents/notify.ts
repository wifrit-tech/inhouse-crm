import { RESTRICTED_DOCUMENT_TYPES, type VerificationLevel } from "@crm/shared";
import type { Prisma } from "../../generated/prisma/client.js";
import { findPermissionHolders } from "../../lib/access/effective-permissions.js";
import { HIV_VIEW, VERIFY } from "./access.js";

type Tx = Prisma.TransactionClient;

export interface NotifiedDocument {
  organizationId: string;
  studentId: string;
  /** Null for a file without a type. */
  typeCode: string | null;
}
const isRestricted = ({ typeCode }: NotifiedDocument) => typeCode !== null && RESTRICTED_DOCUMENT_TYPES.includes(typeCode);

/** Leaves out people who may not know about this document. */
export const mayKnow = async (tx: Tx, document: NotifiedDocument, userIds: string[]) => {
  if (!isRestricted(document) || !userIds.length) return userIds;
  const holders = await findPermissionHolders(tx, document.organizationId, { id: { in: userIds } }, [HIV_VIEW]);
  return userIds.filter((id) => holders.some((holder) => holder.id === id));
};

/**
 * Tells everybody who can decide a document that it entered their list. They are the reverse of `documentStaff`: the
 * Admin, the assigned person, and others with the permission in the student's branch. While somebody has an unread
 * alert about the same student and level, no second one is added. The alert never names the document.
 */
export const notifyVerifiers = async (tx: Tx, document: NotifiedDocument, level: VerificationLevel, actorUserId: string) => {
  const { organizationId, studentId } = document;
  const student = await tx.student.findFirst({
    where: { id: studentId, organizationId, cancelledAt: null },
    select: { fullName: true, branchId: true, lead: { select: { assignedToId: true } } },
  });
  if (!student) return;
  const { branchId } = student, assignedToId = student.lead?.assignedToId ?? null;
  const inBranch: Prisma.UserWhereInput = { OR: [{ managedBranches: { some: { id: branchId } } }, { branchLinks: { some: { branchId } } }] };
  const permissions = [VERIFY[level], ...(isRestricted(document) ? [HIV_VIEW] : [])];
  const mine = { OR: [{ role: "CRM_ORGANIZATION_ADMIN" as const }, ...(assignedToId ? [{ id: assignedToId }] : []), inBranch] };
  const holders = await findPermissionHolders(tx, organizationId, mine, permissions);
  const branchStaff = new Set(
    (await tx.user.findMany({ where: { AND: [{ organizationId, id: { in: holders.map(({ id }) => id) } }, inBranch] }, select: { id: true } })).map(({ id }) => id),
  );
  const recipients = holders
    .filter(({ id, role, ownOnly }) =>
      role === "CRM_ORGANIZATION_ADMIN" || (role === "COUNSELLOR" || ownOnly ? id === assignedToId : branchStaff.has(id)))
    .map(({ id }) => id)
    .filter((id) => id !== actorUserId);
  if (!recipients.length) return;
  const type = `documents.waiting_${level}`;
  const unread = await tx.notification.findMany({
    where: { organizationId, userId: { in: recipients }, type, readAt: null, payload: { path: ["studentId"], equals: studentId } },
    select: { userId: true },
  });
  const told = new Set(unread.map(({ userId }) => userId));
  await tx.notification.createMany({
    data: recipients.filter((id) => !told.has(id)).map((userId) => ({
      organizationId,
      userId,
      type,
      payload: { studentId, message: `Documents of ${student.fullName} are waiting in Document Verification ${level}.` },
    })),
  });
};

/** The student reads rejections under Updates. Their counsellor gets one here, to help with the new file. */
export const notifyCounsellorOfRejection = async (
  tx: Tx,
  document: NotifiedDocument & { documentId: string; name: string; level: VerificationLevel; reason: string },
  actorUserId: string,
) => {
  const { organizationId, studentId, documentId, name, level, reason } = document;
  const student = await tx.student.findFirst({
    where: { id: studentId, organizationId },
    select: { fullName: true, lead: { select: { assignedToId: true } } },
  });
  const assignedToId = student?.lead?.assignedToId;
  if (!student || !assignedToId || assignedToId === actorUserId) return;
  const recipients = await mayKnow(tx, document, [assignedToId]);
  await tx.notification.createMany({
    data: recipients.map((userId) => ({
      organizationId,
      userId,
      type: "documents.rejected",
      payload: { studentId, documentId, message: `${name} of ${student.fullName} was rejected in Document Verification ${level}. Reason: ${reason}` },
    })),
  });
};

/** Appears under Updates, together with the uploads and decisions that are read from the history. */
export const notifyStudentOfCompletion = async (tx: Tx, organizationId: string, studentId: string) => {
  const student = await tx.student.findFirst({ where: { id: studentId, organizationId }, select: { userId: true } });
  if (!student?.userId) return;
  await tx.notification.create({
    data: {
      organizationId,
      userId: student.userId,
      type: "documents.verification_done",
      payload: { studentId, status: "VERIFIED", message: "All your required documents passed both verifications." },
    },
  });
};
