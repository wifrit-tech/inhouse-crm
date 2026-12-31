import { z } from "zod";
import type { Prisma } from "../../generated/prisma/client.js";
import { ApiError } from "../../lib/errors.js";
import { tenantTransaction } from "../../lib/prisma.js";
import { readStudentDetails } from "../consultancy/student-list.js";
import {
  reachableStudents,
  studentNotFound,
  VISIBLE_DOCUMENTS,
  type DocumentUser,
} from "./access.js";
import { readCatalog } from "./progress.js";

type Tx = Prisma.TransactionClient;
const PREVIEWABLE = /^(application\/pdf|image\/(jpeg|jpg|png))$/i;

/** Files of one type that replace each other. A translation has its own versions, and a file without a type replaces nothing. */
const replacementKey = ({
  id,
  docTypeId,
  kind,
}: {
  id: string;
  docTypeId: string | null;
  kind: string;
}) => (docTypeId ? `${docTypeId}:${kind === "TRANSLATION" ? kind : ""}` : id);

/** The newest file of each type. The documents must be sorted with the newest first. `newestDocuments` in progress.ts is the same rule in SQL. */
export const currentDocuments = <
  T extends { id: string; docTypeId: string | null; kind: string },
>(
  newestFirst: readonly T[],
) => {
  const seen = new Set<string>();
  return newestFirst.filter((document) => {
    const key = replacementKey(document);
    return !seen.has(key) && Boolean(seen.add(key));
  });
};

const readDocuments = (tx: Tx, organizationId: string, studentId: string) =>
  tx.studentDocument.findMany({
    where: { organizationId, studentId, ...VISIBLE_DOCUMENTS },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    select: {
      id: true,
      docTypeId: true,
      kind: true,
      fileName: true,
      mimeType: true,
      createdAt: true,
      remarks: true,
      rejectReason: true,
      reviewedAt: true,
      docType: { select: { code: true, label: true } },
      status: { select: { code: true, label: true } },
      reviewedBy: { select: { name: true } },
    },
  });
type DocumentRow = Awaited<ReturnType<typeof readDocuments>>[number];
const toDocument = ({
  id,
  docType,
  kind,
  fileName,
  mimeType,
  createdAt,
  remarks,
  rejectReason,
  reviewedAt,
  status,
  reviewedBy,
}: DocumentRow) => ({
  id,
  name: `${docType?.label ?? "Document"}${kind === "TRANSLATION" ? " (Translation)" : ""}`,
  isPhoto: docType?.code === "PASSPORT_SIZE_PHOTO",
  fileName,
  uploadedAt: createdAt,
  remarks: rejectReason ?? remarks,
  status,
  reviewedAt,
  reviewedBy: reviewedBy?.name ?? null,
  canPreview: PREVIEWABLE.test(mimeType),
});

/** The student page: the student's details, and the documents of each step with those still missing. Files are not read here. */
export const getDocumentStudent = (user: DocumentUser, studentId: string) =>
  tenantTransaction(user.organizationId, async (tx) => {
    const { organizationId } = user;
    const student = await tx.student.findFirst({
      where: { ...reachableStudents(user), id: studentId },
      select: {
        phone: true,
        createdAt: true,
        branch: { select: { branchName: true } },
        lead: { select: { assignedTo: { select: { name: true } } } },
      },
    });
    if (!student) throw studentNotFound();
    const catalog = await readCatalog(tx, organizationId);
    const details = await readStudentDetails(tx, organizationId, studentId);
    const documents = currentDocuments(
      await readDocuments(tx, organizationId, studentId),
    );
    const isOriginal = ({ kind }: DocumentRow) => kind !== "TRANSLATION";
    const inSteps = new Set(
      catalog.steps.flatMap(({ types }) => types.map(({ id }) => id)),
    );
    return {
      student: {
        ...details,
        phone: student.phone,
        registeredAt: student.createdAt,
        branch: student.branch.branchName,
        counsellor: student.lead?.assignedTo?.name ?? null,
      },
      steps: catalog.steps.map(({ id, label, types }) => ({
        id,
        label,
        documents: types.map((type) => {
          const document = documents.find(
            (item) => item.docTypeId === type.id && isOriginal(item),
          );
          return {
            typeId: type.id,
            name: type.label,
            document: document ? toDocument(document) : null,
          };
        }),
      })),
      others: documents
        .filter(
          (item) =>
            !(
              item.docTypeId &&
              inSteps.has(item.docTypeId) &&
              isOriginal(item)
            ),
        )
        .map(toDocument),
    };
  });

