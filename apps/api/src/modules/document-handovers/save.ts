import { createHash, randomInt } from "node:crypto";
import { canHandOver, istDay } from "@crm/shared";
import type { Prisma } from "../../generated/prisma/client.js";
import { ApiError } from "../../lib/errors.js";
import { tenantTransaction } from "../../lib/prisma.js";
import type { HardCopyUser } from "../hard-copies/access.js";
import { HANDOVER_COMPLETE } from "../hard-copies/filters.js";
import { lockStudent, takeMarksAway } from "../hard-copies/receive.js";
import { findStudent } from "../hard-copies/student-detail.js";
import { removeStoredFile, storeStudentFile } from "../student/stored-file.js";
import { MAX_SIGNATURE_BYTES, type HandoverForm } from "./form.js";
import { readPapers } from "./student.js";

type Tx = Prisma.TransactionClient;

export const sha256 = (file: Buffer) => createHash("sha256").update(file).digest("hex");
/** Without letters and digits that look alike, because people read it out. */
const LETTERS = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ";
const newReceiptNo = () => `HND-${Array.from({ length: 8 }, () => LETTERS[randomInt(LETTERS.length)]).join("")}`;

const SAVED = { id: true, receiptNo: true, studentId: true, studentSignatureKey: true } as const;
const findSaved = (tx: Tx, organizationId: string, requestId: string) =>
  tx.documentHandover.findUnique({ where: { organizationId_requestId: { organizationId, requestId } }, select: SAVED });
const shown = ({ id, receiptNo, studentId }: { id: string; receiptNo: string; studentId: string }) => ({ handoverId: id, receiptNo, studentId });

/**
 * Gives the chosen papers of a student back: the handover, both signatures, the returned marks and the audit log, or none of them.
 * The signatures are uploaded before the transaction because that can be slow, and removed again when nothing was saved.
 */
export const handOver = async (user: HardCopyUser, studentId: string, form: HandoverForm) => {
  const { organizationId, userId } = user;
  /** Runs before the upload and again under the lock. */
  const check = async (tx: Tx) => {
    const student = await findStudent(tx, user, studentId);
    const saved = await findSaved(tx, organizationId, form.requestId);
    if (saved) {
      if (saved.studentId !== studentId) throw new ApiError(400, "VALIDATION_ERROR", "The form could not be read. Refresh the page and try again.");
      return { saved, student, papers: [], left: [] };
    }
    const papers = await readPapers(tx, organizationId, studentId);
    const [complete] = await tx.$queryRaw<unknown[]>`SELECT 1 FROM "Student" s WHERE s."id" = ${studentId} AND s."organizationId" = ${organizationId} AND ${HANDOVER_COMPLETE}`;
    if (complete) throw new ApiError(409, "ALREADY_HANDED_OVER", "The handover of this student is already complete. See the Handover History.");
    if (!papers.length)
      throw new ApiError(409, "ALREADY_HANDED_OVER", "No document of this student is with us any more. Somebody else may have handed them over. Check the Handover History.");
    // Both people signed for exactly these papers.
    const chosen = papers.filter(({ id }) => form.receiptIds.includes(id));
    if (chosen.length !== new Set(form.receiptIds).size)
      throw new ApiError(409, "DOCUMENTS_CHANGED", "The documents of this student have changed. Nothing was saved. Check the list and let both people sign again.");
    const documents = (items: typeof papers) => items.map(({ document }) => document);
    if (!canHandOver(documents(papers), documents(chosen)))
      throw new ApiError(409, "MANDATORY_NOT_CHOSEN", "The Passport and the 12th Marksheet that are with us must be given back. Nothing was saved. Tick them and let both people sign again.");
    return { saved: null, student, papers: chosen, left: documents(papers.filter((paper) => !chosen.includes(paper))) };
  };

  const earlier = await tenantTransaction(organizationId, check);
  if (earlier.saved) return shown(earlier.saved);

  const files = [form.studentSignature, form.parentSignature];
  const uploads = await Promise.allSettled(files.map((file) => storeStudentFile({ organizationId, studentId, file, maxBytes: MAX_SIGNATURE_BYTES })));
  const keys = uploads.flatMap((upload) => (upload.status === "fulfilled" ? [upload.value.fileKey] : []));
  const removeFiles = () => Promise.all(keys.map(removeStoredFile));
  const failed = uploads.find((upload) => upload.status === "rejected");
  if (failed) {
    await removeFiles();
    throw failed.reason;
  }
  const [studentSignatureKey, parentSignatureKey] = keys as [string, string];

  try {
    const { handover, isNew } = await tenantTransaction(organizationId, async (tx) => {
      // Two people cannot hand over at once: the second one waits here, and then finds no papers.
      await findStudent(tx, user, studentId);
      await lockStudent(tx, organizationId, studentId);
      const { saved, student, papers, left } = await check(tx);
      if (saved) return { handover: saved, isNew: false };
      const staff = await tx.user.findFirstOrThrow({ where: { id: userId, organizationId }, select: { name: true } });
      const receiptNo = newReceiptNo();
      const created = await tx.documentHandover.create({
        data: {
          organizationId,
          studentId,
          receiptNo,
          requestId: form.requestId,
          handedOverOn: new Date(`${istDay(new Date())}T00:00:00Z`),
          handedOverById: userId,
          studentName: student.fullName,
          staffName: staff.name,
          rackName: papers[0]!.rackCollege?.name ?? null,
          parentName: form.parentName,
          parentRelation: form.parentRelation,
          studentSignatureKey,
          studentSignatureHash: sha256(form.studentSignature),
          parentSignatureKey,
          parentSignatureHash: sha256(form.parentSignature),
        },
        select: SAVED,
      });
      const returned = await takeMarksAway(
        tx,
        user,
        { studentId, id: { in: papers.map(({ id }) => id) } },
        { removal: "RETURNED", removeReason: `Handed over with receipt ${receiptNo}`, handoverId: created.id },
      );
      if (returned !== papers.length) throw new ApiError(409, "DOCUMENTS_CHANGED", "The documents of this student have changed. Nothing was saved. Try again.");
      // Without the parent's name and the location of the signatures.
      await tx.auditLog.create({
        data: {
          organizationId,
          actorUserId: userId,
          action: "hard_copy.handed_over",
          recordType: "Student",
          recordId: studentId,
          metadata: { handoverId: created.id, receiptNo, documents: papers.map(({ document }) => document), ...(left.length ? { stillWithUs: left } : {}) },
        },
      });
      return { handover: created, isNew: true };
    });
    if (!isNew) await removeFiles();
    return shown(handover);
  } catch (error) {
    if (error instanceof ApiError) {
      await removeFiles();
      throw error;
    }
    // The connection may have failed after the database saved everything. When that cannot be found out either, the files
    // stay: an unused file does no harm, but a receipt without its signatures would.
    const saved = await tenantTransaction(organizationId, (tx) => findSaved(tx, organizationId, form.requestId));
    if (saved?.studentSignatureKey === studentSignatureKey) return shown(saved);
    await removeFiles();
    throw error;
  }
};
