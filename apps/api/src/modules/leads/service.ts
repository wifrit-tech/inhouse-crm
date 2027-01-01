import { randomUUID } from "node:crypto";
import type { z } from "zod";
import {
  assignLeadSchema,
  bulkAssignLeadsSchema,
  bulkUpdateLeadStatusSchema,
  cancelLeadFollowUpSchema,
  completeLeadFollowUpSchema,
  createCrmLeadSchema,
  createLeadFollowUpSchema,
  createLeadNoteSchema,
  listLeadActivitiesQuerySchema,
  listLeadFollowUpsQuerySchema,
  listLeadNotesQuerySchema,
  listLeadsQuerySchema,
  leadStatsQuerySchema,
  leadFollowUpActionSchema,
  LEAD_STATUS_VALUES,
  LEAD_VIEW_VALUES,
  type LeadView,
  markLeadLostSchema,
  normalizeLeadEmail,
  normalizeLeadPhone,
  rescheduleLeadFollowUpSchema,
  updateLeadSchema,
  type CustomFieldAnswers,
} from "@crm/shared";
import {
  Prisma,
  type Prisma as PrismaTypes,
} from "../../generated/prisma/client.js";
import { tenantTransaction } from "../../lib/prisma.js";
import { LeadApiError } from "./http.js";
import { isPermissionEnabledForWorkspace } from "../../lib/access/permission-modules.js";
import { getUserEffectivePermissionScope } from "../../lib/access/effective-permissions.js";
import { canViewClashes, CLASH_MESSAGE, isClashWorkspace, logClashFailure, recordLeadClash } from "./clash-service.js";
import { listLeadReminders } from "./reminder-service.js";
import { addedSourceId, chooseLeadOption, leadOptionInclude, viewLeadOptions } from "./lead-options.js";
import { readAnswers, saveAnswers } from "../custom-fields/values.js";

export type RequestActor = {
  organizationId: string;
  userId: string;
  workspaceType: string | null;
  scope: "ALL" | "TEAM" | "SELF" | "NONE";
  ipAddress?: string;
  userAgent?: string;
};
type CreateInput = z.infer<typeof createCrmLeadSchema>;
type UpdateInput = z.infer<typeof updateLeadSchema>;
type AssignInput = z.infer<typeof assignLeadSchema>;
type BulkAssignInput = z.infer<typeof bulkAssignLeadsSchema>;
type BulkStatusInput = z.infer<typeof bulkUpdateLeadStatusSchema>;
type LostInput = z.infer<typeof markLeadLostSchema>;
type ListInput = z.infer<typeof listLeadsQuerySchema>;
type LeadStatsInput = z.infer<typeof leadStatsQuerySchema>;
type CreateNoteInput = z.infer<typeof createLeadNoteSchema>;
type CreateFollowUpInput = z.infer<typeof createLeadFollowUpSchema>;
type CompleteFollowUpInput = z.infer<typeof completeLeadFollowUpSchema> & {
  nextScheduledAt?: Date;
  leadResponse?: Extract<FollowUpActionInput, { action: "COMPLETE" }>["leadResponse"];
  lostReason?: string;
};
type CancelFollowUpInput = z.infer<typeof cancelLeadFollowUpSchema>;
type RescheduleFollowUpInput = z.infer<typeof rescheduleLeadFollowUpSchema> & {
  notes?: string | null;
};
type FollowUpActionInput = z.infer<typeof leadFollowUpActionSchema>;
type ListNotesInput = z.infer<typeof listLeadNotesQuerySchema>;
type ListActivitiesInput = z.infer<typeof listLeadActivitiesQuerySchema>;
type ListFollowUpsInput = z.infer<typeof listLeadFollowUpsQuerySchema>;
const INTERNAL_INTEGRATION_INGESTION = Symbol("internal-integration-ingestion");
type CreateLeadTransactionOptions = {
  importJobId?: string;
  nextFollowUpAt?: Date | null;
  integrationIngestion?: typeof INTERNAL_INTEGRATION_INGESTION;
  /** Keeps an area that matches no branch area. Only for leads added by hand. */
  keepUnmatchedArea?: boolean;
  /** Options the workspace added, already checked. */
  purposeOptionId?: string | null;
  addedSourceId?: string | null;
};
type ActivityKind =
  | "CREATED"
  | "UPDATED"
  | "STATUS_CHANGED"
  | "ASSIGNED"
  | "REASSIGNED"
  | "NOTE_ADDED"
  | "FOLLOW_UP_SET"
  | "MARKED_LOST";

export const outcomeRules = {
  CALL_PICKUP: "FOLLOW_UP",
  SWITCH_OFF: "FOLLOW_UP",
  NOT_REACHABLE: "FOLLOW_UP",
  NOT_ANSWERING: "FOLLOW_UP",
  INCOMING_NOT_AVAILABLE: "FOLLOW_UP",
  OTHER: "FOLLOW_UP",
  NUMBER_DOES_NOT_EXIST: "INVALID",
  LEAD_DECLINE: "LOST",
} as const;

const responseRules = {
  INTERESTED: "QUALIFIED",
  NOT_SURE: "NOT_SURE",
  NOT_INTERESTED: "LOST",
  CALL_LATER: "FOLLOW_UP",
} as const;

const NOT_PICKED_OUTCOMES = [
  "SWITCH_OFF",
  "NOT_REACHABLE",
  "NOT_ANSWERING",
  "INCOMING_NOT_AVAILABLE",
] as const;

/** An unanswered call says nothing new, so an interested or undecided lead keeps that status. */
const statusAfterCall = (
  current: string,
  outcome: keyof typeof outcomeRules,
  response?: keyof typeof responseRules,
) => {
  if (response) return responseRules[response];
  const notPicked = (NOT_PICKED_OUTCOMES as readonly string[]).includes(outcome);
  if (notPicked && (current === "QUALIFIED" || current === "NOT_SURE"))
    return current;
  return outcomeRules[outcome];
};

/** An added status goes away when a call changes the built-in status it belongs to. */
const clearedOption = (before: string, after: string) => (before === after ? {} : { statusOptionId: null });

/** The names of added statuses are kept as text, because an option may be renamed later. */
const statusChange = (
  before: { lifecycleStatus: string; statusOption?: { label: string } | null },
  after: { lifecycleStatus: string; statusOption?: { label: string } | null },
) => ({
  before: before.lifecycleStatus,
  after: after.lifecycleStatus,
  ...(before.statusOption ? { beforeOption: before.statusOption.label } : {}),
  ...(after.statusOption ? { afterOption: after.statusOption.label } : {}),
});

const forbidden = () =>
  new LeadApiError(
    403,
    "FORBIDDEN",
    "You do not have permission to perform this action",
  );

const reporteeIds = async (
  tx: Prisma.TransactionClient,
  actor: RequestActor,
) => {
  const teams = await tx.teamMember.findMany({
    where: { organizationId: actor.organizationId, userId: actor.userId },
    select: { teamId: true },
  });
  const members = await tx.teamMember.findMany({
    where: {
      organizationId: actor.organizationId,
      teamId: { in: teams.map(({ teamId }) => teamId) },
    },
    select: { userId: true },
  });
  return [...new Set([actor.userId, ...members.map(({ userId }) => userId)])];
};

export const leadScopeWhere = async (
  tx: Prisma.TransactionClient,
  actor: RequestActor,
): Promise<Prisma.LeadWhereInput> => {
  if (actor.scope === "NONE") throw forbidden();
  const currentUser = await tx.user.findFirst({
      where: { id: actor.userId, organizationId: actor.organizationId },
      select: { role: true, managedBranches: { where: { isActive: true }, select: { id: true } } },
    });
  if (currentUser?.role === "CRM_ORGANIZATION_ADMIN") return {};
  if (currentUser?.managedBranches?.length) return { branchId: { in: currentUser.managedBranches.map(({ id }) => id) } };
  if (actor.workspaceType === "INTERNAL" && currentUser?.role === "COUNSELLOR") return { assignedToId: actor.userId };
  if (actor.scope === "ALL") return {};
  const ownerIds =
    actor.scope === "TEAM" ? await reporteeIds(tx, actor) : [actor.userId];
  return {
    OR: [{ ownerId: { in: ownerIds } }, { assignedToId: { in: ownerIds } }],
  };
};

/**
 * Returns a where clause that scopes data to the current student's userId.
 * When the actor is a student, they can only access their own data.
 * When the actor is a counsellor/admin, no additional filter is applied
 * (they can access all students in their scope).
 */
export const studentOwnDataWhere = async (
  tx: Prisma.TransactionClient,
  actor: RequestActor,
): Promise<Prisma.StudentWhereInput> => {
  // If the actor has a student linkage (is linked to a Student record),
  // filter by their userId to enforce "own data only" policy.
  // For counsellors/admins, return empty (no filter) so they can see all students.
  const hasStudentLink = await tx.student.count({
    where: { userId: actor.userId, organizationId: actor.organizationId },
  });
  if (hasStudentLink > 0) {
    // Actor is linked as a student - enforce own data only
    return { userId: actor.userId };
  }
  // Actor is not a student (counsellor, admin, etc.) - no filter
  return {};
};

export const permissionScope = async (
  tx: Prisma.TransactionClient,
  actor: RequestActor,
  permission: string,
) => {
  if (!isPermissionEnabledForWorkspace(actor.workspaceType, permission))
    return "NONE" as const;
  return getUserEffectivePermissionScope(
    tx as unknown as import("../../generated/prisma/client.js").PrismaClient,
    actor.organizationId,
    actor.userId,
    permission,
  );
};

const readableLeadScopeWhere = async (
  tx: Prisma.TransactionClient,
  actor: RequestActor,
): Promise<Prisma.LeadWhereInput | undefined> => {
  const scope = await permissionScope(tx, actor, "leads:read");
  if (scope === "NONE") return undefined;
  return leadScopeWhere(tx, { ...actor, scope });
};

const permittedAssignmentTargets = async (
  tx: Prisma.TransactionClient,
  actor: RequestActor,
  scope: RequestActor["scope"],
) => {
  if (scope === "ALL") return undefined;
  if (scope === "NONE") throw forbidden();
  if (scope === "SELF") return [actor.userId];
  return reporteeIds(tx, actor);
};

const ensureAssignmentPermission = async (
  tx: Prisma.TransactionClient,
  actor: RequestActor,
  targets: string[],
) => {
  const assignScope = await permissionScope(tx, actor, "leads:assign");
  if (assignScope === "NONE") throw forbidden();
  const allowedTargets = await permittedAssignmentTargets(
    tx,
    actor,
    assignScope,
  );
  if (allowedTargets && targets.some((id) => !allowedTargets.includes(id)))
    throw forbidden();
  await validateAssignee(tx, actor.organizationId, targets[0], actor);
};

export const listAssignableCounsellors = (actor: RequestActor) =>
  tenantTransaction(actor.organizationId, async (tx) => {
    const scope = await permissionScope(tx, actor, "leads:assign");
    if (scope === "NONE") throw forbidden();
    const allowedTargets = await permittedAssignmentTargets(tx, actor, scope);
    return tx.user.findMany({
      where: {
        organizationId: actor.organizationId,
        status: "ACTIVE",
        role: "COUNSELLOR",
        ...(allowedTargets ? { id: { in: allowedTargets } } : {}),
      },
      select: { id: true, name: true, email: true, role: true, status: true },
      orderBy: { name: "asc" },
    });
  });

const validateOwner = async (
  tx: Prisma.TransactionClient,
  organizationId: string,
  ownerId: string,
) => {
  const owner = await tx.user.findFirst({
    where: { id: ownerId, organizationId },
    select: { id: true },
  });
  if (!owner)
    throw new LeadApiError(
      400,
      "INVALID_OWNER",
      "Lead owner is not in this organization",
      [
        {
          field: "ownerId",
          message: "Select an employee from this organization",
        },
      ],
    );
};

const validateAssignee = async (
  tx: Prisma.TransactionClient,
  organizationId: string,
  assignedToId: string,
  actor: RequestActor,
) => {
  const employee = await tx.user.findFirst({
    where: { id: assignedToId, organizationId, status: "ACTIVE" },
    select: { id: true, role: true },
  });
  if (!employee)
    throw new LeadApiError(
      400,
      "INVALID_ASSIGNEE",
      "Assigned employee is not active",
      [{ field: "assignedToId", message: "Assigned employee is not active" }],
    );
  // Internal CRM assignments are restricted to counsellors; SaaS retains its existing role behavior.
  if (actor.workspaceType === "INTERNAL" && employee.role !== "COUNSELLOR") {
    throw new LeadApiError(
      403,
      "INVALID_ASSIGNEE",
      "Leads can only be assigned to Counsellors",
      [{ field: "assignedToId", message: "Assignee must have COUNSELLOR role" }],
    );
  };
};

