import {
  DOCUMENT_STATUS_LABELS,
  HARD_COPY_DOCUMENTS,
  HARD_COPY_LABELS,
  HARD_COPY_SOFT_COPIES,
  type DocumentStatus,
  type HardCopyDocument,
} from "@crm/shared";
import { Prisma } from "../../generated/prisma/client.js";
import { tenantTransaction } from "../../lib/prisma.js";
import { COLLEGE, STUDENT_FROM } from "../consultancy/student-list.js";
import { studentWhere } from "../consultancy/filters.js";
import { studentNotFound, withinReach, type HardCopyUser } from "./access.js";
import { RACK_COLLEGES } from "./student-list.js";

type Tx = Prisma.TransactionClient;
const DOCUMENT_TYPE = "student_document_type";

/** A student this person reaches, or a 404. Everything about one student starts here. */
export const findStudent = async (tx: Tx, user: HardCopyUser, studentId: string) => {
  const [student] = await tx.$queryRaw<
    Array<{ studentId: string; registrationId: string; fullName: string; fatherName: string | null; college: string | null; cancelled: boolean; registered: boolean }>
  >`
    SELECT s."id" AS "studentId", s."registrationId", s."fullName", s."fatherName", ${COLLEGE} AS "college",
      s."cancelledAt" IS NOT NULL AS "cancelled", s."registrationCompletedAt" IS NOT NULL AS "registered"
    ${STUDENT_FROM}
    LEFT JOIN LATERAL (SELECT string_agg(c."name", ', ' ORDER BY a."preference") AS "names" FROM "CollegeApplication" a
      JOIN "College" c ON c."id" = a."collegeId" AND c."organizationId" = a."organizationId"
      WHERE a."studentId" = s."id" AND a."organizationId" = s."organizationId" AND a."withdrawnAt" IS NULL) apps ON true
    ${studentWhere(user, { order: "asc" }, undefined, [Prisma.sql`s."id" = ${studentId}`, ...withinReach(user)])}`;
  if (!student) throw studentNotFound();
  return student;
};

export const readRacks = (tx: Tx, organizationId: string, studentId: string) =>
  tx.$queryRaw<Array<{ id: string; name: string }>>`
    SELECT racks."id", racks."name" ${STUDENT_FROM} CROSS JOIN LATERAL (${RACK_COLLEGES}) racks
    WHERE s."organizationId" = ${organizationId} AND s."id" = ${studentId} ORDER BY racks."preference", racks."name"`;

export interface SoftCopy {
  name: string;
  status: DocumentStatus;
}
/** The soft copies each paper needs, with their state in the Documents module. A translation is not the document itself. */
export const readSoftCopies = async (tx: Tx, organizationId: string, studentId: string) => {
  const type = { organizationId, category: DOCUMENT_TYPE, code: { in: Object.values(HARD_COPY_SOFT_COPIES).flat() } };
  const types = await tx.lookupValue.findMany({ where: type, select: { code: true, label: true } });
  const files = await tx.studentDocument.findMany({
    where: { organizationId, studentId, verification: { not: null }, replacedAt: null, kind: { not: "TRANSLATION" }, docType: type },
    select: { verification: true, docType: { select: { code: true } } },
  });
  const labels = new Map(types.map(({ code, label }) => [code, label]));
  const states = new Map(files.map(({ verification, docType }) => [docType!.code, verification!]));
  return Object.fromEntries(
    HARD_COPY_DOCUMENTS.map((document) => [
      document,
      HARD_COPY_SOFT_COPIES[document].map((code): SoftCopy => ({ name: labels.get(code) ?? HARD_COPY_LABELS[document], status: states.get(code) ?? "NOT_UPLOADED" })),
    ]),
  ) as Record<HardCopyDocument, SoftCopy[]>;
};

/** Why a paper cannot be received yet, or null. The only form of the verification rule; the popup shows its answer. */
export const blockedReason = (softCopies: readonly SoftCopy[]) =>
  softCopies
    .filter(({ status }) => status !== "VERIFIED")
    .map(({ name, status }) => `${name}: ${DOCUMENT_STATUS_LABELS[status]}`)
    .join(", ") || null;

const isoDay = (date: Date) => date.toISOString().slice(0, 10);

/** The popup: the student, the racks to choose from, each paper, and everything that happened before. */
export const getHardCopyStudent = (user: HardCopyUser, studentId: string) =>
  tenantTransaction(user.organizationId, async (tx) => {
    const { organizationId } = user;
    const { registered, ...student } = await findStudent(tx, user, studentId);
    const racks = await readRacks(tx, organizationId, studentId);
    const softCopies = await readSoftCopies(tx, organizationId, studentId);
    const rows = await tx.hardCopyReceipt.findMany({
      where: { organizationId, studentId },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      select: {
        id: true, document: true, receivedOn: true, createdAt: true, removedAt: true, removal: true, removeReason: true, rackCollegeId: true,
        rackCollege: { select: { name: true } },
        receivedBy: { select: { name: true } },
        removedBy: { select: { name: true } },
      },
    });
    const withUs = rows.filter(({ removedAt }) => !removedAt), rackId = withUs[0]?.rackCollegeId ?? null;
    return {
      student,
      /** Papers can be received only now. A mark can also be taken away after the registration was cancelled. */
      canReceive: registered && !student.cancelled,
      racks,
      rack: rackId ? { id: rackId, name: withUs[0]!.rackCollege!.name, matches: racks.some(({ id }) => id === rackId) } : null,
      documents: HARD_COPY_DOCUMENTS.map((document) => {
        const receipt = withUs.find((row) => row.document === document);
        return {
          document,
          blocked: blockedReason(softCopies[document]),
          received: receipt ? { receivedOn: isoDay(receipt.receivedOn), by: receipt.receivedBy.name, at: receipt.createdAt } : null,
        };
      }),
      history: rows
        .filter(({ removedAt }) => removedAt)
        .map((row) => ({
          id: row.id, document: row.document, receivedOn: isoDay(row.receivedOn), receivedBy: row.receivedBy.name,
          removedAt: row.removedAt, removedBy: row.removedBy?.name ?? null, removal: row.removal, reason: row.removeReason,
        })),
    };
  });
