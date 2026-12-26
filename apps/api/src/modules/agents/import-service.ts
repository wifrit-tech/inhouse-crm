import { normalizeLeadEmail, normalizeLeadPhone } from "@crm/shared";
import type { Prisma as PrismaTypes } from "../../generated/prisma/client.js";
import { ApiError } from "../../lib/errors.js";
import { tenantPrisma, tenantTransaction } from "../../lib/prisma.js";
import { canManageAgentStudents, findAgentStudentIdentityMatches, classifyAgentStudentCsvMatches, resolveAgentStudentCsvReferences, mapAgentStudentCsvRowToInput, createAgentStudentInTransaction, agentStudentReferenceWhere, type AgentStudentMatch } from "./student-service.js";

export type AgentStudentCsvRow = { rowNumber: number; values: Record<string, string> };
export type AgentStudentCsvResult = { summary: { batchId: string; total: number; imported: number; review: number; invalid: number; failed: number } };

const safeRawValues = (values: Record<string, string>) => Object.fromEntries(Object.entries(values).map(([key, value]) => [key, value.slice(0, 4000)]));
const candidateIdentity = (values: Record<string, string>) => ({
  phone: normalizeLeadPhone(values.phone),
  email: normalizeLeadEmail(values.email),
});

export const classifyAgentStudentCsvMatch = classifyAgentStudentCsvMatches;

export const filterAgentStudentImportVisibility = (input: {
  organizationId: string; uploaderId: string; role: string; permissionScope?: string;
}) => ({ organizationId: input.organizationId, ...((input.role === "ADMISSION" && (!input.permissionScope || input.permissionScope === "NONE")) ? { uploadedById: input.uploaderId } : {}) });

const findIdentityMatches = async (tx: PrismaTypes.TransactionClient, organizationId: string, values: Record<string, string>) => {
  const identity = candidateIdentity(values);
  const [students, leads] = await Promise.all([
    tx.student.findMany({ where: { organizationId }, select: { id: true, fullName: true, phone: true, email: true, registrationId: true } }),
    tx.lead.findMany({ where: { organizationId, deletedAt: null }, select: { id: true, name: true, phone: true, normalizedPhone: true, email: true } }),
  ]);
  return findAgentStudentIdentityMatches({
    phone: values.phone ?? "", email: values.email,
    students: students.map((row) => ({ ...row, name: row.fullName })),
    leads: leads.map((row) => ({ id: row.id, name: row.name, phone: row.normalizedPhone || row.phone, email: row.email })),
  });
};

export const agentStudentIdentityLockKey = (organizationId: string, value: string) => `${organizationId}:${value}`;

