import { overallStatusOf, rejectedLevelOf } from "@crm/shared";
import type { Prisma } from "../../generated/prisma/client.js";
import { tenantTransaction } from "../../lib/prisma.js";
import { readStudentDetails } from "../consultancy/student-list.js";
import { documentNotFound, reachableStudents, studentNotFound, visibleDocuments, type DocumentStaff } from "./access.js";
import { readTypes } from "./progress.js";

type Tx = Prisma.TransactionClient;
const PREVIEWABLE = /^(application\/pdf|image\/(jpeg|jpg|png))$/i;
export const canPreview = (mimeType: string) => PREVIEWABLE.test(mimeType);

const readDocuments = (tx: Tx, user: DocumentStaff, studentId: string) =>
  tx.studentDocument.findMany({
    where: { organizationId: user.organizationId, studentId, ...visibleDocuments(user) },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: {
      id: true, docTypeId: true, kind: true, fileName: true, mimeType: true, version: true, createdAt: true,
      verification: true, replacedAt: true, rejectReason: true,
      docType: { select: { code: true, label: true } },
      events: {
        orderBy: [{ createdAt: "asc" }, { id: "asc" }],
        select: { id: true, action: true, level: true, remarks: true, createdAt: true, actor: { select: { name: true } } },
      },
    },
  });
type DocumentRow = Awaited<ReturnType<typeof readDocuments>>[number];
const isTranslation = ({ kind }: DocumentRow) => kind === "TRANSLATION";
const toFile = ({ id, docType, kind, fileName, mimeType, version, createdAt, verification, rejectReason, events }: DocumentRow) => ({
  id,
  name: `${docType?.label ?? "Document"}${kind === "TRANSLATION" ? " (Translation)" : ""}`,
  isPhoto: docType?.code === "PASSPORT_SIZE_PHOTO",
  fileName,
  version,
  uploadedAt: createdAt,
  verification: verification!,
  rejectedLevel: rejectedLevelOf(verification),
  rejectReason,
  canPreview: canPreview(mimeType),
  events: events.map(({ actor, createdAt: at, ...event }) => ({ ...event, at, by: actor?.name ?? null })),
});
/** The current file, with the files it replaced. */
const withHistory = (document: DocumentRow, all: readonly DocumentRow[]) => ({
  ...toFile(document),
  older: document.docTypeId
    ? all.filter((item) => item.replacedAt && item.docTypeId === document.docTypeId && isTranslation(item) === isTranslation(document)).map(toFile)
    : [],
});

/** The student page: details, each document with its history, and those still missing. Files are not read here. */
export const getDocumentStudent = (user: DocumentStaff, studentId: string) =>
  tenantTransaction(user.organizationId, async (tx) => {
    const { organizationId } = user;
    const student = await tx.student.findFirst({
      where: { ...reachableStudents(user), id: studentId },
      select: {
        phone: true,
        createdAt: true,
        branch: { select: { branchName: true } },
        lead: { select: { course: true, assignedTo: { select: { name: true } } } },
      },
    });
    if (!student) throw studentNotFound();
    const types = await readTypes(tx, organizationId, user.canViewHiv);
    const details = await readStudentDetails(tx, organizationId, studentId);
    const all = await readDocuments(tx, user, studentId);
    const current = all.filter(({ replacedAt }) => !replacedAt);
    const originals = new Map(current.filter((item) => item.docTypeId && !isTranslation(item)).map((item) => [item.docTypeId!, item]));
    const required = types.filter((type) => type.required), listed = new Set(required.map(({ id }) => id));
    return {
      student: {
        ...details,
        phone: student.phone,
        registeredAt: student.createdAt,
        branch: student.branch.branchName,
        counsellor: student.lead?.assignedTo?.name ?? null,
        course: student.lead?.course?.trim() || null,
      },
      // A verifier of level 2 does not see what is still at level 1, so they get no overall status either.
      overall: user.secondOnly ? null : overallStatusOf(required.map(({ id }) => originals.get(id)?.verification ?? "NOT_UPLOADED")),
      levels: user.levels,
      required: required
        .map(({ id, label }) => {
          const document = originals.get(id);
          return { typeId: id, name: label, document: document ? withHistory(document, all) : null };
        })
        .filter(({ document }) => document || !user.secondOnly),
      others: current.filter((item) => isTranslation(item) || !item.docTypeId || !listed.has(item.docTypeId)).map((item) => withHistory(item, all)),
    };
  });

/** Where the file is stored. Send it with `sendStudentDocumentPreview` and never return it to the browser. */
export const findDocumentFile = (user: DocumentStaff, studentId: string, documentId: string) =>
  tenantTransaction(user.organizationId, async (tx) => {
    const file = await tx.studentDocument.findFirst({
      where: { id: documentId, organizationId: user.organizationId, studentId, student: reachableStudents(user), ...visibleDocuments(user) },
      select: { storageProvider: true, fileKey: true, cloudinaryPublicId: true, cloudinaryResourceType: true, cloudinaryFormat: true, fileName: true },
    });
    if (!file) throw documentNotFound();
    // A header can hold only plain characters. The web app saves the file under its real name.
    return { ...file, fileName: file.fileName.replace(/[^\x20-\x7e]/g, "_") };
  });