const validateBranch = async (
  tx: Prisma.TransactionClient,
  organizationId: string,
  branchId?: string,
) => {
  if (!branchId) return undefined;
  const branch = await tx.branch.findFirst({
    where: { id: branchId, organizationId },
  });
  if (!branch)
    throw new LeadApiError(
      400,
      "INVALID_BRANCH",
      "Branch is not in this organization",
      [
        {
          field: "branchId",
          message: "Select a branch from this organization",
        },
      ],
    );
  return branch;
};

export const findLeadDuplicateIds = async (
  tx: Prisma.TransactionClient,
  organizationId: string,
  phone: string | null,
  email: string | null,
  exceptId?: string,
) => {
  const duplicateOr: Prisma.LeadWhereInput[] = [];
  if (phone) duplicateOr.push({ normalizedPhone: phone });
  if (email) duplicateOr.push({ normalizedEmail: email });
  if (!duplicateOr.length) return [];
  const duplicates = await tx.lead.findMany({
    where: {
      organizationId,
      ...(exceptId ? { id: { not: exceptId } } : {}),
      OR: duplicateOr,
    },
    select: { id: true },
    take: 2,
  });
  return duplicates.map(({ id }) => id);
};

const duplicateLeadMessage = (actor: RequestActor) =>
  isClashWorkspace(actor.workspaceType) ? CLASH_MESSAGE : "Lead already exists with this phone/email";

const assertNoDuplicate = async (
  tx: Prisma.TransactionClient,
  actor: RequestActor,
  phone: string | null,
  email: string | null,
  readableScopeWhere: Prisma.LeadWhereInput | undefined,
  exceptId?: string,
) => {
  const duplicateIds = await findLeadDuplicateIds(
    tx,
    actor.organizationId,
    phone,
    email,
    exceptId,
  );
  if (!duplicateIds.length) return;
  // In INTERNAL workspaces, only users who may see clashes learn which lead it is.
  const mayShowLead = !isClashWorkspace(actor.workspaceType) || (await canViewClashes(tx, actor));
  const visible = readableScopeWhere && mayShowLead
    ? await tx.lead.findFirst({
        where: {
          id: { in: duplicateIds },
          organizationId: actor.organizationId,
          deletedAt: null,
          AND: [readableScopeWhere],
        },
        select: { id: true },
      })
    : null;
  throw new LeadApiError(
    409,
    "DUPLICATE_LEAD",
    duplicateLeadMessage(actor),
    undefined,
    visible?.id,
  );
};

const writeActivity = (
  tx: Prisma.TransactionClient,
  actor: RequestActor,
  leadId: string,
  type: ActivityKind,
  metadata?: Prisma.InputJsonValue,
) =>
  tx.leadActivity.create({
    data: {
      organizationId: actor.organizationId,
      leadId,
      actorId: actor.userId,
      type,
      metadata,
    },
  });

const writeAudit = (
  tx: Prisma.TransactionClient,
  actor: RequestActor,
  action: string,
  leadId: string,
  metadata?: Prisma.InputJsonValue,
) =>
  tx.auditLog.create({
    data: {
      organizationId: actor.organizationId,
      actorUserId: actor.userId,
      action,
      recordType: "Lead",
      recordId: leadId,
      metadata,
      ipAddress: actor.ipAddress,
      userAgent: actor.userAgent,
    },
  });

const notFound = () =>
  new LeadApiError(404, "LEAD_NOT_FOUND", "Lead not found");

const leadAuditSnapshot = (lead: {
  name: string;
  gender?: string | null;
  neetScore?: number | null;
  hsScore?: number | { toNumber(): number } | null;
  hsPassYear?: number | null;
  alternatePhone?: string | null;
  enquiryDate?: Date | null;
  stateId?: string | null;
  sourceId?: string | null;
  phone: string | null;
  email: string | null;
  course: string | null;
  purpose: string;
  purposeNote: string | null;
  source: string | null;
  campaign: string | null;
  lifecycleStatus: string;
  statusOptionId?: string | null;
  purposeOptionId?: string | null;
  nextFollowUpAt: Date | null;
}) => ({
  name: lead.name,
  phone: lead.phone,
  email: lead.email,
  gender: lead.gender,
  neetScore: lead.neetScore,
  hsScore:
    lead.hsScore == null
      ? null
      : typeof lead.hsScore === "number"
        ? lead.hsScore
        : lead.hsScore.toNumber(),
  hsPassYear: lead.hsPassYear,
  alternatePhone: lead.alternatePhone,
  enquiryDate: lead.enquiryDate,
  stateId: lead.stateId,
  sourceId: lead.sourceId,
  course: lead.course,
  purpose: lead.purpose,
  purposeNote: lead.purposeNote,
  source: lead.source,
  campaign: lead.campaign,
  status: lead.lifecycleStatus,
  ...(lead.statusOptionId ? { statusOptionId: lead.statusOptionId } : {}),
  ...(lead.purposeOptionId ? { purposeOptionId: lead.purposeOptionId } : {}),
  nextFollowUpAt: lead.nextFollowUpAt?.toISOString() ?? null,
});

const leadResponse = (lead: {
  id: string;
  organizationId: string;
  assignedToId: string | null;
  branchId: string | null;
  createdById: string | null;
  ownerId: string;
  name: string;
  parentName: string | null;
  dateOfBirth: Date | null;
  gender: string | null;
  neetScore: number | null;
  hsScore: number | { toNumber(): number } | null;
  hsPassYear: number | null;
  address: string | null;
  alternatePhone: string | null;
  enquiryDate: Date | null;
  state: { id: string; name: string } | null;
  stateId: string | null;
  sourceId: string | null;
  phone: string | null;
  email: string | null;
  source: string | null;
  purpose: string;
  purposeNote: string | null;
  course: string | null;
  campaign: string | null;
  lifecycleStatus: string;
  assignedTo?: { id: string; name: string; email: string } | null;
  lostReason: string | null;
  lostAt: Date | null;
  nextFollowUpAt: Date | null;
  createdAt: Date;
  updatedAt: Date;
  statusOption: { code: string; label: string } | null;
  purposeOption: { code: string; label: string } | null;
  sourceRecord: { code: string; name: string } | null;
}, workspaceType: string | null) => ({
  id: lead.id,
  organizationId: lead.organizationId,
  assignedToId: lead.assignedToId,
  branchId: lead.branchId,
  createdById: lead.createdById,
  ownerId: lead.ownerId,
  name: lead.name,
  phone: lead.phone,
  parentName: lead.parentName,
  dateOfBirth: lead.dateOfBirth,
  gender: lead.gender,
  neetScore: lead.neetScore,
  hsScore:
    lead.hsScore == null
      ? null
      : typeof lead.hsScore === "number"
        ? lead.hsScore
        : lead.hsScore.toNumber(),
  hsPassYear: lead.hsPassYear,
  address: lead.address,
  alternatePhone: lead.alternatePhone,
  enquiryDate: lead.enquiryDate,
  stateId: lead.stateId,
  state: lead.state?.name ?? null,
  sourceId: lead.sourceId,
  email: lead.email,
  source: lead.source,
  purpose: lead.purpose,
  purposeNote: lead.purposeNote,
  course: lead.course,
  campaign: lead.campaign,
  status: lead.lifecycleStatus,
  ...viewLeadOptions(lead, workspaceType),
  lostReason: lead.lostReason,
  lostAt: lead.lostAt,
  nextFollowUpAt: lead.nextFollowUpAt,
  createdAt: lead.createdAt,
  updatedAt: lead.updatedAt,
  assignedTo: lead.assignedTo ?? null,
});

export const findVisibleLead = async (
  tx: Prisma.TransactionClient,
  actor: RequestActor,
  id: string,
  scopeWhere: Prisma.LeadWhereInput,
) =>
  tx.lead.findFirst({
    where: {
      id,
      organizationId: actor.organizationId,
      deletedAt: null,
      AND: [scopeWhere],
    },
    include: { state: { select: { id: true, name: true } }, ...leadOptionInclude },
  });

const followUpUserSelect = { id: true, name: true, email: true } as const;
const followUpLeadSelect = {
  id: true,
  name: true,
  phone: true,
  lifecycleStatus: true,
} as const;
const followUpInclude = {
  employee: { select: followUpUserSelect },
  createdBy: { select: followUpUserSelect },
  lead: { select: followUpLeadSelect },
} as const;

const followUpIsOverdue = (
  followUp: {
    status: string;
    scheduledAt: Date;
  },
  now = new Date(),
) =>
  followUp.status === "PENDING" &&
  followUp.scheduledAt.getTime() < now.getTime();

const lockLeadForUpdate = async (
  tx: Prisma.TransactionClient,
  actor: RequestActor,
  leadId: string,
) => {
  await tx.$queryRaw<Array<{ id: string }>>`
    SELECT "id" FROM "Lead"
    WHERE "id" = ${leadId} AND "organizationId" = ${actor.organizationId}
    FOR UPDATE
  `;
};

const syncNextFollowUpAt = async (
  tx: Prisma.TransactionClient,
  actor: RequestActor,
  leadId: string,
) => {
  const earliestPending = await tx.leadFollowUp.findFirst({
    where: {
      organizationId: actor.organizationId,
      leadId,
      status: "PENDING" as const,
    },
    orderBy: [{ scheduledAt: "asc" }, { id: "asc" }],
    select: { scheduledAt: true },
  });
  const nextFollowUpAt = earliestPending?.scheduledAt ?? null;
  await tx.lead.update({
    where: {
      id_organizationId: { id: leadId, organizationId: actor.organizationId },
    },
    data: { nextFollowUpAt },
  });
  return nextFollowUpAt;
};

const INDIA_OFFSET_MINUTES = 330;
const FOLLOW_UP_RETRY_DELAY_HOURS = 24;

const indiaDateParts = (date: Date) => {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Kolkata",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    hourCycle: "h23",
  }).formatToParts(date);
  return Object.fromEntries(
    parts.map(({ type, value }) => [type, value]),
  ) as Record<string, string>;
};

const indiaWallClockDate = (date: Date, dayOffset: number, hour: number) => {
  const parts = indiaDateParts(date);
  return new Date(
    Date.UTC(
      Number(parts.year),
      Number(parts.month) - 1,
      Number(parts.day) + dayOffset,
      hour,
      0,
      0,
      0,
    ) -
      INDIA_OFFSET_MINUTES * 60_000,
  );
};

const assignedFollowUpTime = (now = new Date()) => {
  const oneHourLater = new Date(now.getTime() + 60 * 60_000);
  const nowParts = indiaDateParts(now);
  const laterParts = indiaDateParts(oneHourLater);
  if (laterParts.day === nowParts.day && Number(laterParts.hour) < 18)
    return oneHourLater;
  if (Number(nowParts.hour) < 18) return indiaWallClockDate(now, 0, 18);
  return indiaWallClockDate(now, 1, 10);
};

const sameDayFollowUpTime = (now = new Date()) => {
  const parts = indiaDateParts(now);
  const startOfDay = new Date(
    Date.UTC(Number(parts.year), Number(parts.month) - 1, Number(parts.day)) -
      INDIA_OFFSET_MINUTES * 60_000,
  );
  return now < startOfDay ? startOfDay : now;
};

