import { z } from "zod";
import { Prisma, type PrismaClient } from "../../generated/prisma/client.js";
import { ApiError } from "../../lib/errors.js";
import { tenantTransaction } from "../../lib/prisma.js";
import { removeStoredFile, storeStudentFile } from "../student/stored-file.js";
import { findInvitations, INVITATION_STATUSES, type InvitationStatus } from "./list.js";

type Tx = PrismaClient;
interface Actor { organizationId: string; userId: string }

const status = z.enum(INVITATION_STATUSES);
/** Both dates are needed as soon as an invitation is Received. */
export const datesSchema = z
  .object({ entryDate: z.string().date(), expiryDate: z.string().date() })
  .strict()
  .refine(({ entryDate, expiryDate }) => expiryDate > entryDate);
type Dates = z.infer<typeof datesSchema>;
export const statusSchema = z
  .object({
    applicationIds: z.array(z.string().trim().min(1).max(128)).min(1).max(100).transform((ids) => [...new Set(ids)]),
    /** The status on the screen, so that an old page cannot undo someone else's change. */
    from: status,
    to: status,
    dates: datesSchema.optional(),
  })
  .strict()
  .refine(({ from, to, dates }) => from !== to && (to === "RECEIVED") === Boolean(dates));

/** The codes of the application's own invitation status. */
const CODES: Record<InvitationStatus, string> = { PENDING: "PENDING", REQUESTED: "APPLIED", RECEIVED: "RECEIVED" };
const TEXT: Record<InvitationStatus, (college: string) => string> = {
  PENDING: (college) => `Your invitation request to ${college} is not sent yet.`,
  REQUESTED: (college) => `Your invitation letter was requested from ${college}.`,
  RECEIVED: (college) => `Your invitation letter from ${college} is received.`,
};

const changed = () => new ApiError(409, "INVITATION_CHANGED", "Some students have changed since the list was loaded. Refresh the list and try again.");
const notFound = () => new ApiError(404, "NOT_FOUND", "This student is not on the invitation list. The exam must be completed first.");

/** Two people working on the same student wait for each other here. */
const lock = (tx: Tx, organizationId: string, ids: string[]) => tx.$queryRaw`
  SELECT "id" FROM "CollegeApplication" WHERE "organizationId" = ${organizationId} AND "id" IN (${Prisma.join(ids)}) ORDER BY "id" FOR UPDATE`;

const dateData = (dates: Dates | null) => ({
  invitationEntryDate: dates && new Date(dates.entryDate), invitationExpiryDate: dates && new Date(dates.expiryDate),
});

const save = async (tx: Tx, actor: Actor, applicationIds: string[], to: InvitationStatus, { dates, ...data }: { invitationFileKey?: string | null; dates?: Dates | null }) => {
  const { organizationId, userId } = actor;
  const lookup = await tx.lookupValue.findFirst({
    where: { organizationId, category: "college_application.invitation_status", code: CODES[to] }, select: { id: true },
  });
  if (!lookup) throw new ApiError(400, "VALIDATION_ERROR", `The invitation status ${CODES[to]} is missing. Add it in Org Hub, Lookups.`);
  const applications = await tx.collegeApplication.findMany({
    where: { organizationId, id: { in: applicationIds } },
    select: { id: true, college: { select: { name: true } }, student: { select: { userId: true, lead: { select: { assignedToId: true } } } } },
  });
  await tx.collegeApplication.updateMany({ where: { organizationId, id: { in: applicationIds } }, data: { invitationStatusId: lookup.id, ...data, ...(dates === undefined ? {} : dateData(dates)) } });
  await tx.collegeApplicationHistory.createMany({
    data: applications.map(({ id, college }) => ({
      organizationId, applicationId: id, changedById: userId, eventType: "INVITATION_UPDATED", newValue: CODES[to], studentMessage: TEXT[to](college.name),
    })),
  });
  await tx.notification.createMany({
    data: applications.flatMap(({ id, college, student }) =>
      [...new Set([student.userId, student.lead?.assignedToId])].flatMap((recipient) => recipient
        ? [{ organizationId, userId: recipient, type: "admission.invitation_updated", payload: { applicationId: id, collegeName: college.name, message: TEXT[to](college.name) } }]
        : [])),
  });
  await tx.auditLog.createMany({
    data: applicationIds.map((recordId) => ({
      organizationId, actorUserId: userId, action: "invitation.status_changed", recordType: "CollegeApplication", recordId,
      metadata: { to, ...(dates ?? {}), ...(data.invitationFileKey === undefined ? {} : { file: data.invitationFileKey ? "uploaded" : "removed" }) },
    })),
  });
};