const documentNotFound = () =>
  new ApiError(
    404,
    "NOT_FOUND",
    "This document was not found. Refresh the page and try again.",
  );

/** Where the file is stored. Send it with `sendStudentDocumentPreview` and never return it to the browser. */
export const findDocumentFile = (
  user: DocumentUser,
  studentId: string,
  documentId: string,
) =>
  tenantTransaction(user.organizationId, async (tx) => {
    const file = await tx.studentDocument.findFirst({
      where: {
        id: documentId,
        organizationId: user.organizationId,
        studentId,
        student: reachableStudents(user),
        ...VISIBLE_DOCUMENTS,
      },
      select: {
        storageProvider: true,
        fileKey: true,
        cloudinaryPublicId: true,
        cloudinaryResourceType: true,
        cloudinaryFormat: true,
        fileName: true,
      },
    });
    if (!file) throw documentNotFound();
    // A header can hold only plain characters. The web app saves the file under its real name.
    return { ...file, fileName: file.fileName.replace(/[^\x20-\x7e]/g, "_") };
  });

export const documentReviewSchema = z
  .object({
    decision: z.enum(["VERIFIED", "REJECTED"]),
    remarks: z.string().trim().max(1000).optional(),
  })
  .strict()
  .refine(
    ({ decision, remarks }) => decision === "VERIFIED" || Boolean(remarks),
  );
export type DocumentReview = z.infer<typeof documentReviewSchema>;

/**
 * Verifies or rejects the newest file of a type. The counsellor's and the Admission review on their own screens save the same
 * status, so the last decision counts. The student sees it, and the reason of a rejection, under Updates.
 */
export const reviewDocument = (
  user: DocumentUser,
  studentId: string,
  documentId: string,
  { decision, remarks }: DocumentReview,
) =>
  tenantTransaction(user.organizationId, async (tx) => {
    const { organizationId } = user;
    if (
      !(await tx.student.findFirst({
        where: { ...reachableStudents(user), id: studentId },
        select: { id: true },
      }))
    )
      throw studentNotFound();
    const documents = await readDocuments(tx, organizationId, studentId);
    const document = documents.find(({ id }) => id === documentId);
    if (!document) throw documentNotFound();
    if (!currentDocuments(documents).includes(document))
      throw new ApiError(
        409,
        "DOCUMENT_REPLACED",
        "A newer file was uploaded for this document. Refresh the page and check the new file.",
      );
    const status = await tx.lookupValue.findFirst({
      where: {
        organizationId,
        category: "student_document_status",
        code: decision,
        isActive: true,
      },
      select: { id: true, code: true, label: true },
    });
    if (!status)
      throw new ApiError(
        409,
        "CONFIGURATION_ERROR",
        "Document statuses are not set up for this organization. Ask your Organization Admin.",
      );
    const saved = await tx.studentDocument.update({
      where: { id: documentId, organizationId },
      data: {
        statusId: status.id,
        reviewedById: user.userId,
        reviewedAt: new Date(),
        remarks: remarks || null,
        rejectReason: decision === "REJECTED" ? remarks! : null,
      },
      select: { id: true, reviewedAt: true },
    });
    await tx.auditLog.create({
      data: {
        organizationId,
        actorUserId: user.userId,
        action: "document.reviewed",
        recordType: "StudentDocument",
        recordId: documentId,
        metadata: {
          studentId,
          from: document.status?.code ?? null,
          to: status.code,
          remarks: remarks || null,
        },
      },
    });
    return { ...saved, status: { code: status.code, label: status.label } };
  });