export const selectRoundRobinAssignee = async (
  tx: Prisma.TransactionClient,
  organizationId: string,
  workspaceType: string | null,
) => {
  if (!isPermissionEnabledForWorkspace(workspaceType, "leads:read"))
    return null;
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${organizationId}, 0))`;
  const employees = await tx.user.findMany({
    where: {
      organizationId,
      status: "ACTIVE",
      role: workspaceType === "INTERNAL" ? "COUNSELLOR" : { not: "STUDENT" },
      studentProfile: { is: null },
    },
    select: { id: true, role: true },
    orderBy: { id: "asc" },
  });
  const eligible = [] as typeof employees;
  for (const employee of employees) {
    const scope = await getUserEffectivePermissionScope(
      tx as unknown as import("../../generated/prisma/client.js").PrismaClient,
      organizationId,
      employee.id,
      "leads:read",
    );
    if (scope && scope !== "NONE") eligible.push(employee);
  }
  if (!eligible.length) return null;
  const cursor = await tx.leadAssignmentCursor.findUnique({
    where: { organizationId },
    select: { lastAssignedUserId: true },
  });
  const previous = eligible.findIndex(
    ({ id }) => id === cursor?.lastAssignedUserId,
  );
  const next = eligible[(previous + 1) % eligible.length]!;
  await tx.leadAssignmentCursor.upsert({
    where: { organizationId },
    create: { organizationId, lastAssignedUserId: next.id },
    update: { lastAssignedUserId: next.id },
  });
  return next.id;
};

const notifyAdminsOfUnassignedLead = async (
  tx: Prisma.TransactionClient,
  organizationId: string,
  leadId: string,
) => {
  const admins = await tx.user.findMany({
    where: { organizationId, status: "ACTIVE", role: "CRM_ORGANIZATION_ADMIN" },
    select: { id: true },
  });
  if (admins.length)
    await tx.notification.createMany({
      data: admins.map(({ id }) => ({
        organizationId,
        userId: id,
        type: "LEAD_ASSIGNMENT_REQUIRED",
        payload: { leadId },
      })),
    });
};

export const createAssignedLeadFollowUpInTransaction = async (
  tx: Prisma.TransactionClient,
  actor: RequestActor,
  lead: { id: string; assignedToId: string | null },
  scheduledAt?: Date,
) => {
  if (!lead.assignedToId) return null;
  const pending = await tx.leadFollowUp.findFirst({
    where: {
      organizationId: actor.organizationId,
      leadId: lead.id,
      status: "PENDING",
    },
    orderBy: [{ scheduledAt: "asc" }, { id: "asc" }],
  });
  if (pending) {
    if (pending.employeeId !== lead.assignedToId)
      await tx.leadFollowUp.update({
        where: { id: pending.id },
        data: { employeeId: lead.assignedToId },
      });
    await syncNextFollowUpAt(tx, actor, lead.id);
    return pending;
  }

  const followUp = await tx.leadFollowUp.create({
    data: {
      leadId: lead.id,
      organizationId: actor.organizationId,
      employeeId: lead.assignedToId,
      createdById: actor.userId,
      scheduledAt: scheduledAt ?? assignedFollowUpTime(),
      type: "CALL",
      status: "PENDING",
    },
  });
  await syncNextFollowUpAt(tx, actor, lead.id);
  await writeActivity(tx, actor, lead.id, "FOLLOW_UP_SET", {
    followUpId: followUp.id,
    scheduledAt: followUp.scheduledAt.toISOString(),
    type: "CALL",
    source: "ASSIGNMENT",
  });
  await writeAudit(tx, actor, "lead.follow_up_scheduled", lead.id, {
    followUpId: followUp.id,
    after: {
      scheduledAt: followUp.scheduledAt.toISOString(),
      source: "ASSIGNMENT",
    },
  });
  return followUp;
};

const suggestMarkLostForLead = async (
  tx: Prisma.TransactionClient,
  actor: RequestActor,
  leadId: string,
) => {
  const outcomes = await tx.leadFollowUp.findMany({
    where: {
      leadId,
      organizationId: actor.organizationId,
      status: "COMPLETED",
    },
    orderBy: [{ completedAt: "desc" }, { id: "desc" }],
    take: 3,
    select: { callOutcome: true },
  });
  return (
    outcomes.length === 3 &&
    outcomes.every(
      ({ callOutcome }) =>
        callOutcome === "NOT_ANSWERING" ||
        callOutcome === "NOT_REACHABLE" ||
        callOutcome === "SWITCH_OFF",
    )
  );
};

const indiaDayRange = (now: Date) => {
  const start = indiaWallClockDate(now, 0, 0);
  return { start, end: new Date(start.getTime() + 24 * 60 * 60_000) };
};

const CLOSED_STATUSES = ["LOST", "INVALID", "CONVERTED"] as const;

/**
 * The leads behind one dashboard card. The cards and the lead list both use
 * this, so a card's number always matches the list it opens.
 */
const leadViewWhere = async (
  tx: Prisma.TransactionClient,
  actor: RequestActor,
  view: LeadView,
  now = new Date(),
): Promise<Prisma.LeadWhereInput> => {
  switch (view) {
    case "UNTOUCHED":
      return {
        lifecycleStatus: "NEW",
        followUps: { none: { callOutcome: { not: null } } },
        notes: { none: {} },
      };
    case "INTERESTED":
      return { lifecycleStatus: "QUALIFIED" };
    case "NOT_SURE":
      return { lifecycleStatus: "NOT_SURE" };
    case "NOT_INTERESTED":
      return { lifecycleStatus: { in: ["LOST", "INVALID"] } };
    case "NOT_PICKED": {
      // Only the latest call counts, which a Prisma filter cannot express.
      const rows = await tx.$queryRaw<Array<{ leadId: string }>>(Prisma.sql`
        SELECT latest."leadId" FROM (
          SELECT DISTINCT ON (f."leadId") f."leadId", f."callOutcome"::text AS outcome
          FROM "LeadFollowUp" f
          WHERE f."organizationId" = ${actor.organizationId}
            AND f."status" = 'COMPLETED'
            AND f."callOutcome" IS NOT NULL
          ORDER BY f."leadId", f."completedAt" DESC NULLS LAST, f."id" DESC
        ) latest
        WHERE latest.outcome IN (${Prisma.join([...NOT_PICKED_OUTCOMES])})
      `);
      return {
        id: { in: rows.map(({ leadId }) => leadId) },
        lifecycleStatus: { notIn: [...CLOSED_STATUSES] },
      };
    }
    case "REMINDER_TODAY":
      return {
        followUps: {
          some: {
            status: "PENDING",
            scheduledAt: { gte: now, lt: indiaDayRange(now).end },
          },
        },
      };
    case "OVERDUE":
      // A later pending follow-up means the missed one has been dealt with.
      return {
        lifecycleStatus: { notIn: [...CLOSED_STATUSES] },
        followUps: {
          some: {
            status: { in: ["PENDING", "MISSED"] },
            scheduledAt: { lt: now },
          },
          none: { status: "PENDING", scheduledAt: { gte: now } },
        },
      };
    case "REGISTERED":
      return { studentProfiles: { some: { cancelledAt: null } } };
    case "CANCELLED":
      return {
        studentProfiles: {
          some: { cancelledAt: { not: null } },
          none: { cancelledAt: null },
        },
      };
    case "REFERRAL":
      return { source: "REFERRAL" };
  }
};

export const listLeads = (actor: RequestActor, input: ListInput) =>
  tenantTransaction(actor.organizationId, async (tx) => {
    const scopeWhere = await leadScopeWhere(tx, actor);
    const filters: Prisma.LeadWhereInput[] = [];
    if (input.status) filters.push({ lifecycleStatus: input.status });
    if (input.id) filters.push({ id: input.id });
    if (input.purpose) filters.push({ purpose: input.purpose });
    if (input.source) filters.push({ source: input.source });
    if (input.statusOption) filters.push({ statusOption: { code: input.statusOption } });
    if (input.sourceOption) filters.push({ sourceRecord: { code: input.sourceOption } });
    if (input.campaign)
      filters.push({
        campaign: { contains: input.campaign, mode: "insensitive" },
      });
    if (input.branchId) filters.push({ branchId: input.branchId });
    if (input.assignedToId) filters.push({ assignedToId: input.assignedToId });
    if (input.dateFrom) filters.push({ createdAt: { gte: input.dateFrom } });
    if (input.dateTo) filters.push({ createdAt: { lte: input.dateTo } });
    if (input.view) filters.push(await leadViewWhere(tx, actor, input.view));
    if (input.search) {
      const digits = normalizeLeadPhone(input.search);
      filters.push({
        OR: [
          { name: { contains: input.search, mode: "insensitive" } },
          { phone: { contains: input.search } },
          { email: { contains: input.search, mode: "insensitive" } },
          ...(digits ? [{ normalizedPhone: { contains: digits } }] : []),
        ],
      });
    }
    const where: Prisma.LeadWhereInput = {
      organizationId: actor.organizationId,
      deletedAt: null,
      AND: [scopeWhere, ...filters],
    };
    const [total, items] = await Promise.all([
      tx.lead.count({ where }),
      tx.lead.findMany({
        where,
        skip: (input.page - 1) * input.limit,
        take: input.limit,
        orderBy: { [input.sortBy]: input.sortOrder },
        include: {
          state: { select: { id: true, name: true } },
          assignedTo: { select: { id: true, name: true, email: true } },
          ...leadOptionInclude,
        },
      }),
    ]);
    if (!isClashWorkspace(actor.workspaceType))
      return { items: items.map((lead) => leadResponse(lead, actor.workspaceType)), total, page: input.page, limit: input.limit };
    const showClashes = await canViewClashes(tx, actor);
    return {
      items: items.map((lead) => ({
        ...leadResponse(lead, actor.workspaceType),
        priority: lead.priority,
        ...(showClashes ? { clashCount: lead.clashCount } : {}),
      })),
      total,
      page: input.page,
      limit: input.limit,
    };
  });

const leadExportCell = (value: unknown) => {
  const text = value == null ? "" : String(value);
  const safe = /^[\s]*[=+@\-]/.test(text) ? `'${text}` : text;
  return `"${safe.replaceAll('"', '""')}"`;
};

export const exportLeads = async (actor: RequestActor, input: ListInput) => {
  const rows: Array<ReturnType<typeof leadResponse>> = [];
  const firstPage = await listLeads(actor, { ...input, page: 1, limit: 100 });
  rows.push(...firstPage.items);
  for (let page = 2; page <= Math.ceil(firstPage.total / 100); page++) {
    const result = await listLeads(actor, { ...input, page, limit: 100 });
    rows.push(...result.items);
  }
  const columns = ["name", "phone", "email", "source", "purpose", "course", "status", "campaign", "assignedToId", "createdAt", "nextFollowUpAt"] as const;
  return [
    columns.map(leadExportCell).join(","),
    ...rows.map((row) => columns.map((column) => leadExportCell(row[column])).join(",")),
  ].join("\r\n") + "\r\n";
};

const leadStatsWhere = async (
  tx: PrismaTypes.TransactionClient,
  actor: RequestActor,
  input: LeadStatsInput,
): Promise<PrismaTypes.LeadWhereInput> => {
  const scopeWhere = await leadScopeWhere(tx, actor);
  return {
    organizationId: actor.organizationId,
    deletedAt: null,
    AND: [
      scopeWhere,
      ...(input.dateFrom ? [{ createdAt: { gte: input.dateFrom } }] : []),
      ...(input.dateTo ? [{ createdAt: { lte: input.dateTo } }] : []),
      ...(input.branchId ? [{ branchId: input.branchId }] : []),
      ...(input.source ? [{ source: input.source }] : []),
      ...(input.campaign
        ? [
            {
              campaign: {
                contains: input.campaign,
                mode: "insensitive" as const,
              },
            },
          ]
        : []),
    ],
  };
};

const utcDayStart = (date: Date) =>
  new Date(
    Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate()),
  );

export const getLeadStatsSummary = (
  actor: RequestActor,
  input: LeadStatsInput,
) =>
  tenantTransaction(actor.organizationId, async (tx) => {
    const where = await leadStatsWhere(tx, actor, input);
    const now = new Date();
    const today = utcDayStart(now);
    const tomorrow = new Date(today.getTime() + 24 * 60 * 60 * 1000);
    const week = new Date(today);
    week.setUTCDate(week.getUTCDate() - ((week.getUTCDay() + 6) % 7));
    const month = new Date(
      Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1),
    );
    const followUpWhere = {
      organizationId: actor.organizationId,
      status: "PENDING" as const,
      lead: where,
    };
    const [
      total,
      newToday,
      newThisWeek,
      newThisMonth,
      converted,
      lost,
      overdueFollowUps,
      followUpsDueToday,
    ] = await Promise.all([
      tx.lead.count({ where }),
      tx.lead.count({
        where: { AND: [where, { createdAt: { gte: today, lt: tomorrow } }] },
      }),
      tx.lead.count({ where: { AND: [where, { createdAt: { gte: week } }] } }),
      tx.lead.count({ where: { AND: [where, { createdAt: { gte: month } }] } }),
      tx.lead.count({
        where: { AND: [where, { lifecycleStatus: "CONVERTED" }] },
      }),
      tx.lead.count({ where: { AND: [where, { lifecycleStatus: "LOST" }] } }),
      tx.leadFollowUp.count({
        where: { ...followUpWhere, scheduledAt: { lt: now } },
      }),
      tx.leadFollowUp.count({
        where: { ...followUpWhere, scheduledAt: { gte: today, lt: tomorrow } },
      }),
    ]);
    return {
      total,
      newToday,
      newThisWeek,
      newThisMonth,
      converted,
      lost,
      conversionRate: total ? Math.round((converted / total) * 10000) / 100 : 0,
      overdueFollowUps,
      followUpsDueToday,
    };
  });

export const getLeadStatsByStatus = (
  actor: RequestActor,
  input: LeadStatsInput,
) =>
  tenantTransaction(actor.organizationId, async (tx) => {
    const where = await leadStatsWhere(tx, actor, input);
    const groups = await tx.lead.groupBy({
      by: ["lifecycleStatus"],
      where,
      _count: { _all: true },
    });
    const counts = new Map(
      groups.map((group) => [group.lifecycleStatus, group._count._all]),
    );
    return LEAD_STATUS_VALUES.map((status) => ({
      status,
      count: counts.get(status) ?? 0,
    }));
  });

