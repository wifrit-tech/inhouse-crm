import { z } from "zod";
import {
  HARD_COPY_DOCUMENTS,
  HARD_COPY_LABELS,
  hardCopyProgress,
  istDay,
  type HardCopyDocument,
  type HardCopyRemoval,
} from "@crm/shared";
import type { Prisma } from "../../generated/prisma/client.js";
import { ApiError } from "../../lib/errors.js";
import { tenantTransaction } from "../../lib/prisma.js";
import { studentNotFound, type HardCopyUser } from "./access.js";
import {
  blockedReason,
  findStudent,
  readRacks,
  readSoftCopies,
} from "./student-detail.js";

type Tx = Prisma.TransactionClient;

export const receiveSchema = z
  .object({
    /** The day in India. Needed when a document is received. */
    receivedOn: z.string().date().optional(),
    rackCollegeId: z.string().trim().min(1).max(128).nullable(),
    /** Empty to move the papers to another rack only. */
    documents: z
      .array(z.enum(HARD_COPY_DOCUMENTS))
      .max(HARD_COPY_DOCUMENTS.length)
      .transform((items) => [...new Set(items)]),
  })
  .strict();
export type Receive = z.infer<typeof receiveSchema>;
/** Only for a mark that was made by mistake. Papers go back to the student in Document Handover, against signatures. */
export const removeSchema = z
  .object({
    document: z.enum(HARD_COPY_DOCUMENTS),
    reason: z.string().trim().min(1).max(500),
  })
  .strict();
export type Remove = z.infer<typeof removeSchema>;

const invalid = (message: string) =>
  new ApiError(400, "VALIDATION_ERROR", message);
const names = (documents: readonly HardCopyDocument[]) =>
  documents.map((document) => HARD_COPY_LABELS[document]).join(", ");

/** One save at a time for a student. Cancelling a registration waits for it too, so the state below is the one of now. */
export const lockStudent = async (
  tx: Tx,
  organizationId: string,
  studentId: string,
) => {
  const [row] = await tx.$queryRaw<
    Array<{ cancelledAt: Date | null; registrationCompletedAt: Date | null }>
  >`
    SELECT "cancelledAt", "registrationCompletedAt" FROM "Student"
    WHERE "id" = ${studentId} AND "organizationId" = ${organizationId} FOR NO KEY UPDATE`;
  if (!row) throw studentNotFound();
  return row;
};
const readWithUs = (tx: Tx, organizationId: string, studentId: string) =>
  tx.hardCopyReceipt.findMany({
    where: { organizationId, studentId, removedAt: null },
    select: { document: true, rackCollegeId: true },
  });
const audit = (
  tx: Tx,
  { organizationId, userId }: HardCopyUser,
  action: string,
  studentId: string,
  metadata: Prisma.InputJsonObject,
) =>
  tx.auditLog.create({
    data: {
      organizationId,
      actorUserId: userId,
      action,
      recordType: "Student",
      recordId: studentId,
      metadata,
    },
  });

