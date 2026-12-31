import { z } from "zod";
import {
  LEVEL_DOCUMENTS,
  levelStatusOf,
  REQUIRED_DOCUMENT_TYPES,
  RESTRICTED_DOCUMENT_TYPES,
  type DocumentVerification,
  type LevelStatus,
  type VerificationLevel,
} from "@crm/shared";
import { Prisma } from "../../generated/prisma/client.js";
import { ApiError } from "../../lib/errors.js";
import { tenantTransaction } from "../../lib/prisma.js";
import { STUDENT_FROM } from "../consultancy/student-list.js";
import { documentNotFound, exceptRestricted, reachableStudents, studentNotFound, type DocumentStaff } from "./access.js";
import { BATCH_NAME, COURSE, documentStudentWhere } from "./filters.js";
import { statusFor } from "./history.js";
import { inLevel, LEVEL_FROM, readLevelStudents } from "./level-students.js";
import { notifyCounsellorOfRejection, notifyStudentOfCompletion, notifyVerifiers } from "./notify.js";

export interface LevelRow {
  documentId: string;
  studentId: string;
  registrationId: string;
  fullName: string;
  branch: string;
  counsellor: string | null;
  course: string | null;
  batch: string | null;
  document: string;
  fileName: string;
  mimeType: string;
  version: number;
  uploadedAt: Date;
  verification: DocumentVerification;
  status: LevelStatus;
  /** The last decision of each level about this file. */
  firstBy: string | null;
  firstAt: Date | null;
  secondBy: string | null;
  secondAt: Date | null;
  reason: string | null;
}

const FROM = Prisma.sql`${STUDENT_FROM}
  JOIN (${LEVEL_FROM}) ON d."studentId" = s."id" AND d."organizationId" = s."organizationId"`;
const NAME = Prisma.sql`(coalesce(t."label", 'Document') || CASE WHEN d."kind" = 'TRANSLATION' THEN ' (Translation)' ELSE '' END)`;
const decision = (level: VerificationLevel) => Prisma.sql`LEFT JOIN LATERAL (
  SELECT u."name", e."createdAt" FROM "StudentDocumentEvent" e
  LEFT JOIN "User" u ON u."id" = e."actorId" AND u."organizationId" = e."organizationId"
  WHERE e."organizationId" = d."organizationId" AND e."documentId" = d."id" AND e."level" = ${level}::int
  ORDER BY e."createdAt" DESC, e."id" DESC LIMIT 1) ${level === 1 ? Prisma.sql`e1` : Prisma.sql`e2`} ON true`;

/**
 * The page of one student in a level: where they stand, and one row for each current document. Level 2 has no row for a
 * document that is pending or rejected at level 1.
 */
export const getLevelStudent = (user: DocumentStaff, level: VerificationLevel, studentId: string) =>
  tenantTransaction(user.organizationId, async (tx) => {
    const { organizationId } = user;
    const student = await tx.student.findFirst({
      where: { ...reachableStudents(user), id: studentId },
      select: { id: true, fullName: true, registrationId: true },
    });
    if (!student) throw studentNotFound();
    const { rows: [summary] } = await readLevelStudents(tx, user, level, { order: "asc" }, { limit: 1, offset: 0 }, studentId);
    const documents = await tx.$queryRaw<Array<Omit<LevelRow, "status">>>`
      SELECT d."id" AS "documentId", s."id" AS "studentId", s."registrationId", s."fullName", br."branchName" AS "branch", co."name" AS "counsellor",
        ${COURSE} AS "course", ${BATCH_NAME} AS "batch", ${NAME} AS "document", d."fileName", d."mimeType", d."version", d."createdAt" AS "uploadedAt",
        d."verification", d."rejectReason" AS "reason", e1."name" AS "firstBy", e1."createdAt" AS "firstAt", e2."name" AS "secondBy", e2."createdAt" AS "secondAt"
      ${FROM} ${decision(1)} ${decision(2)}
      ${documentStudentWhere(user, {}, [Prisma.sql`s."id" = ${studentId}`, Prisma.sql`d."organizationId" = ${organizationId}`, inLevel(user, level)])}
      ORDER BY d."createdAt", d."id"`;
    return {
      student: { studentId: student.id, fullName: student.fullName, registrationId: student.registrationId },
      /** Null when no document of the student is in this level now. */
      summary: summary ?? null,
      documents: documents.map((row): LevelRow => ({ ...row, status: levelStatusOf(level, row.verification)! })),
    };
  });