export const getLeadStatsBySource = (
  actor: RequestActor,
  input: LeadStatsInput,
) =>
  tenantTransaction(actor.organizationId, async (tx) => {
    const where = await leadStatsWhere(tx, actor, input);
    const groups = await tx.lead.groupBy({
      by: ["source"],
      where,
      _count: { _all: true },
      orderBy: { source: "asc" },
    });
    return groups.map((group) => ({
      source: group.source ?? "UNSPECIFIED",
      count: group._count._all,
    }));
  });

export const getLeadStatsByCounsellor = (
  actor: RequestActor,
  input: LeadStatsInput,
) =>
  tenantTransaction(actor.organizationId, async (tx) => {
    const where = await leadStatsWhere(tx, actor, input);
    const isInternalCounsellor =
      actor.workspaceType === "INTERNAL" &&
      (await tx.user.findFirst({
        where: { id: actor.userId, organizationId: actor.organizationId },
        select: { role: true },
      }))?.role === "COUNSELLOR";
    const counsellorWhere =
      actor.scope === "SELF"
        ? { AND: [where, { assignedToId: actor.userId }] }
        : where;
    const groups = await tx.lead.groupBy({
      by: ["assignedToId", "lifecycleStatus"],
      where: counsellorWhere,
      _count: { _all: true },
    });
    const ids = [
      ...new Set(
        groups.flatMap((group) =>
          group.assignedToId ? [group.assignedToId] : [],
        ),
      ),
    ];
    const users = ids.length
      ? await tx.user.findMany({
          where: { organizationId: actor.organizationId, id: { in: ids } },
          select: { id: true, name: true, email: true },
        })
      : [];
    const counsellors = new Map(users.map((user) => [user.id, user]));

    const now = new Date();
    const overdueByAssignee = await tx.$queryRaw<
      Array<{ assignedToId: string | null; count: number }>
    >(Prisma.sql`
      SELECT l."assignedEmployeeId" AS "assignedToId", COUNT(f."id")::int AS count
      FROM "LeadFollowUp" f
      JOIN "Lead" l ON l."id" = f."leadId" AND l."organizationId" = f."organizationId"
      WHERE f."organizationId" = ${actor.organizationId}
        AND f."status" = 'PENDING'
        AND f."dueAt" < ${now}
        AND l."deletedAt" IS NULL
        AND (${input.dateFrom ?? null}::timestamptz IS NULL OR l."createdAt" >= ${input.dateFrom ?? null})
        AND (${input.dateTo ?? null}::timestamptz IS NULL OR l."createdAt" <= ${input.dateTo ?? null})
        AND (${input.branchId ?? null}::text IS NULL OR l."branchId" = ${input.branchId ?? null})
        AND (${input.source ?? null}::"LeadSourceKind" IS NULL OR l."source" = ${input.source ?? null}::"LeadSourceKind")
        AND (${input.campaign ?? null}::text IS NULL OR l."campaign" ILIKE '%' || ${input.campaign ?? null} || '%')
        AND (
          ${actor.scope === "ALL"}
          OR (${actor.scope === "SELF"} AND l."ownerId" = ${actor.userId})
          OR (${actor.scope === "SELF"} AND l."assignedEmployeeId" = ${actor.userId})
          OR (
            ${actor.scope === "TEAM"}
            AND (
              l."ownerId" = ${actor.userId}
              OR l."assignedEmployeeId" = ${actor.userId}
              OR l."ownerId" IN (
                SELECT member."userId" FROM "TeamMember" member
                WHERE member."organizationId" = ${actor.organizationId}
                  AND member."teamId" IN (
                    SELECT own."teamId" FROM "TeamMember" own
                    WHERE own."organizationId" = ${actor.organizationId}
                      AND own."userId" = ${actor.userId}
                  )
              )
              OR l."assignedEmployeeId" IN (
                SELECT member."userId" FROM "TeamMember" member
                WHERE member."organizationId" = ${actor.organizationId}
                  AND member."teamId" IN (
                    SELECT own."teamId" FROM "TeamMember" own
                    WHERE own."organizationId" = ${actor.organizationId}
                      AND own."userId" = ${actor.userId}
                  )
              )
            )
          )
        )
        AND (${actor.scope !== "SELF"} OR l."assignedEmployeeId" = ${actor.userId})
        AND (${!isInternalCounsellor} OR l."assignedEmployeeId" = ${actor.userId})
      GROUP BY l."assignedEmployeeId"
    `);
    const overdueCounts = new Map(
      overdueByAssignee.map((row) => [row.assignedToId, row.count]),
    );
    const summary = new Map<
      string | null,
      { assigned: number; converted: number; lost: number }
    >();
    for (const group of groups) {
      const item = summary.get(group.assignedToId) ?? {
        assigned: 0,
        converted: 0,
        lost: 0,
      };
      item.assigned += group._count._all;
      if (group.lifecycleStatus === "CONVERTED")
        item.converted += group._count._all;
      if (group.lifecycleStatus === "LOST") item.lost += group._count._all;
      summary.set(group.assignedToId, item);
    }
    return [...summary.entries()].map(([assignedToId, item]) => ({
      assignedToId,
      counsellor: assignedToId ? (counsellors.get(assignedToId) ?? null) : null,
      ...item,
      conversionRate: item.assigned
        ? Math.round((item.converted / item.assigned) * 10000) / 100
        : 0,
      overdueFollowUps: overdueCounts.get(assignedToId) ?? 0,
    }));
  });

export const getLeadStats = async (
  actor: RequestActor,
  input: LeadStatsInput,
) => {
  const [summary, byStatus, bySource, byCounsellor] = await Promise.all([
    getLeadStatsSummary(actor, input),
    getLeadStatsByStatus(actor, input),
    getLeadStatsBySource(actor, input),
    getLeadStatsByCounsellor(actor, input),
  ]);
  return { summary, byStatus, bySource, byCounsellor };
};

/** Counts for the Lead Manager dashboard, limited to the leads the caller may see. */
export const getLeadDashboardInTransaction = async (
  tx: Prisma.TransactionClient,
  actor: RequestActor,
  input: LeadStatsInput,
) => {
  const where = await leadStatsWhere(tx, actor, input);
  const now = new Date();
  const today = indiaDayRange(now);
  const inView = async (view: LeadView): Promise<Prisma.LeadWhereInput> => ({
    AND: [where, await leadViewWhere(tx, actor, view, now)],
  });
  const byAssignee = async (filter: Prisma.LeadWhereInput) => {
    const groups = await tx.lead.groupBy({
      by: ["assignedToId"],
      where: filter,
      _count: { _all: true },
    });
    return new Map(
      groups.map((group) => [group.assignedToId, group._count._all]),
    );
  };

  const total = await tx.lead.count({ where });
  const newToday = await tx.lead.count({
    where: {
      AND: [where, { createdAt: { gte: today.start, lt: today.end } }],
    },
  });
  const views = {} as Record<LeadView, number>;
  for (const view of LEAD_VIEW_VALUES)
    views[view] = await tx.lead.count({ where: await inView(view) });

  const statusGroups = await tx.lead.groupBy({
    by: ["lifecycleStatus"],
    where,
    _count: { _all: true },
  });
  const statusCounts = new Map(
    statusGroups.map((group) => [group.lifecycleStatus, group._count._all]),
  );
  const sourceGroups = await tx.lead.groupBy({
    by: ["source"],
    where,
    _count: { _all: true },
  });

  const assigned = await byAssignee(where);
  const registered = await byAssignee(await inView("REGISTERED"));
  const lost = await byAssignee(await inView("NOT_INTERESTED"));
  const overdue = await byAssignee(await inView("OVERDUE"));
  const users = await tx.user.findMany({
    where: {
      organizationId: actor.organizationId,
      id: { in: [...assigned.keys()].filter((id) => id !== null) },
    },
    select: { id: true, name: true },
  });
  const names = new Map(users.map((user) => [user.id, user.name]));

  const scopeWhere = await leadScopeWhere(tx, actor);
  const branches = await tx.branch.findMany({
    where: {
      organizationId: actor.organizationId,
      leads: { some: { deletedAt: null, AND: [scopeWhere] } },
    },
    select: { id: true, branchName: true },
    orderBy: { branchName: "asc" },
  });

  return {
    total,
    newToday,
    views,
    byStatus: LEAD_STATUS_VALUES.map((status) => ({
      status,
      count: statusCounts.get(status) ?? 0,
    })),
    bySource: sourceGroups
      .map((group) => ({
        source: group.source ?? "UNSPECIFIED",
        count: group._count._all,
      }))
      .sort((a, b) => b.count - a.count),
    byCounsellor: [...assigned.entries()]
      .map(([id, count]) => ({
        id,
        name: id ? (names.get(id) ?? "Unknown") : null,
        assigned: count,
        registered: registered.get(id) ?? 0,
        notInterested: lost.get(id) ?? 0,
        overdue: overdue.get(id) ?? 0,
      }))
      .sort((a, b) => b.assigned - a.assigned),
    branches: branches.map(({ id, branchName }) => ({ id, name: branchName })),
  };
};

export const getLeadDashboard = (actor: RequestActor, input: LeadStatsInput) =>
  tenantTransaction(actor.organizationId, (tx) =>
    getLeadDashboardInTransaction(tx, actor, input),
  );

/** Says where the student's login stands. The password itself is never part of a lead. */
const studentLoginState = (
  cancelledAt: Date | null,
  user: { mustChangePassword: boolean; temporaryPassword: { userId: string } | null } | null,
) => {
  const loginStatus = cancelledAt ? "CANCELLED"
    : user?.temporaryPassword ? "TEMPORARY"
    : user && !user.mustChangePassword ? "SET_BY_STUDENT"
    : "NOT_SET";
  return { loginStatus };
};

export const getLead = (actor: RequestActor, id: string) =>
  tenantTransaction(actor.organizationId, async (tx) => {
    const scopeWhere = await leadScopeWhere(tx, actor);
  const lead = await tx.lead.findFirst({
      where: {
        id,
        organizationId: actor.organizationId,
        deletedAt: null,
        AND: [scopeWhere],
      },
      include: {
        assignedTo: { select: { id: true, name: true, email: true } },
        state: { select: { name: true } },
        branch: { select: { branchName: true } },
        area: { select: { name: true } },
        youTuber: { select: { name: true } },
        ...leadOptionInclude,
        studentProfiles: {
          select: {
            id: true,
            registrationId: true,
            cancelledAt: true,
            user: { select: { mustChangePassword: true, temporaryPassword: { select: { userId: true } } } },
          },
        },
        assignments: {
          orderBy: { createdAt: "desc" },
          include: {
            fromEmployee: { select: { id: true, name: true, email: true } },
            toEmployee: { select: { id: true, name: true, email: true } },
            assigner: { select: { id: true, name: true, email: true } },
          },
        },
        notes: {
          orderBy: { createdAt: "desc" },
          include: {
            author: { select: { id: true, name: true, email: true } },
          },
        },
        activities: {
          orderBy: { createdAt: "desc" },
          include: { actor: { select: { id: true, name: true, email: true } } },
        },
        followUps: {
          orderBy: { scheduledAt: "desc" },
          include: {
            employee: { select: { id: true, name: true, email: true } },
            createdBy: { select: { id: true, name: true, email: true } },
          },
        },
      },
    });
    if (!lead) throw notFound();
    const { lifecycleStatus, state, branch, area, youTuber, clashCount, lastClashAt, statusOption, purposeOption, sourceRecord, ...data } = lead;
    const now = new Date();
    const customFields = actor.workspaceType === "INTERNAL" ? await readAnswers(tx, actor.organizationId, { form: "LEAD", leadId: id }) : [];
    return {
      ...data,
      ...(customFields.length ? { customFields } : {}),
      areaName: lead.city ?? area?.name ?? null,
      ...((await canViewClashes(tx, actor)) ? { clashCount, lastClashAt } : {}),
      ...(actor.workspaceType === "INTERNAL" ? { reminders: await listLeadReminders(tx, actor.organizationId, id) } : {}),
      status: lifecycleStatus,
      ...viewLeadOptions({ statusOption, purposeOption, sourceRecord }, actor.workspaceType),
      state: state?.name ?? null,
      branchName: branch?.branchName ?? null,
      youTuberName: youTuber?.name ?? null,
      studentProfiles: lead.studentProfiles.map(({ id, registrationId, cancelledAt, user }) => ({
        id,
        registrationId,
        ...studentLoginState(cancelledAt, user),
      })),
      followUps: lead.followUps.map((followUp) => ({
        ...followUp,
        isOverdue: followUpIsOverdue(followUp, now),
      })),
    };
  });

export const addLeadNoteInTransaction = async (
  tx: Prisma.TransactionClient,
  actor: RequestActor,
  leadId: string,
  input: CreateNoteInput,
) => {
  const scopeWhere = await leadScopeWhere(tx, actor);
  const lead = await findVisibleLead(tx, actor, leadId, scopeWhere);
  if (!lead) throw notFound();

  const note = await tx.leadNote.create({
    data: {
      id: randomUUID(),
      organizationId: actor.organizationId,
      leadId,
      authorId: actor.userId,
      content: input.content,
    },
    include: { author: { select: followUpUserSelect } },
  });
  await writeActivity(tx, actor, leadId, "NOTE_ADDED", {
    noteId: note.id,
  });
  await writeAudit(tx, actor, "lead.note_added", leadId, {
    noteId: note.id,
  });
  return note;
};