/** The record is already correct when this runs, so a storage problem must not fail the request. */
const discard = async (keys: Array<string | null>) => {
  const results = await Promise.allSettled(keys.flatMap((key) => (key ? [removeStoredFile(key)] : [])));
  if (results.some(({ status: outcome }) => outcome === "rejected")) console.error("INVITATION_FILE_CLEANUP_FAILED");
};

/** Either every selected student changes, or none. Leaving Received also removes the letter and its dates. */
export const setInvitationStatus = async (actor: Actor, { applicationIds, from, to, dates }: z.infer<typeof statusSchema>) => {
  const { organizationId } = actor;
  const removed = await tenantTransaction(organizationId, async (tx) => {
    await lock(tx, organizationId, applicationIds);
    const rows = await findInvitations(tx, organizationId, applicationIds);
    if (rows.length !== applicationIds.length || rows.some((row) => row.status !== from)) throw changed();
    const files = from === "RECEIVED"
      ? await tx.collegeApplication.findMany({ where: { organizationId, id: { in: applicationIds } }, select: { invitationFileKey: true } })
      : [];
    await save(tx, actor, applicationIds, to, from === "RECEIVED" ? { invitationFileKey: null, dates: null } : { dates });
    return files.map(({ invitationFileKey }) => invitationFileKey);
  });
  await discard(removed);
  return { count: applicationIds.length };
};

export const findInvitation = (organizationId: string, applicationId: string) =>
  tenantTransaction(organizationId, async (tx) => {
    const [row] = await findInvitations(tx, organizationId, [applicationId]);
    if (!row) throw notFound();
    return row;
  });

/** Saves the letter and marks the invitation Received. A new file replaces the earlier one. */
export const saveInvitationFile = async (actor: Actor, applicationId: string, file: Buffer, dates: Dates) => {
  const { organizationId } = actor;
  const { studentId } = await findInvitation(organizationId, applicationId);
  const { fileKey } = await storeStudentFile({ organizationId, studentId, file });
  let previous: string | null;
  try {
    previous = await tenantTransaction(organizationId, async (tx) => {
      await lock(tx, organizationId, [applicationId]);
      const [row] = await findInvitations(tx, organizationId, [applicationId]);
      if (!row) throw notFound();
      const before = await tx.collegeApplication.findFirst({ where: { id: applicationId, organizationId }, select: { invitationFileKey: true } });
      await save(tx, actor, [applicationId], "RECEIVED", { invitationFileKey: fileKey, dates });
      return before?.invitationFileKey ?? null;
    });
  } catch (error) {
    await discard([fileKey]);
    throw error;
  }
  await discard([previous]);
  return { applicationId };
};

/** Corrects the dates of an invitation that is already Received. */
export const setInvitationDates = (actor: Actor, applicationId: string, dates: Dates) =>
  tenantTransaction(actor.organizationId, async (tx) => {
    const { organizationId, userId } = actor;
    await lock(tx, organizationId, [applicationId]);
    const [row] = await findInvitations(tx, organizationId, [applicationId]);
    if (!row) throw notFound();
    if (row.status !== "RECEIVED") throw changed();
    await tx.collegeApplication.updateMany({ where: { id: applicationId, organizationId }, data: dateData(dates) });
    await tx.auditLog.create({
      data: { organizationId, actorUserId: userId, action: "invitation.dates_changed", recordType: "CollegeApplication", recordId: applicationId, metadata: dates },
    });
    return { applicationId, ...dates };
  });
