import { rejectedLevelOf, type DocumentVerification } from "@crm/shared";
import type { Prisma } from "../../generated/prisma/client.js";
import { ApiError } from "../../lib/errors.js";
import { notifyVerifiers } from "./notify.js";

type Tx = Prisma.TransactionClient;
type Kind = "UPLOAD" | "SCAN" | "TRANSLATION";
interface Place {
  organizationId: string;
  studentId: string;
  docTypeId: string | null;
  kind: Kind;
}

/** What the older screens show for each state. */
const STATUS_CODES: Record<DocumentVerification, string> = {
  PENDING_V1: "UPLOADED",
  PENDING_V2: "UNDER_REVIEW",
  REJECTED_V1: "REJECTED",
  REJECTED_V2: "REJECTED",
  VERIFIED: "VERIFIED",
};
/** The `statusId` for a state, or nothing when the workspace does not have that status. */
export const statusFor = async (tx: Tx, organizationId: string, verification: DocumentVerification) => {
  const status = await tx.lookupValue.findFirst({
    where: { organizationId, category: "student_document_status", code: STATUS_CODES[verification] },
    select: { id: true },
  });
  return status ? { statusId: status.id } : {};
};

export const documentLocked = () =>
  new ApiError(409, "DOCUMENT_LOCKED", "This document was already uploaded. You can upload it again only if it is rejected. Refresh the page to see its status.");

/** Only a missing or a rejected document can be uploaded. Call it before the file is stored, so that a refused file is never kept. */
export const findRejected = async (tx: Tx, { organizationId, studentId, docTypeId, kind }: Place) => {
  if (!docTypeId) return null;
  const current = await tx.studentDocument.findFirst({
    where: {
      organizationId, studentId, docTypeId, verification: { not: null }, replacedAt: null,
      kind: kind === "TRANSLATION" ? kind : { not: "TRANSLATION" },
    },
    select: { id: true, verification: true },
  });
  if (current && !rejectedLevelOf(current.verification)) throw documentLocked();
  return current;
};

/** Every new file starts at Verification 1. The rejected file stays in the history. Call it just before the document is created. */
export const startVerification = async (tx: Tx, place: Place) => {
  const { organizationId } = place;
  const rejected = await findRejected(tx, place);
  if (rejected) {
    const { count } = await tx.studentDocument.updateMany({
      where: { id: rejected.id, organizationId, replacedAt: null, verification: rejected.verification },
      data: { replacedAt: new Date() },
    });
    if (count !== 1) throw documentLocked();
  }
  return { verification: "PENDING_V1" as const, ...(await statusFor(tx, organizationId, "PENDING_V1")) };
};

export const recordUpload = async (
  tx: Tx,
  document: { organizationId: string; studentId: string; documentId: string; typeCode: string | null; actorId: string },
) => {
  const { organizationId, studentId, documentId, actorId } = document;
  await tx.studentDocumentEvent.create({ data: { organizationId, studentId, documentId, action: "UPLOADED", actorId } });
  await notifyVerifiers(tx, document, 1, actorId);
};

/** For the older review buttons of counsellors and Admission staff, which would skip the second verification. */
export const reviewMoved = () =>
  new ApiError(410, "DOCUMENT_REVIEW_MOVED", "Documents are now checked under Documents, in Verification 1 and Verification 2. Ask your Organization Admin if you do not see them.");

/** Two uploads of one document at the same moment: the database accepts only the first. */
export const isDoubleUpload = (error: unknown) =>
  typeof error === "object" && error !== null && "code" in error && error.code === "P2002";