export const addLeadNote = (
  actor: RequestActor,
  leadId: string,
  input: CreateNoteInput,
) =>
  tenantTransaction(actor.organizationId, (tx) =>
    addLeadNoteInTransaction(tx, actor, leadId, input),
  );

export const listLeadNotes = (
  actor: RequestActor,
  leadId: string,
  input: ListNotesInput,
) =>
  tenantTransaction(actor.organizationId, async (tx) => {
    const scopeWhere = await leadScopeWhere(tx, actor);
    const lead = await findVisibleLead(tx, actor, leadId, scopeWhere);
    if (!lead) throw notFound();

    const where = { organizationId: actor.organizationId, leadId };
    const [items, total] = await Promise.all([
      tx.leadNote.findMany({
        where,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        skip: (input.page - 1) * input.limit,
        take: input.limit,
        include: { author: { select: followUpUserSelect } },
      }),
      tx.leadNote.count({ where }),
    ]);
    return { items, total, page: input.page, limit: input.limit };
  });

const activityEmployeeIds = (metadata: Prisma.JsonValue | undefined) => {
  if (!metadata || typeof metadata !== "object" || Array.isArray(metadata)) return [];
  return [metadata.fromEmployeeId, metadata.toEmployeeId].filter((id): id is string => typeof id === "string" && Boolean(id));
};

/** Activities store employee IDs. Names are looked up on every read, so older entries and renamed employees are right too. */
export const withActivityEmployeeNames = async <T extends { metadata: Prisma.JsonValue }>(
  tx: Pick<Prisma.TransactionClient, "user">,
  organizationId: string,
  activities: T[],
) => {
  const ids = [...new Set(activities.flatMap(({ metadata }) => activityEmployeeIds(metadata)))];
  const employees = ids.length
    ? await tx.user.findMany({ where: { organizationId, id: { in: ids } }, select: { id: true, name: true } })
    : [];
  const names = new Map(employees.map(({ id, name }) => [id, name]));
  const nameOf = (id: Prisma.JsonValue | undefined) => typeof id === "string" && id ? names.get(id) ?? "Former employee" : null;
  return activities.map((activity) => {
    const { metadata } = activity;
    if (!metadata || typeof metadata !== "object" || Array.isArray(metadata) || !("toEmployeeId" in metadata || "fromEmployeeId" in metadata))
      return activity;
    return { ...activity, metadata: { ...metadata, fromEmployeeName: nameOf(metadata.fromEmployeeId), toEmployeeName: nameOf(metadata.toEmployeeId) } };
  });
};

export const listLeadActivities = (
  actor: RequestActor,
  leadId: string,
  input: ListActivitiesInput,
) =>
  tenantTransaction(actor.organizationId, async (tx) => {
    const scopeWhere = await leadScopeWhere(tx, actor);
    const lead = await findVisibleLead(tx, actor, leadId, scopeWhere);
    if (!lead) throw notFound();

    const where = {
      organizationId: actor.organizationId,
      leadId,
      ...(input.type ? { type: input.type } : {}),
    };
    const [items, total] = await Promise.all([
      tx.leadActivity.findMany({
        where,
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        skip: (input.page - 1) * input.limit,
        take: input.limit,
        include: { actor: { select: followUpUserSelect } },
      }),
      tx.leadActivity.count({ where }),
    ]);
    return { items: await withActivityEmployeeNames(tx, actor.organizationId, items), total, page: input.page, limit: input.limit };
  });

export const scheduleLeadFollowUpInTransaction = async (
  tx: Prisma.TransactionClient,
  actor: RequestActor,
  leadId: string,
  input: CreateFollowUpInput,
) => {
  if (input.callOutcome)
    return recordLeadCallResultInTransaction(tx, actor, leadId, input);
  await lockLeadForUpdate(tx, actor, leadId);
  const scopeWhere = await leadScopeWhere(tx, actor);
  const lead = await findVisibleLead(tx, actor, leadId, scopeWhere);
  if (!lead) throw notFound();
  if (lead.lifecycleStatus === "LOST" || lead.lifecycleStatus === "CONVERTED")
    throw new LeadApiError(
      409,
      "LEAD_CLOSED",
      "Cannot schedule a follow-up for a closed lead",
    );
  if (!lead.assignedToId)
    throw new LeadApiError(
      409,
      "LEAD_NOT_ASSIGNED",
      "Assign the lead before scheduling a follow-up",
    );
  if (
    actor.scope !== "ALL" &&
    actor.scope !== "TEAM" &&
    lead.assignedToId !== actor.userId
  )
    throw notFound();
  if (input.scheduledAt.getTime() <= Date.now())
    throw new LeadApiError(
      400,
      "INVALID_FOLLOW_UP_DATE",
      "Follow-up date must be in the future",
    );

  const previousNextFollowUpAt = lead.nextFollowUpAt;
  const followUp = await tx.leadFollowUp.create({
    data: {
      organizationId: actor.organizationId,
      leadId,
      employeeId: lead.assignedToId,
      createdById: actor.userId,
      scheduledAt: input.scheduledAt,
      status: "PENDING",
      type: input.type,
      notes: input.notes,
    },
    include: followUpInclude,
  });
  const nextFollowUpAt = await syncNextFollowUpAt(tx, actor, leadId);
  await writeActivity(tx, actor, leadId, "FOLLOW_UP_SET", {
    followUpId: followUp.id,
    scheduledAt: followUp.scheduledAt.toISOString(),
    type: input.type,
    notes: input.notes ?? null,
  });
  await writeAudit(tx, actor, "lead.follow_up_scheduled", leadId, {
    followUpId: followUp.id,
    before: {
      nextFollowUpAt: previousNextFollowUpAt?.toISOString() ?? null,
    },
    after: { nextFollowUpAt: nextFollowUpAt?.toISOString() ?? null },
  });
  const { lifecycleStatus, ...followUpLead } = followUp.lead;
  return {
    ...followUp,
    lead: { ...followUpLead, status: lifecycleStatus },
    isOverdue: followUpIsOverdue(followUp),
    nextFollowUpAt,
    suggestMarkLost: false,
  };
};

export const recordLeadCallResultInTransaction = async (
  tx: Prisma.TransactionClient,
  actor: RequestActor,
  leadId: string,
  input: CreateFollowUpInput,
) => {
  const callOutcome = input.callOutcome;
  if (!callOutcome) throw new LeadApiError(400, "VALIDATION_ERROR", "Call result is required");
  await lockLeadForUpdate(tx, actor, leadId);
  const scopeWhere = await leadScopeWhere(tx, actor);
  const lead = await findVisibleLead(tx, actor, leadId, scopeWhere);
  if (!lead) throw notFound();
  if (!lead.assignedToId)
    throw new LeadApiError(409, "LEAD_NOT_ASSIGNED", "Assign the lead before scheduling a follow-up");
  if (
    actor.scope !== "ALL" &&
    actor.scope !== "TEAM" &&
    lead.assignedToId !== actor.userId
  ) throw notFound();
  if (input.scheduledAt.getTime() <= Date.now())
    throw new LeadApiError(400, "INVALID_FOLLOW_UP_DATE", "Follow-up date must be in the future");

  const completedAt = new Date();
  const pendingCalls = await tx.leadFollowUp.findMany({
    where: {
      organizationId: actor.organizationId,
      leadId,
      type: "CALL",
      status: "PENDING",
    },
    orderBy: [{ scheduledAt: "asc" }, { id: "asc" }],
  });
  const pendingCall = pendingCalls[0];
  const nextStatus = statusAfterCall(lead.lifecycleStatus, callOutcome);
  await tx.lead.update({
    where: { id_organizationId: { id: leadId, organizationId: actor.organizationId } },
    data: {
      lifecycleStatus: nextStatus,
      ...clearedOption(lead.lifecycleStatus, nextStatus),
      ...(nextStatus === "LOST" ? { lostAt: completedAt } : {}),
      ...(nextStatus !== "LOST" ? { lostAt: null, lostReason: null } : {}),
    },
  });

  let completedCall;
  if (pendingCall) {
    completedCall = await tx.leadFollowUp.update({
      where: { id: pendingCall.id },
      data: {
        status: "COMPLETED",
        callOutcome,
        outcomeReason: input.outcomeReason,
        outcome: input.notes ?? null,
        notes: input.notes,
        completedAt,
      },
      include: followUpInclude,
    });
    const duplicateIds = pendingCalls.slice(1).map(({ id }) => id);
    if (duplicateIds.length)
      await tx.leadFollowUp.updateMany({
        where: { id: { in: duplicateIds }, organizationId: actor.organizationId, leadId },
        data: { status: "CANCELLED" },
      });
  } else {
    completedCall = await tx.leadFollowUp.create({
      data: {
        organizationId: actor.organizationId,
        leadId,
        employeeId: lead.assignedToId,
        createdById: actor.userId,
        scheduledAt: completedAt,
        status: "COMPLETED",
        type: "CALL",
        callOutcome,
        outcomeReason: input.outcomeReason,
        outcome: input.notes ?? null,
        notes: input.notes,
        completedAt,
      },
      include: followUpInclude,
    });
  }
  await writeActivity(tx, actor, leadId, "FOLLOW_UP_SET", {
    action: "FOLLOW_UP_COMPLETED",
    followUpId: completedCall.id,
    type: "CALL",
    callOutcome,
    outcomeReason: input.outcomeReason ?? null,
    notes: input.notes ?? null,
    ...(callOutcome === "NUMBER_DOES_NOT_EXIST" ? { invalidNumber: true } : {}),
  });
  await writeActivity(tx, actor, leadId, "STATUS_CHANGED", {
    ...statusChange(lead, { lifecycleStatus: nextStatus, statusOption: nextStatus === lead.lifecycleStatus ? lead.statusOption : null }),
    followUpId: completedCall.id,
    callOutcome,
  });
  const nextFollowUp = await tx.leadFollowUp.create({
    data: {
      organizationId: actor.organizationId,
      leadId,
      employeeId: lead.assignedToId,
      createdById: actor.userId,
      scheduledAt: input.scheduledAt,
      status: "PENDING",
      type: "CALL",
    },
    include: followUpInclude,
  });
  await writeActivity(tx, actor, leadId, "FOLLOW_UP_SET", {
    followUpId: nextFollowUp.id,
    scheduledAt: nextFollowUp.scheduledAt.toISOString(),
    type: "CALL",
    source: "CALL_RESULT_RESCHEDULE",
  });
  const nextFollowUpAt = await syncNextFollowUpAt(tx, actor, leadId);
  await writeAudit(tx, actor, "lead.follow_up_completed", leadId, {
    followUpId: completedCall.id,
    before: { nextFollowUpAt: lead.nextFollowUpAt?.toISOString() ?? null },
    after: { nextFollowUpAt: nextFollowUpAt?.toISOString() ?? null },
  });
  const { lifecycleStatus, ...followUpLead } = completedCall.lead;
  return {
    ...completedCall,
    lead: { ...followUpLead, status: nextStatus ?? lifecycleStatus },
    isOverdue: false,
    nextFollowUpAt,
    suggestMarkLost: await suggestMarkLostForLead(tx, actor, leadId),
  };
};

export const scheduleLeadFollowUp = (
  actor: RequestActor,
  leadId: string,
  input: CreateFollowUpInput,
) =>
  tenantTransaction(actor.organizationId, (tx) =>
    scheduleLeadFollowUpInTransaction(tx, actor, leadId, input),
  );