export const decisionSchema = z
  .object({ decision: z.enum(["APPROVED", "REJECTED"]), remarks: z.string().trim().max(1000).optional() })
  .strict()
  .refine(({ decision: made, remarks }) => made === "APPROVED" || Boolean(remarks));
export type Decision = z.infer<typeof decisionSchema>;

const NEXT: Record<VerificationLevel, Record<Decision["decision"], DocumentVerification>> = {
  1: { APPROVED: "PENDING_V2", REJECTED: "REJECTED_V1" },
  2: { APPROVED: "VERIFIED", REJECTED: "REJECTED_V2" },
};

/**
 * Approves or rejects the current file of a document. A level decides only what is waiting for it at this moment, so a
 * document can never skip Verification 1, and two people cannot decide the same file.
 */
export const decideDocument = (user: DocumentStaff, level: VerificationLevel, documentId: string, { decision: made, remarks }: Decision) =>
  tenantTransaction(user.organizationId, async (tx) => {
    const { organizationId, userId } = user;
    const document = await tx.studentDocument.findFirst({
      where: { id: documentId, organizationId, verification: { not: null }, student: reachableStudents(user), ...exceptRestricted(user.canViewHiv) },
      select: { studentId: true, verification: true, replacedAt: true, docType: { select: { code: true, label: true } } },
    });
    if (!document) throw documentNotFound();
    const { studentId } = document, from = document.verification!, waiting = LEVEL_DOCUMENTS[level].PENDING[0]!;
    if (document.replacedAt)
      throw new ApiError(409, "DOCUMENT_REPLACED", "A newer file was uploaded for this document. Refresh the page and check the new file.");
    if (level === 2 && levelStatusOf(2, from) === null)
      throw new ApiError(409, "FIRST_VERIFICATION_NEEDED", "This document must be approved in Verification 1 first.");
    const decided = () => new ApiError(409, "ALREADY_DECIDED", "This document was already decided. Refresh the page to see its status.");
    if (from !== waiting) throw decided();
    // One decision at a time for a student, so the last approval always sees all the others.
    await tx.$queryRaw`SELECT "id" FROM "Student" WHERE "id" = ${studentId} AND "organizationId" = ${organizationId} FOR NO KEY UPDATE`;
    const to = NEXT[level][made], note = remarks || null, now = new Date();
    const { count } = await tx.studentDocument.updateMany({
      where: { id: documentId, organizationId, verification: waiting, replacedAt: null },
      data: {
        verification: to,
        ...(await statusFor(tx, organizationId, to)),
        reviewedById: userId,
        reviewedAt: now,
        remarks: note,
        rejectReason: made === "REJECTED" ? note : null,
      },
    });
    if (count !== 1) throw decided();
    await tx.studentDocumentEvent.create({ data: { organizationId, studentId, documentId, action: made, level, remarks: note, actorId: userId, createdAt: now } });
    const typeCode = document.docType?.code ?? null, isPrivate = typeCode !== null && RESTRICTED_DOCUMENT_TYPES.includes(typeCode);
    await tx.auditLog.create({
      data: {
        organizationId,
        actorUserId: userId,
        action: made === "APPROVED" ? "document.approved" : "document.rejected",
        recordType: "StudentDocument",
        recordId: documentId,
        // More people read the audit log than may see an HIV Report, so its remarks stay in the history only.
        metadata: { studentId, level, from, to, ...(isPrivate ? {} : { remarks: note }) },
      },
    });
    const about = { organizationId, studentId, typeCode };
    if (made === "REJECTED")
      await notifyCounsellorOfRejection(tx, { ...about, documentId, name: document.docType?.label ?? "A document", level, reason: note! }, userId);
    else if (level === 1) await notifyVerifiers(tx, about, 2, userId);
    else if (typeCode && REQUIRED_DOCUMENT_TYPES.includes(typeCode) && (await isComplete(tx, organizationId, studentId)))
      await notifyStudentOfCompletion(tx, organizationId, studentId);
    return { id: documentId, verification: to, reviewedAt: now };
  });

const isComplete = async (tx: Prisma.TransactionClient, organizationId: string, studentId: string) => {
  const type = { organizationId, category: "student_document_type", isActive: true, code: { in: [...REQUIRED_DOCUMENT_TYPES] } };
  const [required, verified] = [
    await tx.lookupValue.count({ where: type }),
    await tx.studentDocument.count({ where: { organizationId, studentId, verification: "VERIFIED", replacedAt: null, kind: { not: "TRANSLATION" }, docType: type } }),
  ];
  return verified >= required;
};