/** Marks papers as received, all or none of them, and puts every paper of the student in the chosen rack. */
export const receiveHardCopies = (
  user: HardCopyUser,
  studentId: string,
  { receivedOn, rackCollegeId, documents }: Receive,
) =>
  tenantTransaction(user.organizationId, async (tx) => {
    const { organizationId, userId } = user;
    await findStudent(tx, user, studentId);
    const student = await lockStudent(tx, organizationId, studentId);
    if (student.cancelledAt)
      throw new ApiError(
        409,
        "REGISTRATION_CANCELLED",
        "This registration is cancelled, so no more documents can be received. Use Document Handover to give back the ones you have.",
      );
    if (!student.registrationCompletedAt)
      throw new ApiError(
        409,
        "REGISTRATION_NOT_DONE",
        "The registration is not complete yet. Documents can be received after the registration fee is fully paid.",
      );

    const racks = await readRacks(tx, organizationId, studentId);
    if (!rackCollegeId && racks.length) throw invalid("Choose a rack.");
    if (rackCollegeId && !racks.some(({ id }) => id === rackCollegeId))
      throw new ApiError(
        400,
        "RACK_NOT_ALLOWED",
        "Choose the rack of a college this student has selected. Refresh the page if the college was changed.",
      );

    const withUs = await readWithUs(tx, organizationId, studentId);
    const otherRack = withUs.filter(
      (row) => row.rackCollegeId !== rackCollegeId,
    );
    if (!documents.length && !otherRack.length)
      throw invalid("Choose at least one document.");
    if (documents.length) {
      if (!receivedOn)
        throw invalid("Choose the date the documents were received.");
      if (receivedOn > istDay(new Date()))
        throw invalid("The date cannot be in the future.");
      const already = documents.filter((document) =>
        withUs.some((row) => row.document === document),
      );
      if (already.length)
        throw new ApiError(
          409,
          "ALREADY_RECEIVED",
          `Already marked as received: ${names(already)}. Nothing was saved. Check the list and try again.`,
        );
      const softCopies = await readSoftCopies(tx, organizationId, studentId);
      const blocked = documents.flatMap(
        (document) => blockedReason(softCopies[document]) ?? [],
      );
      if (blocked.length)
        throw new ApiError(
          409,
          "SOFT_COPY_NOT_VERIFIED",
          `These soft copies must be uploaded and verified first: ${blocked.join(", ")}. Nothing was saved.`,
        );
      await tx.hardCopyReceipt.createMany({
        data: documents.map((document) => ({
          organizationId,
          studentId,
          document,
          receivedOn: new Date(`${receivedOn}T00:00:00Z`),
          rackCollegeId,
          receivedById: userId,
        })),
      });
      await audit(tx, user, "hard_copy.received", studentId, {
        documents,
        receivedOn,
        rackCollegeId,
      });
    }
    if (otherRack.length) {
      await tx.hardCopyReceipt.updateMany({
        where: { organizationId, studentId, removedAt: null },
        data: { rackCollegeId },
      });
      await audit(tx, user, "hard_copy.rack_changed", studentId, {
        from: otherRack[0]!.rackCollegeId,
        to: rackCollegeId,
      });
    }
    const received = [...withUs.map(({ document }) => document), ...documents];
    return {
      studentId,
      received: received.length,
      complete: hardCopyProgress(received).complete,
    };
  });

/** The only code that takes marks away. The rows stay as history. Call it after `lockStudent`. Returns how many were still active. */
export const takeMarksAway = async (
  tx: Tx,
  { organizationId, userId }: HardCopyUser,
  papers: Prisma.HardCopyReceiptWhereInput & { studentId: string },
  why: { removal: HardCopyRemoval; removeReason: string; handoverId?: string },
) =>
  (
    await tx.hardCopyReceipt.updateMany({
      where: { ...papers, organizationId, removedAt: null },
      data: { removedAt: new Date(), removedById: userId, ...why },
    })
  ).count;

/** Takes away one mark that was made by mistake. */
export const removeHardCopy = (
  user: HardCopyUser,
  studentId: string,
  { document, reason }: Remove,
) =>
  tenantTransaction(user.organizationId, async (tx) => {
    const { organizationId } = user;
    await findStudent(tx, user, studentId);
    await lockStudent(tx, organizationId, studentId);
    const count = await takeMarksAway(
      tx,
      user,
      { studentId, document },
      { removal: "MISTAKE", removeReason: reason },
    );
    if (count !== 1)
      throw new ApiError(
        409,
        "NOT_RECEIVED",
        `${HARD_COPY_LABELS[document]} is not marked as received any more. Refresh the page to see its status.`,
      );
    // The reason stays in the history only, because staff can write anything there.
    await audit(tx, user, "hard_copy.removed", studentId, {
      document,
      removal: "MISTAKE",
    });
    return {
      studentId,
      received: (await readWithUs(tx, organizationId, studentId)).length,
    };
  });