export const completeLeadFollowUpInTransaction = async (
  tx: Prisma.TransactionClient,
  actor: RequestActor,
  leadId: string,
  followUpId: string,
  input: CompleteFollowUpInput,
) => {
  await lockLeadForUpdate(tx, actor, leadId);
  const scopeWhere = await leadScopeWhere(tx, actor);
  const lead = await findVisibleLead(tx, actor, leadId, scopeWhere);
  if (!lead) throw notFound();

  await tx.$queryRaw<Array<{ id: string }>>`
      SELECT "id" FROM "LeadFollowUp"
      WHERE "id" = ${followUpId}
        AND "leadId" = ${leadId}
        AND "organizationId" = ${actor.organizationId}
      FOR UPDATE
    `;
  const followUp = await tx.leadFollowUp.findFirst({
    where: {
      id: followUpId,
      leadId,
      organizationId: actor.organizationId,
    },
  });
  if (!followUp)
    throw new LeadApiError(404, "FOLLOW_UP_NOT_FOUND", "Follow-up not found");
  if (followUp.status !== "PENDING" || followUp.completedAt)
    throw new LeadApiError(
      400,
      "FOLLOW_UP_ALREADY_COMPLETED",
      "Follow-up is already completed",
    );
  const completedAt = new Date();
  const completionOutcome = input.callOutcome;
  const updated = await tx.leadFollowUp.update({
    where: { id: followUpId },
    data: {
      status: "COMPLETED",
      outcome: input.notes ?? null,
      callOutcome: completionOutcome,
      outcomeReason: input.outcomeReason,
      ...(input.leadResponse ? { leadResponse: input.leadResponse } : {}),
      notes: input.notes,
      completedAt,
    },
    include: followUpInclude,
  });
  await writeActivity(tx, actor, leadId, "FOLLOW_UP_SET", {
    action: "FOLLOW_UP_COMPLETED",
    followUpId,
    type: followUp.type,
    callOutcome: completionOutcome ?? null,
    outcomeReason: input.outcomeReason ?? null,
    ...(input.leadResponse ? { leadResponse: input.leadResponse } : {}),
    ...(input.lostReason ? { lostReason: input.lostReason } : {}),
    notes: input.notes ?? null,
    ...(completionOutcome === "NUMBER_DOES_NOT_EXIST"
      ? { invalidNumber: true }
      : {}),
  });
  const nextStatus = statusAfterCall(
    lead.lifecycleStatus,
    completionOutcome,
    input.leadResponse,
  );
  await tx.lead.update({
    where: {
      id_organizationId: { id: leadId, organizationId: actor.organizationId },
    },
    data: {
      lifecycleStatus: nextStatus,
      ...clearedOption(lead.lifecycleStatus, nextStatus),
      ...(nextStatus === "LOST"
        ? {
            lostAt: completedAt,
            ...(input.lostReason ? { lostReason: input.lostReason } : {}),
          }
        : {}),
      ...(nextStatus !== "LOST" ? { lostAt: null, lostReason: null } : {}),
    },
  });
  await writeActivity(tx, actor, leadId, "STATUS_CHANGED", {
    ...statusChange(lead, { lifecycleStatus: nextStatus, statusOption: nextStatus === lead.lifecycleStatus ? lead.statusOption : null }),
    followUpId,
    callOutcome: completionOutcome,
  });
  const shouldCreateNext =
    completionOutcome === "CALL_PICKUP" || completionOutcome === "OTHER"
      ? Boolean(input.nextScheduledAt)
      : (NOT_PICKED_OUTCOMES as readonly string[]).includes(completionOutcome);
  if (shouldCreateNext && lead.assignedToId) {
    const retryAt =
      input.nextScheduledAt ??
      new Date(
        completedAt.getTime() + FOLLOW_UP_RETRY_DELAY_HOURS * 60 * 60_000,
      );
    if (retryAt.getTime() <= completedAt.getTime())
      throw new LeadApiError(
        400,
        "INVALID_FOLLOW_UP_DATE",
        "Follow-up date must be in the future",
      );
    const nextFollowUp = await tx.leadFollowUp.create({
      data: {
        organizationId: actor.organizationId,
        leadId,
        employeeId: lead.assignedToId,
        createdById: actor.userId,
        scheduledAt: retryAt,
        status: "PENDING",
        type: followUp.type,
      },
    });
    await writeActivity(tx, actor, leadId, "FOLLOW_UP_SET", {
      followUpId: nextFollowUp.id,
      scheduledAt: nextFollowUp.scheduledAt.toISOString(),
      type: followUp.type,
      source: "FOLLOW_UP_RETRY",
    });
  }
  const nextFollowUpAt = await syncNextFollowUpAt(tx, actor, leadId);
  await writeAudit(tx, actor, "lead.follow_up_completed", leadId, {
    followUpId,
    before: {
      status: followUp.status,
      completedAt: null,
      nextFollowUpAt: lead.nextFollowUpAt?.toISOString() ?? null,
    },
    after: {
      status: updated.status,
      completedAt: completedAt.toISOString(),
      nextFollowUpAt: nextFollowUpAt?.toISOString() ?? null,
    },
  });
  const suggestMarkLost = await suggestMarkLostForLead(tx, actor, leadId);
  const { lifecycleStatus, ...followUpLead } = updated.lead;
  return {
    ...updated,
    lead: { ...followUpLead, status: nextStatus ?? lifecycleStatus },
    isOverdue: followUpIsOverdue(updated),
    nextFollowUpAt,
    suggestMarkLost,
  };
};

export const completeLeadFollowUp = (
  actor: RequestActor,
  leadId: string,
  followUpId: string,
  input: CompleteFollowUpInput,
) =>
  tenantTransaction(actor.organizationId, (tx) =>
    completeLeadFollowUpInTransaction(tx, actor, leadId, followUpId, input),
  );

export const handleLeadFollowUpAction = (
  actor: RequestActor,
  leadId: string,
  followUpId: string,
  input: FollowUpActionInput,
) =>
  tenantTransaction(actor.organizationId, async (tx) => {
    if (input.action === "COMPLETE")
      return completeLeadFollowUpInTransaction(
        tx,
        actor,
        leadId,
        followUpId,
        input,
      );
    if (input.action === "RESCHEDULE")
      return rescheduleLeadFollowUpInTransaction(
        tx,
        actor,
        leadId,
        followUpId,
        { scheduledAt: input.scheduledAt, notes: input.notes },
      );
    return cancelLeadFollowUpInTransaction(tx, actor, leadId, followUpId, {
      notes: input.notes,
    });
  });

const changeLeadFollowUpInTransaction = async (
  tx: Prisma.TransactionClient,
  actor: RequestActor,
  leadId: string,
  followUpId: string,
  action: "CANCEL" | "RESCHEDULE",
  input: CancelFollowUpInput | RescheduleFollowUpInput,
) => {
  await lockLeadForUpdate(tx, actor, leadId);
  const scopeWhere = await leadScopeWhere(tx, actor);
  const lead = await findVisibleLead(tx, actor, leadId, scopeWhere);
  if (!lead) throw notFound();
  await tx.$queryRaw<Array<{ id: string }>>`
    SELECT "id" FROM "LeadFollowUp"
    WHERE "id" = ${followUpId}
      AND "leadId" = ${leadId}
      AND "organizationId" = ${actor.organizationId}
    FOR UPDATE
  `;
  const followUp = await tx.leadFollowUp.findFirst({
    where: { id: followUpId, leadId, organizationId: actor.organizationId },
  });
  if (!followUp)
    throw new LeadApiError(404, "FOLLOW_UP_NOT_FOUND", "Follow-up not found");
  if (followUp.status !== "PENDING" && followUp.status !== "MISSED")
    throw new LeadApiError(
      400,
      "FOLLOW_UP_ALREADY_COMPLETED",
      "Only pending or missed follow-ups can be changed",
    );
  if (
    action === "RESCHEDULE" &&
    (input as RescheduleFollowUpInput).scheduledAt.getTime() <= Date.now()
  )
    throw new LeadApiError(
      400,
      "INVALID_FOLLOW_UP_DATE",
      "Follow-up date must be in the future",
    );

  const changedAt = new Date();
  const updated = await tx.leadFollowUp.update({
    where: { id: followUpId },
    data:
      action === "CANCEL"
        ? { status: "CANCELLED" }
        : {
            scheduledAt: (input as RescheduleFollowUpInput).scheduledAt,
            status: "PENDING",
          },
    include: followUpInclude,
  });
  const nextFollowUpAt = await syncNextFollowUpAt(tx, actor, leadId);
  const metadata =
    action === "CANCEL"
      ? {
          action: "FOLLOW_UP_CANCELLED",
          followUpId,
          notes: (input as CancelFollowUpInput).notes ?? null,
        }
      : {
          action: "FOLLOW_UP_RESCHEDULED",
          followUpId,
          previousScheduledAt: followUp.scheduledAt.toISOString(),
          scheduledAt: (
            input as RescheduleFollowUpInput
          ).scheduledAt.toISOString(),
          notes: (input as RescheduleFollowUpInput).notes ?? null,
        };
  await writeActivity(tx, actor, leadId, "FOLLOW_UP_SET", metadata);
  await writeAudit(
    tx,
    actor,
    action === "CANCEL"
      ? "lead.follow_up_cancelled"
      : "lead.follow_up_rescheduled",
    leadId,
    {
      followUpId,
      before: {
        status: followUp.status,
        scheduledAt: followUp.scheduledAt.toISOString(),
      },
      after: {
        status: updated.status,
        scheduledAt: updated.scheduledAt.toISOString(),
        nextFollowUpAt: nextFollowUpAt?.toISOString() ?? null,
        ...(action === "CANCEL"
          ? { notes: (input as CancelFollowUpInput).notes ?? null }
          : {}),
      },
    },
  );
  const { lifecycleStatus, ...followUpLead } = updated.lead;
  return {
    ...updated,
    lead: { ...followUpLead, status: lifecycleStatus },
    isOverdue: followUpIsOverdue(updated),
    nextFollowUpAt,
    suggestMarkLost: await suggestMarkLostForLead(tx, actor, leadId),
  };
};

export const cancelLeadFollowUpInTransaction = (
  tx: Prisma.TransactionClient,
  actor: RequestActor,
  leadId: string,
  followUpId: string,
  input: CancelFollowUpInput,
) =>
  changeLeadFollowUpInTransaction(
    tx,
    actor,
    leadId,
    followUpId,
    "CANCEL",
    input,
  );

export const rescheduleLeadFollowUpInTransaction = (
  tx: Prisma.TransactionClient,
  actor: RequestActor,
  leadId: string,
  followUpId: string,
  input: RescheduleFollowUpInput,
) =>
  changeLeadFollowUpInTransaction(
    tx,
    actor,
    leadId,
    followUpId,
    "RESCHEDULE",
    input,
  );

export const cancelLeadFollowUp = (
  actor: RequestActor,
  leadId: string,
  followUpId: string,
  input: CancelFollowUpInput,
) =>
  tenantTransaction(actor.organizationId, (tx) =>
    cancelLeadFollowUpInTransaction(tx, actor, leadId, followUpId, input),
  );

export const rescheduleLeadFollowUp = (
  actor: RequestActor,
  leadId: string,
  followUpId: string,
  input: RescheduleFollowUpInput,
) =>
  tenantTransaction(actor.organizationId, (tx) =>
    rescheduleLeadFollowUpInTransaction(tx, actor, leadId, followUpId, input),
  );

export const listLeadFollowUpsInTransaction = async (
  tx: Prisma.TransactionClient,
  actor: RequestActor,
  input: ListFollowUpsInput,
) => {
  const scopeWhere = await leadScopeWhere(tx, actor);
  const now = new Date();
  const tomorrowStart = indiaDayRange(now).end;
  const clauses: Prisma.LeadFollowUpWhereInput[] = [
    { organizationId: actor.organizationId },
    {
      lead: {
        is: {
          organizationId: actor.organizationId,
          deletedAt: null,
          AND: [scopeWhere],
        },
      },
    },
  ];
  if (input.employeeId) clauses.push({ employeeId: input.employeeId });
  if (input.leadId) clauses.push({ leadId: input.leadId });
  if (input.status) clauses.push({ status: input.status });
  if (input.type) clauses.push({ type: input.type });
  if (input.callOutcome) clauses.push({ callOutcome: input.callOutcome });
  if (input.from) clauses.push({ scheduledAt: { gte: input.from } });
  if (input.to) clauses.push({ scheduledAt: { lte: input.to } });
  if (input.bucket === "today")
    clauses.push({
      status: "PENDING",
      scheduledAt: { gte: now, lt: tomorrowStart },
    });
  if (input.bucket === "overdue")
    clauses.push({
      status: { in: ["PENDING", "MISSED"] },
      scheduledAt: { lt: now },
    });
  if (input.bucket === "upcoming")
    clauses.push({
      status: "PENDING",
      scheduledAt: { gte: tomorrowStart },
    });

  const where: Prisma.LeadFollowUpWhereInput = { AND: clauses };
  const [items, total] = await Promise.all([
    tx.leadFollowUp.findMany({
      where,
      orderBy: [{ scheduledAt: "asc" }, { id: "asc" }],
      skip: (input.page - 1) * input.limit,
      take: input.limit,
      include: followUpInclude,
    }),
    tx.leadFollowUp.count({ where }),
  ]);
  return {
    items: items.map(({ lead, ...followUp }) => {
      const { lifecycleStatus, ...leadData } = lead;
      return {
        ...followUp,
        lead: { ...leadData, status: lifecycleStatus },
        isOverdue: followUpIsOverdue(followUp, now),
      };
    }),
    total,
    page: input.page,
    limit: input.limit,
  };
};

export const listLeadFollowUps = (
  actor: RequestActor,
  input: ListFollowUpsInput,
) =>
  tenantTransaction(actor.organizationId, (tx) =>
    listLeadFollowUpsInTransaction(tx, actor, input),
  );