export const createAgentStudentImport = async (input: {
  organizationId: string; actorUserId: string; actorRole: string; permissionScope?: string;
  sourceFileName: string; defaultAgentId: string; defaultAssigneeId: string; rows: AgentStudentCsvRow[];
  ipAddress?: string; userAgent?: string;
}): Promise<AgentStudentCsvResult> => {
  if (!canManageAgentStudents(input.actorRole, input.permissionScope) && (input.actorRole !== "ADMISSION" || input.defaultAssigneeId !== input.actorUserId))
    throw new ApiError(403, "FORBIDDEN", "Only an Agent manager or the uploading Admission employee can import Agent Students.");
  const tally = { imported: 0, review: 0, invalid: 0, failed: 0 };
  const batchId = await tenantTransaction(input.organizationId, async (tx) => {
    const agent = await tx.agent.findFirst({ where: { id: input.defaultAgentId, organizationId: input.organizationId, isActive: true }, select: { id: true } });
    if (!agent) throw new ApiError(400, "INVALID_AGENT", "Choose an active Agent from your organization.");
    const assignee = await tx.user.findFirst({ where: { id: input.defaultAssigneeId, organizationId: input.organizationId, role: "ADMISSION", status: "ACTIVE" }, select: { id: true } });
    if (!assignee) throw new ApiError(400, "INVALID_ASSIGNEE", "Choose an active Admission employee in your organization.");
    const batch = await tx.agentStudentImportBatch.create({ data: {
      organizationId: input.organizationId, sourceFileName: input.sourceFileName.slice(0, 255), status: "PROCESSING",
      totalRows: input.rows.length, uploadedById: input.actorUserId, defaultAgentId: agent.id, defaultAssigneeId: assignee.id,
    }, select: { id: true } });

    return batch.id;
  });
  for (const row of input.rows) {
    const rawValues = safeRawValues(row.values);
    const identity = candidateIdentity(rawValues);
    let rowStatus: "IMPORTED" | "REVIEW" | "INVALID" | "FAILED" = "FAILED";
    let errorText: string | null = null;
    try {
      rowStatus = await tenantTransaction(input.organizationId, async (tx) => {
        for (const key of [identity.phone, identity.email].filter((value): value is string => Boolean(value)).sort())
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${agentStudentIdentityLockKey(input.organizationId, key)}, 0))`;
        const refs = await resolveAgentStudentCsvReferences(tx, {
          organizationId: input.organizationId, agentId: rawValues.agent?.trim() || input.defaultAgentId,
          branchValue: rawValues.branch ?? "", stateValue: rawValues.state ?? "", countryValue: rawValues.country, collegeValue: rawValues.college,
        });
        const data = mapAgentStudentCsvRowToInput(rawValues, refs);
        const matches = await findIdentityMatches(tx, input.organizationId, rawValues);
        if (matches.length) {
          const rowRecord = await tx.agentStudentImportRow.create({ data: {
            organizationId: input.organizationId, batchId, rowNumber: row.rowNumber, rawValues: rawValues as PrismaTypes.InputJsonValue,
            normalizedPhone: identity.phone, normalizedEmail: identity.email, status: "REVIEW", agentId: refs.agentId,
          }, select: { id: true } });
          const type = classifyAgentStudentCsvMatches(matches);
          for (const match of matches) await tx.agentStudentDuplicateReview.create({ data: {
            organizationId: input.organizationId, rowId: rowRecord.id, matchedStudentId: match.type === "STUDENT" ? match.id : null,
            matchedLeadId: match.type === "LEAD" ? match.id : null, matchType: type,
          } });
          return "REVIEW";
        }
        const created = await createAgentStudentInTransaction(tx, {
          organizationId: input.organizationId, actorUserId: input.actorUserId, ipAddress: input.ipAddress, userAgent: input.userAgent,
          data: { ...data, assignedEmployeeId: input.defaultAssigneeId },
        });
        await tx.agentStudentImportRow.create({ data: {
          organizationId: input.organizationId, batchId, rowNumber: row.rowNumber, rawValues: rawValues as PrismaTypes.InputJsonValue,
          normalizedPhone: identity.phone, normalizedEmail: identity.email, status: "IMPORTED", createdStudentId: created.studentId, agentId: refs.agentId,
        } });
        return "IMPORTED";
      });
    } catch (error) {
      const message = error instanceof Error ? error.message : "Row could not be imported.";
      rowStatus = error instanceof ApiError && error.status >= 400 && error.status < 500 ? "INVALID" : "FAILED";
      errorText = message.slice(0, 2000);
      try {
        await tenantTransaction(input.organizationId, async (tx) => tx.agentStudentImportRow.create({ data: {
          organizationId: input.organizationId, batchId, rowNumber: row.rowNumber, rawValues: rawValues as PrismaTypes.InputJsonValue,
          normalizedPhone: identity.phone, normalizedEmail: identity.email, status: rowStatus, errorText,
        } }));
      } catch {
        rowStatus = "FAILED";
      }
    }
    tally[rowStatus === "IMPORTED" ? "imported" : rowStatus === "REVIEW" ? "review" : rowStatus === "INVALID" ? "invalid" : "failed"] += 1;
  }
  await tenantTransaction(input.organizationId, async (tx) => {
    await tx.agentStudentImportBatch.update({ where: { id: batchId, organizationId: input.organizationId }, data: {
      importedCount: tally.imported, reviewCount: tally.review, invalidCount: tally.invalid, failedCount: tally.failed,
      status: tally.invalid || tally.failed ? "COMPLETED_WITH_ERRORS" : "COMPLETED",
    } });
    await tx.auditLog.create({ data: {
      organizationId: input.organizationId, actorUserId: input.actorUserId, action: "admission.agent_student_csv_imported",
      recordType: "AgentStudentImportBatch", recordId: batchId,
      metadata: { total: input.rows.length, ...tally }, ipAddress: input.ipAddress, userAgent: input.userAgent,
    } });
  });
  return { summary: { batchId, total: input.rows.length, ...tally } };
};

export const listAgentStudentImportBatches = async (input: { organizationId: string; userId: string; role: string; permissionScope?: string; page: number; pageSize: number }) => {
  const where = filterAgentStudentImportVisibility({ organizationId: input.organizationId, uploaderId: input.userId, role: input.role, permissionScope: input.permissionScope });
  const [batches, total] = await Promise.all([
    tenantPrisma.agentStudentImportBatch.findMany({ where, orderBy: { createdAt: "desc" }, skip: (input.page - 1) * input.pageSize, take: input.pageSize }),
    tenantPrisma.agentStudentImportBatch.count({ where }),
  ]);
  return { batches, pagination: { page: input.page, pageSize: input.pageSize, total, totalPages: Math.ceil(total / input.pageSize) } };
};

export const getAgentStudentImportBatch = async (input: { organizationId: string; batchId: string; userId: string; role: string; permissionScope?: string }) => {
  const batch = await tenantPrisma.agentStudentImportBatch.findFirst({ where: { id: input.batchId, ...filterAgentStudentImportVisibility({ organizationId: input.organizationId, uploaderId: input.userId, role: input.role, permissionScope: input.permissionScope }) }, include: { rows: { orderBy: { rowNumber: "asc" } } } });
  if (!batch) throw new ApiError(404, "NOT_FOUND", "Import batch not found.");
  return batch;
};

/**
 * Rows an Admission employee without agents:manage must leave to a manager. They may resolve a row
 * only when every pending match is a student already assigned to them.
 */
const rowsNeedingManager = async (client: Pick<PrismaTypes.TransactionClient, "agentStudentDuplicateReview">, input: { organizationId: string; userId: string; rowIds: string[] }) => {
  const pending = await client.agentStudentDuplicateReview.findMany({
    where: { organizationId: input.organizationId, rowId: { in: input.rowIds }, status: "PENDING" },
    select: { rowId: true, matchedStudent: { select: { agentAdmissionAssigneeId: true } }, row: { select: { batch: { select: { defaultAssigneeId: true } } } } },
  });
  return new Set(pending.filter((review) => review.matchedStudent?.agentAdmissionAssigneeId !== input.userId || review.row.batch.defaultAssigneeId !== input.userId).map((review) => review.rowId));
};

const assertRowResolvable = async (tx: PrismaTypes.TransactionClient, input: { organizationId: string; userId: string; rowId: string }) => {
  if ((await rowsNeedingManager(tx, { organizationId: input.organizationId, userId: input.userId, rowIds: [input.rowId] })).size)
    throw new ApiError(403, "MANAGER_REQUIRED", "You can resolve only duplicates of students assigned to you. This one stays pending for your organization admin or an Agent manager.");
};

export const listAgentStudentDuplicateReviews = async (input: { organizationId: string; userId: string; role: string; permissionScope?: string; page: number; pageSize: number }) => {
  const canManage = canManageAgentStudents(input.role, input.permissionScope);
  const where = { organizationId: input.organizationId, status: "PENDING" as const,
    ...(!canManage ? { row: { batch: { uploadedById: input.userId } } } : {}),
  };
  const reviews = await tenantPrisma.agentStudentDuplicateReview.findMany({ where, include: { row: { include: { batch: true } }, matchedStudent: { select: { id: true, fullName: true, phone: true, email: true, registrationId: true, agentId: true } }, matchedLead: { select: { id: true, name: true, phone: true, email: true } } }, orderBy: { createdAt: "asc" }, skip: (input.page - 1) * input.pageSize, take: input.pageSize });
  if (canManage) return reviews.map((review) => ({ ...review, canResolve: true }));
  const needsManager = await rowsNeedingManager(tenantPrisma as unknown as PrismaTypes.TransactionClient, { organizationId: input.organizationId, userId: input.userId, rowIds: reviews.map(({ rowId }) => rowId) });
  // The matched record may belong to someone else, so show only enough to recognize it.
  return reviews.map((review) => ({
    ...review,
    canResolve: !needsManager.has(review.rowId),
    matchedStudent: review.matchedStudent && { id: review.matchedStudent.id, fullName: review.matchedStudent.fullName, registrationId: review.matchedStudent.registrationId },
    matchedLead: review.matchedLead && { id: review.matchedLead.id, name: review.matchedLead.name },
  }));
};

export const attachAgentStudentDuplicateReview = (input: { organizationId: string; reviewId: string; actorUserId: string; ownStudentsOnly: boolean; ipAddress?: string; userAgent?: string }) => tenantTransaction(input.organizationId, async (tx) => {
  const review = await tx.agentStudentDuplicateReview.findFirst({ where: { id: input.reviewId, organizationId: input.organizationId, status: "PENDING" }, include: { row: { include: { batch: true } }, matchedStudent: { select: { id: true, phone: true, email: true, agentId: true, agentAdmissionAssigneeId: true, agentAssignmentCancelledAt: true } } } });
  if (!review) throw new ApiError(404, "NOT_FOUND", "Pending duplicate review not found.");
  if (input.ownStudentsOnly) await assertRowResolvable(tx, { organizationId: input.organizationId, userId: input.actorUserId, rowId: review.rowId });
  const claimed = await tx.agentStudentDuplicateReview.updateMany({ where: { id: review.id, organizationId: input.organizationId, status: "PENDING" }, data: { status: "ATTACHED", resolvedById: input.actorUserId, resolvedAt: new Date() } });
  if (claimed.count !== 1) throw new ApiError(409, "REVIEW_ALREADY_RESOLVED", "This duplicate review has already been resolved.");
  if (!review.matchedStudent) throw new ApiError(409, "LEAD_MATCH_REQUIRES_DECISION", "This row matches a Lead only. No Student was created; choose a future Lead handling policy before attaching it.");
  const values = review.row.rawValues as Record<string, string>;
  for (const key of [normalizeLeadPhone(values.phone), normalizeLeadEmail(values.email)].filter((value): value is string => Boolean(value)).sort())
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${agentStudentIdentityLockKey(input.organizationId, key)}, 0))`;
  const currentMatches = await findIdentityMatches(tx, input.organizationId, values);
  if (!currentMatches.some((match) => match.type === "STUDENT" && match.id === review.matchedStudentId))
    throw new ApiError(409, "MATCH_CHANGED", "The identity match changed. Return this row to manual review.");
  const refs = await resolveAgentStudentCsvReferences(tx, { organizationId: input.organizationId, agentId: review.row.agentId ?? review.row.batch.defaultAgentId, branchValue: values.branch ?? "", stateValue: values.state ?? "", countryValue: values.country, collegeValue: values.college });
  const assignee = await tx.user.findFirst({ where: agentStudentReferenceWhere.assignee(input.organizationId, review.row.batch.defaultAssigneeId), select: { id: true } });
  if (!assignee) throw new ApiError(409, "ASSIGNEE_NO_LONGER_ACTIVE", "The import assignee is no longer an active Admission employee. Reassign through the Agent Student workflow before attaching.");
  if (review.matchedStudent.agentId && review.matchedStudent.agentAssignmentCancelledAt === null)
    throw new ApiError(409, "STUDENT_HAS_AGENT", "This Student already has an active Agent assignment.");
  await tx.student.update({ where: { id: review.matchedStudent.id, organizationId: input.organizationId }, data: {
    agentId: refs.agentId, agentAdmissionAssigneeId: review.row.batch.defaultAssigneeId,
    agentHandledBySnapshot: (await tx.agent.findFirst({ where: { id: refs.agentId, organizationId: input.organizationId }, select: { handledBy: true } }))!.handledBy,
    agentCountryIdSnapshot: refs.countryId, agentCollegeIdSnapshot: refs.collegeId,
  } });
  const updated = await tx.agentStudentDuplicateReview.findFirst({ where: { id: review.id, organizationId: input.organizationId }, select: { id: true, status: true, resolvedAt: true } });
  await tx.agentStudentDuplicateReview.updateMany({ where: { rowId: review.rowId, organizationId: input.organizationId, status: "PENDING", id: { not: review.id } }, data: { status: "REJECTED", resolvedById: input.actorUserId, resolvedAt: new Date() } });
  await tx.agentStudentImportRow.update({ where: { id: review.rowId, organizationId: input.organizationId }, data: { status: "IMPORTED", createdStudentId: review.matchedStudent.id } });
  await tx.auditLog.create({ data: { organizationId: input.organizationId, actorUserId: input.actorUserId, action: "admission.agent_student_duplicate_attached", recordType: "Student", recordId: review.matchedStudent.id, metadata: { reviewId: review.id, agentId: refs.agentId, previousAssigneeId: review.matchedStudent.agentAdmissionAssigneeId, newAssigneeId: review.row.batch.defaultAssigneeId }, ipAddress: input.ipAddress, userAgent: input.userAgent } });
  return updated;
});

export const rejectAgentStudentDuplicateReview = (input: { organizationId: string; reviewId: string; actorUserId: string; ownStudentsOnly: boolean }) => tenantTransaction(input.organizationId, async (tx) => {
  const review = await tx.agentStudentDuplicateReview.findFirst({ where: { id: input.reviewId, organizationId: input.organizationId, status: "PENDING" }, include: { row: { include: { batch: true } } } });
  if (!review) throw new ApiError(404, "NOT_FOUND", "Pending duplicate review not found.");
  if (input.ownStudentsOnly) await assertRowResolvable(tx, { organizationId: input.organizationId, userId: input.actorUserId, rowId: review.rowId });
  const resolvedAt = new Date();
  await tx.agentStudentDuplicateReview.updateMany({ where: { rowId: review.rowId, organizationId: input.organizationId, status: "PENDING" }, data: { status: "REJECTED", resolvedById: input.actorUserId, resolvedAt } });
  const updated = { id: review.id, status: "REJECTED" as const, resolvedAt };
  await tx.auditLog.create({ data: { organizationId: input.organizationId, actorUserId: input.actorUserId, action: "admission.agent_student_duplicate_rejected", recordType: "AgentStudentDuplicateReview", recordId: review.id } });
  return updated;
});