export const markMissedFollowUps = (organizationId: string, now = new Date()) =>
  tenantTransaction(organizationId, (tx) =>
    tx.leadFollowUp.updateMany({
      where: { organizationId, status: "PENDING", scheduledAt: { lt: now } },
      data: { status: "MISSED" },
    }),
  );

export const createLeadInTransaction = async (
  tx: Prisma.TransactionClient,
  actor: RequestActor,
  input: CreateInput,
  options: CreateLeadTransactionOptions = {},
) => {
  const integrationIngestion =
    options.integrationIngestion === INTERNAL_INTEGRATION_INGESTION;
  if (integrationIngestion && actor.scope !== "ALL") throw forbidden();
  const readableScopeWhere = integrationIngestion
    ? await leadScopeWhere(tx, actor)
    : await readableLeadScopeWhere(tx, actor);
  const ownerId = input.ownerId ?? actor.userId;
  const creator = actor.workspaceType === "INTERNAL"
    ? await tx.user.findFirst({
        where: { id: actor.userId, organizationId: actor.organizationId, status: "ACTIVE" },
        select: { role: true },
      })
    : null;
  const internalCounsellor = creator?.role === "COUNSELLOR";
  const targets = [
    ownerId,
    ...(!internalCounsellor && input.assignedToId ? [input.assignedToId] : []),
  ];
  if (actor.scope === "NONE") throw forbidden();
  if (!integrationIngestion && targets.some((id) => id !== actor.userId))
    await ensureAssignmentPermission(tx, actor, targets);

  await validateOwner(tx, actor.organizationId, ownerId);
  let assignedToId =
    (internalCounsellor ? actor.userId : input.assignedToId) ??
    (await selectRoundRobinAssignee(
      tx,
      actor.organizationId,
      actor.workspaceType,
    ));
  if (assignedToId)
    await validateAssignee(tx, actor.organizationId, assignedToId, actor);
  const normalizedPhone = normalizeLeadPhone(input.phone);
  const normalizedEmail = normalizeLeadEmail(input.email);
  await assertNoDuplicate(
    tx,
    actor,
    normalizedPhone,
    normalizedEmail,
    readableScopeWhere,
  );

  const pincode = input.pincode?.trim() || null;
  const areaName = input.areaName?.trim() || null;
  const areaMatches = pincode ? await tx.branchArea.findMany({ where: { organizationId: actor.organizationId, isActive: true, values: { some: { kind: "PINCODE", normalizedValue: pincode.toLocaleLowerCase("en-US"), isActive: true } } }, include: { branch: true } }) : [];
  let area = areaMatches.length === 1 ? areaMatches[0] : null;
  let namedAreaId: string | undefined;
  if (areaName) {
    const named = await tx.branchArea.findMany({ where: { organizationId: actor.organizationId, isActive: true, OR: [{ normalizedName: areaName.toLocaleLowerCase("en-US") }, { values: { some: { kind: { in: ["NAME", "ALIAS"] }, normalizedValue: areaName.toLocaleLowerCase("en-US"), isActive: true } } }] }, include: { branch: true } });
    const nameArea = named.length === 1 ? named[0] : null;
    namedAreaId = nameArea?.id;
    if (!pincode) area = nameArea;
    else if (area && nameArea && area.id !== nameArea.id) area = null;
    else if (!area) area = nameArea;
  }
  let branch = area?.branch ?? null;
  if (!area && !pincode && !areaName && input.branchId && /^\d+$/.test(input.branchId)) {
    branch = await tx.branch.findFirst({ where: { organizationId: actor.organizationId, branchNumber: Number(input.branchId), isActive: true } });
  }
  if (!branch && input.branchId && !/^\d+$/.test(input.branchId)) branch = (await validateBranch(tx, actor.organizationId, input.branchId)) ?? null;
  if (branch && input.stateId && branch.stateId !== input.stateId) { branch = null; area = null; }
  if (branch) {
    const counselors = await tx.branchUser.findMany({ where: { organizationId: actor.organizationId, branchId: branch.id, user: { status: "ACTIVE", role: "COUNSELLOR" } }, select: { userId: true }, orderBy: { userId: "asc" } });
    if (counselors.length) {
      const [cursor] = await tx.$queryRaw<Array<{ lastAssignedUserId: string | null }>>`
        INSERT INTO "BranchLeadAssignmentCursor" ("organizationId", "branchId", "lastAssignedUserId", "updatedAt")
        VALUES (${actor.organizationId}, ${branch.id}, NULL, CURRENT_TIMESTAMP)
        ON CONFLICT ("organizationId", "branchId") DO UPDATE SET "updatedAt" = CURRENT_TIMESTAMP
        RETURNING "lastAssignedUserId"
      `;
      const index = counselors.findIndex((row) => row.userId === cursor?.lastAssignedUserId);
      assignedToId = counselors[(index + 1) % counselors.length]!.userId;
      await tx.branchLeadAssignmentCursor.update({ where: { organizationId_branchId: { organizationId: actor.organizationId, branchId: branch.id } }, data: { lastAssignedUserId: assignedToId } });
    } else {
      assignedToId = null;
      if (branch.managerId) await tx.notification.create({ data: { organizationId: actor.organizationId, userId: branch.managerId, type: "BRANCH_LEAD_UNASSIGNED", payload: { branchId: branch.id, branchNumber: branch.branchNumber, reason: "NO_ACTIVE_COUNSELLORS" } } });
    }
  }

  const lead = await tx.lead.create({
    data: {
      organizationId: actor.organizationId,
      name: input.name,
      parentName: input.parentName ?? null,
      dateOfBirth: input.dateOfBirth ?? null,
      gender: input.gender ?? null,
      neetScore: input.neetScore ?? null,
      hsScore: input.hsScore ?? null,
      hsPassYear: input.hsPassYear ?? null,
      address: input.address ?? null,
      alternatePhone: input.alternatePhone
        ? normalizeLeadPhone(input.alternatePhone)
        : null,
      enquiryDate: input.enquiryDate ?? null,
      stateId: branch?.stateId ?? input.stateId ?? null,
      sourceId: options.addedSourceId ?? input.sourceId ?? null,
      phone: input.phone ?? null,
      normalizedPhone,
      email: input.email ?? null,
      normalizedEmail,
      course: input.course ?? null,
      purpose: input.purpose ?? "OTHER",
      purposeOptionId: options.purposeOptionId ?? null,
      purposeNote: input.purposeNote ?? null,
      source: input.source,
      campaign: input.campaign ?? null,
      branchId: branch?.id,
      areaId: area?.id ?? null,
      ...(options.keepUnmatchedArea && areaName && (!area || area.id !== namedAreaId) ? { city: areaName } : {}),
      pincode,
      ownerId,
      assignedToId,
      lifecycleStatus: input.status,
      createdById: actor.userId,
      ...(options.nextFollowUpAt !== undefined
        ? { nextFollowUpAt: options.nextFollowUpAt }
        : {}),
    },
    include: { state: { select: { id: true, name: true } }, ...leadOptionInclude },
  });
  await writeActivity(
    tx,
    actor,
    lead.id,
    "CREATED",
    options.importJobId
      ? {
          lifecycleStatus: lead.lifecycleStatus,
          source: "IMPORT",
          jobId: options.importJobId,
        }
      : { lifecycleStatus: lead.lifecycleStatus, source: lead.source },
  );
  if (assignedToId && (options.importJobId || internalCounsellor)) {
    await tx.leadAssignment.create({
      data: {
        organizationId: actor.organizationId,
        leadId: lead.id,
        fromEmployeeId: null,
        toEmployeeId: assignedToId,
        assignedById: actor.userId,
        assignmentType: "MANUAL",
        reason: internalCounsellor
          ? "Auto-assigned to creating counsellor"
          : options.importJobId
            ? "Assigned during lead import"
            : "Assigned during lead creation",
      },
    });
    await writeActivity(tx, actor, lead.id, "ASSIGNED", {
      fromEmployeeId: null,
      toEmployeeId: assignedToId,
      ...(options.importJobId
        ? { source: "IMPORT", jobId: options.importJobId }
        : { source: "CREATE" }),
    });
  }
  const assignedFollowUp = await createAssignedLeadFollowUpInTransaction(
    tx,
    actor,
    lead,
    options.nextFollowUpAt ??
      (assignedToId ? sameDayFollowUpTime() : undefined),
  );
  if (!assignedToId)
    await notifyAdminsOfUnassignedLead(tx, actor.organizationId, lead.id);
  if (!options.importJobId)
    await writeAudit(tx, actor, "lead.created", lead.id, {
      after: { name: lead.name, status: lead.lifecycleStatus },
    });
  return leadResponse({
    ...lead,
    nextFollowUpAt: assignedFollowUp?.scheduledAt ?? lead.nextFollowUpAt,
  }, actor.workspaceType);
};

export const createIntegrationLeadInTransaction = (
  tx: Prisma.TransactionClient,
  actor: RequestActor,
  input: CreateInput,
) =>
  createLeadInTransaction(tx, actor, input, {
    integrationIngestion: INTERNAL_INTEGRATION_INGESTION,
  });

/** `customFields` are the extra fields of the lead form. Only that form sends them, so only its Save asks for the required ones. */
export const createLead = (actor: RequestActor, input: CreateInput, customFields?: CustomFieldAnswers) =>
  tenantTransaction(actor.organizationId, async (tx) => {
    const lead = await createLeadInTransaction(tx, actor, input, {
      keepUnmatchedArea: true,
      purposeOptionId: await chooseLeadOption(tx, actor, "lead-purpose", { rule: input.purpose, option: input.purposeOption }),
      addedSourceId: await chooseLeadOption(tx, actor, "lead-source", { rule: input.source, option: input.sourceOption }),
    });
    if (customFields) await saveAnswers(tx, actor, { form: "LEAD", leadId: lead.id }, customFields);
    return lead;
  }).catch(async (error: unknown) => {
    // The blocked save has been rolled back, so the attempt is recorded on its own.
    if (isDuplicateLeadError(error) || isContactUniqueViolation(error))
      await recordBlockedLead(actor, input);
    if (!isContactUniqueViolation(error)) throw error;
    return tenantTransaction(actor.organizationId, async (tx) => {
      await assertNoDuplicate(
        tx,
        actor,
        normalizeLeadPhone(input.phone),
        normalizeLeadEmail(input.email),
        await readableLeadScopeWhere(tx, actor),
      );
      throw duplicateLeadError(actor);
    });
  });

export const isDuplicateLeadError = (error: unknown) =>
  error instanceof LeadApiError && error.code === "DUPLICATE_LEAD";

/** Counts a blocked manual entry in INTERNAL workspaces. A failure here must not hide the duplicate message. */
const recordBlockedLead = async (actor: RequestActor, input: CreateInput) => {
  if (!isClashWorkspace(actor.workspaceType)) return;
  try {
    await tenantTransaction(actor.organizationId, (tx) =>
      recordLeadClash(tx, {
        organizationId: actor.organizationId,
        workspaceType: actor.workspaceType,
        channel: "MANUAL",
        attemptedById: actor.userId,
        normalizedPhone: normalizeLeadPhone(input.phone),
        normalizedEmail: normalizeLeadEmail(input.email),
        submitted: input,
      }),
    );
  } catch (error) {
    logClashFailure(actor.organizationId, error);
  }
};

const isContactUniqueViolation = (error: unknown) => {
  if (
    !error ||
    typeof error !== "object" ||
    !("code" in error) ||
    error.code !== "P2002"
  )
    return false;
  const target =
    "meta" in error &&
    error.meta &&
    typeof error.meta === "object" &&
    "target" in error.meta
      ? error.meta.target
      : undefined;
  return (
    !Array.isArray(target) ||
    target.some(
      (field) =>
        field === "normalizedPhone" ||
        field === "normalizedEmail" ||
        field === "Lead_organizationId_normalizedPhone_key" ||
        field === "Lead_organizationId_normalizedEmail_key",
    )
  );
};

const duplicateLeadError = (actor: RequestActor) =>
  new LeadApiError(409, "DUPLICATE_LEAD", duplicateLeadMessage(actor));

export const updateLead = (
  actor: RequestActor,
  id: string,
  input: UpdateInput,
  /** The extra fields of the lead form. Without them nothing is checked, so other ways to change a lead are never stopped. */
  customFields?: CustomFieldAnswers,
) =>
  tenantTransaction(actor.organizationId, async (tx) => {
    const scopeWhere = await leadScopeWhere(tx, actor);
    const readableScopeWhere = await readableLeadScopeWhere(tx, actor);
    const current = await findVisibleLead(tx, actor, id, scopeWhere);
    if (!current) throw notFound();
    if (
      current.lifecycleStatus === "LOST" &&
      input.status &&
      input.status !== "LOST" &&
      actor.scope !== "ALL"
    )
      throw new LeadApiError(
        409,
        "LEAD_CLOSED",
        "Only users with ALL scope can reopen a lost lead",
      );
    // A lead that is already lost can still be edited. Sending LOST again only corrects the reason and keeps the date.
    const becomesLost = input.status === "LOST" && current.lifecycleStatus !== "LOST";

    const phoneChanged =
      input.phone !== undefined && input.phone !== current.phone;
    const emailChanged =
      input.email !== undefined && input.email !== current.email;
    const normalizedPhone = phoneChanged
      ? normalizeLeadPhone(input.phone)
      : current.normalizedPhone;
    const normalizedEmail = emailChanged
      ? normalizeLeadEmail(input.email)
      : current.normalizedEmail;
    const nextPhone = phoneChanged ? input.phone : current.phone;
    const nextEmail = emailChanged ? input.email : current.email;
    if (!nextPhone && !nextEmail)
      throw new LeadApiError(
        400,
        "VALIDATION_ERROR",
        "Provide a phone number or email",
        [{ field: "phone", message: "Provide a phone number or email" }],
      );
    if (phoneChanged || emailChanged)
      await assertNoDuplicate(
        tx,
        actor,
        phoneChanged ? normalizedPhone : null,
        emailChanged ? normalizedEmail : null,
        readableScopeWhere,
        id,
      );

    const statusOptionId = await chooseLeadOption(tx, actor, "lead-status",
      { rule: input.status, option: input.statusOption }, { rule: current.lifecycleStatus, optionId: current.statusOptionId });
    const purposeOptionId = await chooseLeadOption(tx, actor, "lead-purpose",
      { rule: input.purpose, option: input.purposeOption }, { rule: current.purpose, optionId: current.purposeOptionId });
    const currentSourceId = addedSourceId(current, actor.workspaceType);
    const chosenSourceId = await chooseLeadOption(tx, actor, "lead-source",
      { rule: input.source, option: input.sourceOption }, { rule: current.source, optionId: currentSourceId });

    const updated = await tx.lead.update({
      where: {
        id_organizationId: { id, organizationId: actor.organizationId },
      },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.parentName !== undefined
          ? { parentName: input.parentName }
          : {}),
        ...(input.dateOfBirth !== undefined
          ? { dateOfBirth: input.dateOfBirth }
          : {}),
        ...(input.gender !== undefined ? { gender: input.gender } : {}),
        ...(input.neetScore !== undefined
          ? { neetScore: input.neetScore }
          : {}),
        ...(input.hsScore !== undefined ? { hsScore: input.hsScore } : {}),
        ...(input.hsPassYear !== undefined
          ? { hsPassYear: input.hsPassYear }
          : {}),
        ...(input.address !== undefined ? { address: input.address } : {}),
        // The entered area replaces the one matched when the lead was added. The branch and counsellor stay as they are.
        ...(input.areaName !== undefined
          ? { city: input.areaName || null, areaId: null }
          : {}),
        ...(input.pincode !== undefined ? { pincode: input.pincode || null } : {}),
        ...(input.alternatePhone !== undefined
          ? {
              alternatePhone: input.alternatePhone
                ? normalizeLeadPhone(input.alternatePhone)
                : null,
            }
          : {}),
        ...(input.enquiryDate !== undefined
          ? { enquiryDate: input.enquiryDate }
          : {}),
        ...(input.stateId !== undefined ? { stateId: input.stateId } : {}),
        ...(input.sourceId !== undefined ? { sourceId: input.sourceId } : {}),
        // The link of an imported lead to its built-in source stays as it is.
        ...(chosenSourceId || (chosenSourceId === null && currentSourceId) ? { sourceId: chosenSourceId } : {}),
        ...(statusOptionId !== undefined ? { statusOptionId } : {}),
        ...(purposeOptionId !== undefined ? { purposeOptionId } : {}),
        ...(input.phone !== undefined
          ? { phone: input.phone, normalizedPhone }
          : {}),
        ...(input.email !== undefined
          ? { email: input.email, normalizedEmail }
          : {}),
        ...(input.course !== undefined ? { course: input.course } : {}),
        ...(input.purpose !== undefined ? { purpose: input.purpose } : {}),
        ...(input.purposeNote !== undefined
          ? { purposeNote: input.purposeNote }
          : {}),
        ...(input.source !== undefined ? { source: input.source } : {}),
        ...(input.campaign !== undefined ? { campaign: input.campaign } : {}),
        ...(input.status !== undefined
          ? { lifecycleStatus: input.status }
          : {}),
        ...(becomesLost ? { lostAt: new Date() } : {}),
        ...(input.status === "LOST" ? { lostReason: input.lostReason } : {}),
        ...(input.status &&
        input.status !== "LOST" &&
        current.lifecycleStatus === "LOST"
          ? { lostAt: null, lostReason: null }
          : {}),
        ...(input.nextFollowUpAt !== undefined
          ? { nextFollowUpAt: input.nextFollowUpAt }
          : {}),
      },
      include: { state: { select: { id: true, name: true } }, ...leadOptionInclude },
    });
    if (becomesLost) {
      await writeActivity(tx, actor, id, "MARKED_LOST", {
        ...statusChange(current, updated),
        lostReason: input.lostReason,
      });
    } else if (current.lifecycleStatus !== updated.lifecycleStatus || current.statusOptionId !== updated.statusOptionId) {
      await writeActivity(tx, actor, id, "STATUS_CHANGED", statusChange(current, updated));
    }
    await writeActivity(tx, actor, id, "UPDATED", {
      before: { name: current.name, status: current.lifecycleStatus },
      after: { name: updated.name, status: updated.lifecycleStatus },
    });
    await writeAudit(
      tx,
      actor,
      becomesLost ? "lead.marked_lost" : "lead.updated",
      id,
      {
        before: {
          ...leadAuditSnapshot(current),
          ...(input.status === "LOST" && !becomesLost ? { lostReason: current.lostReason } : {}),
        },
        after: {
          ...leadAuditSnapshot(updated),
          ...(input.status === "LOST"
            ? {
                lostAt: updated.lostAt?.toISOString() ?? null,
                lostReason: updated.lostReason,
              }
            : {}),
        },
      },
    );
    if (customFields) await saveAnswers(tx, actor, { form: "LEAD", leadId: id }, customFields);
    return leadResponse(updated, actor.workspaceType);
  }).catch(async (error: unknown) => {
    if (!isContactUniqueViolation(error)) throw error;
    return tenantTransaction(actor.organizationId, async (tx) => {
      await assertNoDuplicate(
        tx,
        actor,
        input.phone !== undefined ? normalizeLeadPhone(input.phone) : null,
        input.email !== undefined ? normalizeLeadEmail(input.email) : null,
        await readableLeadScopeWhere(tx, actor),
        id,
      );
      throw duplicateLeadError(actor);
    });
  });

const assignLeadInTransaction = async (
  tx: Prisma.TransactionClient,
  actor: RequestActor,
  id: string,
  input: AssignInput,
) => {
  const scopeWhere = await leadScopeWhere(tx, actor);
  const current = await findVisibleLead(tx, actor, id, scopeWhere);
  if (!current) throw notFound();
  if (current.assignedToId === input.assignedToId)
    throw new LeadApiError(
      400,
      "ALREADY_ASSIGNED",
      "Lead is already assigned to this employee",
    );

  const assignmentScope = await permissionScope(tx, actor, "leads:assign");
  const allowedTargets = await permittedAssignmentTargets(
    tx,
    actor,
    assignmentScope,
  );
  if (allowedTargets && !allowedTargets.includes(input.assignedToId))
    throw forbidden();
  await validateAssignee(tx, actor.organizationId, input.assignedToId, actor);

  const updated = await tx.lead.update({
    where: {
      id_organizationId: { id, organizationId: actor.organizationId },
    },
    data: { assignedToId: input.assignedToId },
    include: { state: { select: { id: true, name: true } }, ...leadOptionInclude },
  });
  const reassigned = Boolean(current.assignedToId);
  await tx.leadAssignment.create({
    data: {
      organizationId: actor.organizationId,
      leadId: id,
      fromEmployeeId: current.assignedToId,
      toEmployeeId: input.assignedToId,
      assignedById: actor.userId,
      assignmentType: "MANUAL",
      reason: input.reason ?? null,
    },
  });
  await writeActivity(tx, actor, id, reassigned ? "REASSIGNED" : "ASSIGNED", {
    fromEmployeeId: current.assignedToId,
    toEmployeeId: input.assignedToId,
  });
  await writeAudit(
    tx,
    actor,
    reassigned ? "lead.reassigned" : "lead.assigned",
    id,
    {
      before: { assignedToId: current.assignedToId },
      after: { assignedToId: input.assignedToId },
      reason: input.reason ?? null,
    },
  );
  await createAssignedLeadFollowUpInTransaction(tx, actor, updated);
  return { lead: leadResponse(updated, actor.workspaceType), reassigned };
};

export const assignLead = (
  actor: RequestActor,
  id: string,
  input: AssignInput,
) =>
  tenantTransaction(actor.organizationId, (tx) =>
    assignLeadInTransaction(tx, actor, id, input),
  );

export const bulkAssignLeads = async (
  actor: RequestActor,
  input: BulkAssignInput,
) => {
  const succeeded: string[] = [];
  const failed: Array<{ id: string; code: string; message: string }> = [];
  for (const id of input.leadIds) {
    try {
      await tenantTransaction(actor.organizationId, (tx) =>
        assignLeadInTransaction(tx, actor, id, {
          assignedToId: input.assignedToId,
          reason: input.reason,
        }),
      );
      succeeded.push(id);
    } catch (error) {
      if (!(error instanceof LeadApiError)) throw error;
      failed.push({
        id,
        code: error.status === 404 ? "LEAD_NOT_FOUND" : error.code,
        message: error.status === 404 ? "Lead not found" : error.message,
      });
    }
  }
  return { succeeded, failed };
};

export const bulkUpdateLeadStatus = (
  actor: RequestActor,
  input: BulkStatusInput,
) =>
  tenantTransaction(actor.organizationId, async (tx) => {
    const scopeWhere = await leadScopeWhere(tx, actor);
    const succeeded: string[] = [];
    const failed: Array<{ id: string; code: string; message: string }> = [];
    // Refuses the whole change when the chosen option cannot be used.
    const chosenId = await chooseLeadOption(tx, actor, "lead-status", { rule: input.status, option: input.statusOption });
    for (const id of input.leadIds) {
      const current = await findVisibleLead(tx, actor, id, scopeWhere);
      if (!current) {
        failed.push({ id, code: "LEAD_NOT_FOUND", message: "Lead not found" });
        continue;
      }
      const updated = await tx.lead.update({
        where: {
          id_organizationId: { id, organizationId: actor.organizationId },
        },
        data: {
          lifecycleStatus: input.status,
          ...(input.statusOption === undefined ? clearedOption(current.lifecycleStatus, input.status) : { statusOptionId: chosenId }),
        },
        include: leadOptionInclude,
      });
      if (current.lifecycleStatus !== updated.lifecycleStatus || current.statusOptionId !== updated.statusOptionId)
        await writeActivity(tx, actor, id, "STATUS_CHANGED", statusChange(current, updated));
      await writeActivity(tx, actor, id, "UPDATED", {
        before: { name: current.name, status: current.lifecycleStatus },
        after: { name: updated.name, status: updated.lifecycleStatus },
      });
      await writeAudit(tx, actor, "lead.updated", id, {
        before: leadAuditSnapshot(current),
        after: leadAuditSnapshot(updated),
      });
      succeeded.push(id);
    }
    return { succeeded, failed };
  });

export const markLeadLost = (
  actor: RequestActor,
  id: string,
  input: LostInput,
) =>
  tenantTransaction(actor.organizationId, async (tx) => {
    const scopeWhere = await leadScopeWhere(tx, actor);
    const current = await findVisibleLead(tx, actor, id, scopeWhere);
    if (!current) throw notFound();
    if (current.lifecycleStatus === "LOST")
      throw new LeadApiError(
        409,
        "LEAD_ALREADY_LOST",
        "Lead is already marked as lost",
      );

    const lostAt = new Date();
    const updated = await tx.lead.update({
      where: {
        id_organizationId: { id, organizationId: actor.organizationId },
      },
      data: { lifecycleStatus: "LOST", statusOptionId: null, lostAt, lostReason: input.lostReason },
    });
    await writeActivity(tx, actor, id, "MARKED_LOST", {
      ...statusChange(current, { lifecycleStatus: "LOST" }),
      lostReason: input.lostReason,
    });
    await writeAudit(tx, actor, "lead.marked_lost", id, {
      before: {
        status: current.lifecycleStatus,
        lostAt: current.lostAt?.toISOString() ?? null,
      },
      after: {
        status: "LOST",
        lostAt: lostAt.toISOString(),
        lostReason: input.lostReason,
      },
    });
    const { lifecycleStatus, clashCount: _clashCount, lastClashAt: _lastClashAt, ...data } = updated;
    return { ...data, status: lifecycleStatus };
  });
