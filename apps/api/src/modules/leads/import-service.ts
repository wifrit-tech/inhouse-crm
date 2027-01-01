import { createHash, randomBytes, randomUUID } from "node:crypto";
import {
  createCrmLeadSchema,
  createInternalImportLeadSchema,
  DROPDOWNS,
  LEAD_STATUS_VALUES,
  LEAD_PURPOSE_VALUES,
  LEAD_IMPORT_MANDATORY_FIELDS,
  LEAD_IMPORT_TARGET_FIELDS,
  leadImportDraftOptionsSchema,
  leadImportDynamicConfigSchema,
  leadImportOptionsSchema,
  normalizeLeadEmail,
  normalizeLeadPhone,
  updateLeadSchema,
  type LeadImportDynamicConfig,
  type LeadImportTargetField,
} from "@crm/shared";
import {
  Prisma,
  SyncStatus,
  PaymentStage,
  type Prisma as PrismaTypes,
} from "../../generated/prisma/client.js";
import type { LeadSourceKind } from "../../generated/prisma/enums.js";
import { tenantTransaction } from "../../lib/prisma.js";
import { ApiError } from "../../lib/errors.js";
import { RESTRICTED_DOCUMENT_TYPES } from "@crm/shared";
import { canViewHivReports } from "../documents/access.js";
import { documentLocked, findRejected, isDoubleUpload, recordUpload, startVerification } from "../documents/history.js";
import {
  createLeadInTransaction,
  findLeadDuplicateIds,
  findVisibleLead,
  isDuplicateLeadError,
  leadScopeWhere,
  permissionScope,
  studentOwnDataWhere,
  type RequestActor,
} from "./service.js";
import { CLASH_MESSAGE, isClashWorkspace, logClashFailure, recordLeadClash } from "./clash-service.js";
import { LeadApiError } from "./http.js";
import { leadSourceKind } from "./lead-options.js";
import { importRowValue, normalizeImportHeader, safeImportRowCopy, type DynamicImportHeader, type ParsedLeadImportRow } from "./import-csv.js";
import { readLegacyStudentDocumentForImport } from "../student/upload.js";
import {
  destroyCloudinaryStudentDocument,
  uploadStudentDocumentToCloudinary,
  type CloudinaryDocumentMetadata,
} from "../student/cloudinary-storage.js";

export const importOptionsSchema = leadImportOptionsSchema;
export type LeadImportOptions = ReturnType<typeof importOptionsSchema.parse>;

export const LEAD_IMPORT_DRAFT_TTL_MS = 24 * 60 * 60 * 1000;
const autoAssignToInternalCounsellor = async (
  tx: Prisma.TransactionClient,
  actor: RequestActor,
) => {
  if (actor.workspaceType !== "INTERNAL") return false;
  const user = await tx.user.findFirst({
    where: { id: actor.userId, organizationId: actor.organizationId, status: "ACTIVE" },
    select: { role: true },
  });
  return user?.role === "COUNSELLOR";
};
export const DYNAMIC_IMPORT_MODE = "dynamic" as const;

type DynamicReferenceRecord = {
  id: string;
  isActive: boolean;
};

type DynamicReferences = {
  sources: Array<DynamicReferenceRecord & { organizationId: string; code: string; name: string; worksLike?: LeadSourceKind | null }>;
  states: Array<DynamicReferenceRecord & { name: string; countryId: string }>;
  branches: Array<DynamicReferenceRecord & { branchName: string; stateId: string; branchNumber: number }>;
  statuses: Array<DynamicReferenceRecord & { id: string; name: string; code: string; isClosed: boolean }>;
  youTubers: Array<DynamicReferenceRecord & { name: string }>;
};

type DynamicOptions = LeadImportDynamicConfig;
type ImportRuntimeOptions = LeadImportOptions | DynamicOptions;

const dynamicValueKeys: Record<LeadImportTargetField, string> = {
  phone: "phone",
  name: "name",
  email: "email",
  course: "course",
  campaign: "campaign",
  parentName: "parentname",
  dateOfBirth: "dateofbirth",
  gender: "gender",
  neetScore: "neetscore",
  hsScore: "hsscore",
  hsPassYear: "hspassyear",
  address: "address",
  alternatePhone: "alternatephone",
  enquiryDate: "enquirydate",
  state: "state",
  source: "source",
  branch: "branch",
  areaName: "areaname",
  pincode: "pincode",
  status: "status",
  youTuber: "youtuber",
  owner: "owner",
  assignedTo: "assignedto",
  nextFollowUpAt: "nextfollowupat",
};

const forbiddenDynamicHeaders = new Set([
  "purpose", "purposenote", "priority", "lifecycle", "lifecyclestatus",
  "statusenum", "sourceenum", "sourcekind", "source type", "sourcetype",
]);

const toDynamicStoredRow = (row: {
  rowNumber: number;
  values: Record<string, string>;
}): StoredRow => ({
  rowNumber: row.rowNumber,
  values: row.values,
  duplicateKeys: csvDuplicateKeys(row.values),
  warnings: [],
});

const isDynamicOptions = (
  options: ImportRuntimeOptions,
): options is DynamicOptions =>
  "mapping" in options && "phoneValidation" in options;

type StoredRow = {
  rowNumber: number;
  values: Record<string, string>;
  duplicateKeys: string[];
  warnings: string[];
};

type ImportReferences = {
  sources: Array<{ id: string; organizationId: string; code: string; name: string; isActive: boolean; worksLike?: LeadSourceKind | null }>;
  states: Array<{ id: string; name: string; countryId: string; isActive: boolean }>;
  branches: Array<{ id: string; branchName: string; stateId: string; isActive: boolean }>;
};

const normalizeReferenceName = (value: string) => value.trim().replace(/\s+/g, " ").toLocaleLowerCase();
const isImportFieldEmpty = (value: unknown) =>
  value === null || value === undefined || (typeof value === "string" && !value.trim());
export const resolveImportReference = <T extends { id: string; isActive: boolean }>(input: {
  kind: string;
  name?: string;
  id?: string;
  records: T[];
  getName: (record: T) => string;
  stateId?: string;
  getStateId?: (record: T) => string | undefined;
}) => {
  const nameValue = input.name?.trim() ?? "";
  const explicitId = input.id?.trim() ?? "";
  const idValue = explicitId || nameValue;
  if (!nameValue && !idValue) throw new ImportRowError("ROW_VALIDATION_FAILED", `${input.kind} is empty`, input.kind);
  const byId = idValue ? input.records.find((record) => record.id === idValue) : undefined;
  const matches = nameValue && (explicitId || !byId) ? input.records.filter((record) => normalizeReferenceName(input.getName(record)) === normalizeReferenceName(nameValue)) : [];
  if (explicitId && !byId) throw new ImportRowError("ROW_VALIDATION_FAILED", `${input.kind} ID '${explicitId}' does not exist in this account`, `${input.kind} Id`);
  if (matches.length > 1) throw new ImportRowError("ROW_VALIDATION_FAILED", `${input.kind} '${nameValue}' is ambiguous`, input.kind);
  const byName = matches[0];
  if (explicitId && byId && byName && byId.id !== byName.id) throw new ImportRowError("ROW_VALIDATION_FAILED", `${input.kind} '${nameValue}' does not match ID '${idValue}'`, input.kind);
  const record = byId ?? byName;
  if (!record) throw new ImportRowError("ROW_VALIDATION_FAILED", `${input.kind} '${nameValue || idValue}' does not exist in this account`, input.kind);
  if (!record.isActive) throw new ImportRowError("ROW_VALIDATION_FAILED", `${input.kind} '${nameValue || idValue}' exists but is inactive`, input.kind);
  if (input.stateId && input.getStateId && input.getStateId(record) !== input.stateId) throw new ImportRowError("ROW_VALIDATION_FAILED", `Branch '${nameValue || idValue}' does not belong to State '${input.stateId}'`, input.kind);
  return record;
};

class ImportRowError extends Error {
  constructor(
    public readonly code: string,
    message: string,
    public readonly field = "row",
    public readonly rowStatus: "FAILED" | "IGNORED" = "FAILED",
    public readonly column = field,
  ) {
    super(message);
  }
}

const MAX_SOURCE_OPTIONS_IN_ERROR = 10;
const normalizeSourceValue = (value: string) => normalizeReferenceName(value);

const sourceAllowedValues = (
  records: Array<{ id: string; code: string; name: string }>,
) => {
  const labels = records.map(({ name, code, id }) => `${name} (code: ${code}, id: ${id})`);
  const visible = labels.slice(0, MAX_SOURCE_OPTIONS_IN_ERROR);
  if (labels.length > visible.length)
    visible.push(`and ${labels.length - visible.length} more`);
  return visible.length ? visible.join("; ") : "none configured";
};

export const buildNewImportAttribution = (
  sourceId: string | null | undefined,
  campaign: string | null | undefined,
) => ({ sourceId, campaign });

export const resolveImportLeadSource = (
  value: string | undefined,
  rowNumber: number,
  organizationId: string,
  records: Array<{
    id: string;
    organizationId: string;
    code: string;
    name: string;
    isActive: boolean;
    worksLike?: LeadSourceKind | null;
  }>,
) => {
  const raw = value?.trim() ?? "";
  const allowed = records
    .filter((record) => record.organizationId === organizationId && record.isActive)
    .sort((left, right) => left.name.localeCompare(right.name));
  const allowedText = sourceAllowedValues(allowed);
  const fail = (reason: string, code: string): never => {
    throw new ImportRowError(
      code,
      `Lead Source value '${raw}' ${reason} (row ${rowNumber}). Allowed values: ${allowedText}`,
      "source",
      "FAILED",
      "Lead Source",
    );
  };
  if (!raw) fail("is empty", "LEAD_SOURCE_REQUIRED");

  const levels = [
    { label: "ID", getValue: (record: (typeof allowed)[number]) => record.id },
    { label: "code", getValue: (record: (typeof allowed)[number]) => record.code },
    { label: "name", getValue: (record: (typeof allowed)[number]) => record.name },
    // Files made before a built-in source was renamed keep working.
    { label: "original name", getValue: (record: (typeof allowed)[number]) => (DROPDOWNS["lead-source"].options as Record<string, string>)[record.code] ?? "" },
  ];
  for (const level of levels) {
    const matches = allowed.filter(
      (record) => normalizeSourceValue(level.getValue(record)) === normalizeSourceValue(raw),
    );
    if (matches.length > 1)
      fail(`matches multiple sources by ${level.label}`, "LEAD_SOURCE_AMBIGUOUS");
    if (matches.length === 1) return matches[0];
  }
  return fail("was not found", "LEAD_SOURCE_NOT_FOUND");
};

export const normalizeImportPhone = (value?: string | null) => {
  const normalized = normalizeLeadPhone(value);
  return normalized && /^91\d{10}$/.test(normalized) ? normalized : null;
};
export const csvDuplicateKeys = (values: Record<string, string>) => {
  const phoneValue = normalizeImportPhone(values.phone ?? values.phonenumber);
  const emailValue = normalizeLeadEmail(values.email);
  return [
    ...(phoneValue
      ? [`phone:${createHash("sha256").update(phoneValue).digest("hex")}`]
      : []),
    ...(emailValue
      ? [`email:${createHash("sha256").update(emailValue).digest("hex")}`]
      : []),
  ];
};

const parseStoredRow = (
  payload: PrismaTypes.JsonValue,
  fallbackRowNumber: number,
): StoredRow => {
  const value =
    payload && typeof payload === "object" && !Array.isArray(payload)
      ? (payload as Record<string, PrismaTypes.JsonValue>)
      : {};
  const rawValues =
    value.values &&
    typeof value.values === "object" &&
    !Array.isArray(value.values)
      ? (value.values as Record<string, PrismaTypes.JsonValue>)
      : {};
  const values = Object.fromEntries(
    Object.entries(rawValues).map(([key, item]) => [
      key,
      typeof item === "string" ? item : "",
    ]),
  );
  const duplicateKeys = Array.isArray(value.duplicateKeys)
    ? value.duplicateKeys.filter(
        (item): item is string => typeof item === "string",
      )
    : csvDuplicateKeys(values);
  return {
    rowNumber:
      typeof value.rowNumber === "number" ? value.rowNumber : fallbackRowNumber,
    values,
    duplicateKeys,
    warnings: Array.isArray(value.warnings) ? value.warnings.filter((item): item is string => typeof item === "string") : [],
  };
};

const rowPayload = (row: StoredRow, sanitize = false) =>
  ({
    rowNumber: row.rowNumber,
    values: sanitize ? safeImportRowCopy(row.values) : row.values,
    duplicateKeys: row.duplicateKeys,
    warnings: row.warnings,
  }) as PrismaTypes.InputJsonValue;

export const queueLeadImport = async (input: {
  actor: RequestActor;
  sourceFileName: string;
  fileHash?: string;
  parsedRows: ParsedLeadImportRow[];
  headers: string[];
  warnings: string[];
  options: LeadImportOptions;
}) =>
  tenantTransaction(input.actor.organizationId, async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${input.actor.organizationId}, 0))`;
    const createScope = await permissionScope(tx, input.actor, "leads:create");
    const importScope = await permissionScope(tx, input.actor, "leads:import");
    const updateScope = await permissionScope(tx, input.actor, "leads:update");
    if (importScope === "NONE")
      throw new LeadApiError(
        403,
        "FORBIDDEN",
        "Lead import permission is required",
      );
    if (createScope === "NONE")
      throw new LeadApiError(
        403,
        "FORBIDDEN",
        "Lead creation permission is required for imports",
      );
    if (input.options.duplicateMode === "UPDATE" && updateScope === "NONE")
      throw new LeadApiError(
        403,
        "FORBIDDEN",
        "Lead update permission is required for UPDATE imports",
      );
    if (input.options.defaultAssignedToId) {
      const assignee = await tx.user.findFirst({
        where: {
          id: input.options.defaultAssignedToId,
          organizationId: input.actor.organizationId,
          status: "ACTIVE",
        },
        select: { id: true },
      });
      if (!assignee)
        throw new LeadApiError(
          400,
          "INVALID_ASSIGNEE",
          "Default assignee must be an active employee in this organization",
        );
    }
    const active = await tx.leadImportJob.findFirst({
      where: {
        organizationId: input.actor.organizationId,
        status: { in: ["QUEUED", "PROCESSING"] },
      },
      select: { id: true },
    });
    if (active)
      throw new LeadApiError(
        409,
        "IMPORT_ALREADY_RUNNING",
        "An import is already running for your organization",
      );

    const storedOptions = {
      ...input.options,
      headers: input.headers,
      warnings: input.warnings,
    } as PrismaTypes.InputJsonValue;
    const job = await tx.leadImportJob.create({
      data: {
        organizationId: input.actor.organizationId,
        createdBy: input.actor.userId,
        sourceFileName: input.sourceFileName.slice(0, 255),
        ...(isClashWorkspace(input.actor.workspaceType) ? { fileHash: input.fileHash } : {}),
        status: "QUEUED",
        totalRows: input.parsedRows.length,
        options: storedOptions,
        rows: {
          create: input.parsedRows.map((row) => {
            const sanitizedRow: StoredRow = {
              ...row,
              values: row.values,
              duplicateKeys: csvDuplicateKeys(row.values),
              warnings: [],
            };
            return {
              rowNumber: row.rowNumber,
              payload: rowPayload(sanitizedRow),
              status: "PENDING",
            };
          }),
        },
      },
      select: { id: true, status: true, totalRows: true },
    });
    return {
      jobId: job.id,
      status: job.status,
      totalRows: job.totalRows,
      warnings: input.warnings,
    };
  });

const dynamicHeaderTargets: Record<string, LeadImportTargetField> = {
  phone: "phone",
  phonenumber: "phone",
  name: "name",
  fullname: "name",
  email: "email",
  course: "course",
  campaign: "campaign",
  parentname: "parentName",
  dateofbirth: "dateOfBirth",
  gender: "gender",
  neetscore: "neetScore",
  hsscore: "hsScore",
  hspassyear: "hsPassYear",
  address: "address",
  alternatephone: "alternatePhone",
  alternativeno: "alternatePhone",
  enquirydate: "enquiryDate",
  state: "state",
  source: "source",
  leadsource: "source",
  branch: "branch",
  status: "status",
  youtuber: "youTuber",
  owner: "owner",
  assignedto: "assignedTo",
  nextfollowupat: "nextFollowUpAt",
};

const suggestDynamicMapping = (headers: DynamicImportHeader[]) => {
  const mapping: Partial<Record<LeadImportTargetField, { column: number; match: "id" | "name" }>> = {};
  for (const header of headers) {
    const target = dynamicHeaderTargets[normalizeImportHeader(header.label)];
    if (target && !mapping[target])
      mapping[target] = { column: header.index, match: "name" };
  }
  return mapping;
};

export const loadDynamicReferences = async (
  tx: PrismaTypes.TransactionClient,
  actor: RequestActor,
): Promise<DynamicReferences> => {
  const [sources, states, branches, statuses, youTubers] = await Promise.all([
    tx.leadSource.findMany({
      where: { organizationId: actor.organizationId, isActive: true },
      orderBy: { name: "asc" },
      select: { id: true, organizationId: true, code: true, name: true, worksLike: true },
    }),
    tx.state.findMany({
      where: { isActive: true },
      orderBy: { name: "asc" },
      select: { id: true, name: true, countryId: true },
    }),
    tx.branch.findMany({
      where: { organizationId: actor.organizationId, isActive: true },
      orderBy: { branchName: "asc" },
      select: { id: true, branchName: true, stateId: true, branchNumber: true },
    }),
    tx.leadStatus.findMany({
      where: { organizationId: actor.organizationId },
      orderBy: [{ sortOrder: "asc" }, { name: "asc" }],
      select: { id: true, name: true, code: true, isClosed: true },
    }),
    tx.youTuber.findMany({
      where: { organizationId: actor.organizationId, isActive: true },
      orderBy: { name: "asc" },
      select: { id: true, name: true },
    }),
  ]);
  return {
    sources: sources.map((record) => ({ ...record, isActive: true })),
    states: states.map((record) => ({ ...record, isActive: true })),
    branches: branches.map((record) => ({
      id: record.id,
      branchName: record.branchName,
      stateId: record.stateId,
      branchNumber: record.branchNumber,
      isActive: true,
    })),
    statuses: statuses.map((record) => ({ ...record, isActive: true })),
    youTubers: youTubers.map((record) => ({ ...record, isActive: true })),
  };
};

const dynamicReferenceOptions = async (
  tx: PrismaTypes.TransactionClient,
  actor: RequestActor,
) => {
  const references = await loadDynamicReferences(tx, actor);
  const permittedBranchIds =
    actor.scope === "ALL"
      ? null
      : new Set(
          (
            await tx.branchUser.findMany({
              where: { organizationId: actor.organizationId, userId: actor.userId },
              select: { branchId: true },
            })
          ).map((item) => item.branchId),
        );
  const permittedBranches = permittedBranchIds
    ? references.branches.filter((branch) => permittedBranchIds.has(branch.id))
    : references.branches;
  return {
    sources: references.sources.map(({ id, name }) => ({ id, name })),
    states: references.states.map(({ id, name }) => ({ id, name })),
    branches: permittedBranches.map(({ id, branchName, stateId }) => ({ id, name: branchName, stateId })),
    statuses: references.statuses.map(({ id, name }) => ({ id, name })),
    youTubers: references.youTubers.map(({ id, name }) => ({ id, name })),
  };
};

const jsonOptions = (options: Record<string, unknown>) =>
  Object.fromEntries(
    Object.entries(options).filter(([, value]) => value !== undefined),
  ) as PrismaTypes.InputJsonValue;

export const cleanupStaleLeadImportDrafts = (organizationId: string) =>
  tenantTransaction(organizationId, async (tx) => {
    await tx.leadImportRow.deleteMany({
      where: {
        job: { organizationId, status: "PENDING" },
      },
    });
    await tx.leadImportJob.deleteMany({
      where: {
        organizationId,
        status: "PENDING",
        createdAt: { lt: new Date(Date.now() - LEAD_IMPORT_DRAFT_TTL_MS) },
      },
    });
  });

export const createDynamicLeadImportDraft = async (input: {
  actor: RequestActor;
  sourceFileName: string;
  fileHash?: string;
  headers: DynamicImportHeader[];
  rows: ParsedLeadImportRow[];
  warnings: string[];
}) =>
  tenantTransaction(input.actor.organizationId, async (tx) => {
    const importScope = await permissionScope(tx, input.actor, "leads:import");
    const createScope = await permissionScope(tx, input.actor, "leads:create");
    if (importScope === "NONE")
      throw new LeadApiError(403, "FORBIDDEN", "Lead import permission is required");
    if (createScope === "NONE")
      throw new LeadApiError(403, "FORBIDDEN", "Lead creation permission is required for imports");

    await cleanupStaleLeadImportDrafts(input.actor.organizationId);

    const options = {
      schemaVersion: 2,
      mode: DYNAMIC_IMPORT_MODE,
      stage: "draft",
      headers: input.headers,
      rows: input.rows,
      mapping: null,
      requiredFields: [...LEAD_IMPORT_MANDATORY_FIELDS],
      phoneValidation: "INDIAN_STANDARD",
      duplicateMode: "SKIP",
      dryRun: false,
      warnings: input.warnings,
    };
    const job = await tx.leadImportJob.create({
      data: {
        organizationId: input.actor.organizationId,
        createdBy: input.actor.userId,
        sourceFileName: input.sourceFileName.slice(0, 255),
        ...(isClashWorkspace(input.actor.workspaceType) ? { fileHash: input.fileHash } : {}),
        status: "PENDING",
        totalRows: input.rows.length,
        options: jsonOptions(options),
      },
      select: { id: true, status: true, totalRows: true },
    });
    return {
      jobId: job.id,
      status: job.status,
      totalRows: job.totalRows,
      headers: input.headers,
      suggestedMapping: suggestDynamicMapping(input.headers),
      referenceOptions: await dynamicReferenceOptions(tx, input.actor),
      defaults: {
        requiredFields: [...LEAD_IMPORT_MANDATORY_FIELDS],
        phoneValidation: "INDIAN_STANDARD",
        duplicateMode: "SKIP",
        dryRun: false,
      },
      warnings: input.warnings,
    };
  });

const findJobOwnerFilter = async (
  tx: PrismaTypes.TransactionClient,
  actor: RequestActor,
) => {
  const scope = await permissionScope(tx, actor, "leads:import");
  if (scope === "NONE")
    throw new LeadApiError(
      403,
      "FORBIDDEN",
      "You do not have permission to access import jobs",
    );
  return scope === "ALL" ? {} : { createdBy: actor.userId };
};

const importJobView = (job: {
  id: string;
  sourceFileName: string;
  status: string;
  totalRows: number;
  createdCount: number;
  updatedCount: number;
  skippedCount: number;
  clashedCount: number;
  failedCount: number;
  createdAt: Date;
  startedAt: Date | null;
  finishedAt: Date | null;
  options: PrismaTypes.JsonValue;
}, workspaceType: string | null) => {
  const options =
    job.options &&
    typeof job.options === "object" &&
    !Array.isArray(job.options)
      ? (job.options as Record<string, PrismaTypes.JsonValue>)
      : {};
  const isDryRun = options.dryRun === true;
  const isFinished = ["COMPLETED", "COMPLETED_WITH_ERRORS"].includes(
    job.status,
  );
  return {
    id: job.id,
    sourceFileName: job.sourceFileName,
    status: job.status,
    totalRows: job.totalRows,
    created: job.createdCount,
      updated: job.updatedCount,
    imported: isDryRun ? 0 : job.createdCount + job.updatedCount,
    total: job.totalRows,
    ...(isDryRun
      ? {
          validated: isFinished
            ? Math.max(0, job.totalRows - job.skippedCount - job.failedCount)
            : null,
        }
      : {}),
    skipped: job.skippedCount,
    // Part of skipped: rows whose lead already existed. The rest are repeats inside the file.
    ...(isClashWorkspace(workspaceType) ? { clashed: job.clashedCount } : {}),
    failed: job.failedCount,
    createdAt: job.createdAt,
    startedAt: job.startedAt,
    finishedAt: job.finishedAt,
    warnings: Array.isArray(options.warnings) ? options.warnings : [],
  };
};

const jobSelect = {
  id: true,
  sourceFileName: true,
  status: true,
  totalRows: true,
  createdCount: true,
  updatedCount: true,
  skippedCount: true,
  clashedCount: true,
  failedCount: true,
  createdAt: true,
  startedAt: true,
  finishedAt: true,
  options: true,
} as const;

export const listLeadImportJobs = (
  actor: RequestActor,
  page: number,
  limit: number,
) =>
  tenantTransaction(actor.organizationId, async (tx) => {
    const ownerFilter = await findJobOwnerFilter(tx, actor);
    const where = { organizationId: actor.organizationId, ...ownerFilter };
    const [jobs, total] = await Promise.all([
      tx.leadImportJob.findMany({
        where,
        orderBy: { createdAt: "desc" },
        skip: (page - 1) * limit,
        take: limit,
        select: jobSelect,
      }),
      tx.leadImportJob.count({ where }),
    ]);
    return { items: jobs.map((job) => importJobView(job, actor.workspaceType)), total, page, limit };
  });

const visibleJob = async (
  tx: PrismaTypes.TransactionClient,
  actor: RequestActor,
  jobId: string,
) => {
  const ownerFilter = await findJobOwnerFilter(tx, actor);
  const job = await tx.leadImportJob.findFirst({
    where: { id: jobId, organizationId: actor.organizationId, ...ownerFilter },
    select: { ...jobSelect, createdBy: true, options: true },
  });
  if (!job)
    throw new LeadApiError(404, "IMPORT_JOB_NOT_FOUND", "Import job not found");
  return job;
};

const parseDynamicDraftOptions = (value: PrismaTypes.JsonValue) =>
  leadImportDraftOptionsSchema.parse(value);

const visibleDynamicDraft = async (
  tx: PrismaTypes.TransactionClient,
  actor: RequestActor,
  jobId: string,
) => {
  const job = await visibleJob(tx, actor, jobId);
  if (job.status !== "PENDING")
    throw new LeadApiError(409, "INVALID_DRAFT", "This import draft is no longer editable");
  const parsed = leadImportDraftOptionsSchema.safeParse(job.options);
  if (!parsed.success || parsed.data.mode !== DYNAMIC_IMPORT_MODE)
    throw new LeadApiError(409, "INVALID_DRAFT", "This import job is not a dynamic draft");
  return { job, options: parsed.data };
};

const resolveDynamicUser = async (
  tx: PrismaTypes.TransactionClient,
  actor: RequestActor,
  field: "owner" | "assignedTo",
  value: string,
  match: "id" | "name",
  activeOnly: boolean,
) => {
  const user = await tx.user.findFirst({
    where: {
      organizationId: actor.organizationId,
      ...(match === "id" ? { id: value } : { email: { equals: value, mode: "insensitive" } }),
      ...(activeOnly ? { status: "ACTIVE" } : {}),
    },
    select: { id: true, name: true, email: true },
  });
  if (!user)
    throw new ImportRowError(
      field === "owner" ? "OWNER_NOT_FOUND" : "ASSIGNEE_NOT_FOUND",
      `${field === "owner" ? "Owner" : "Assignee"} '${value}' was not found in this organization`,
      dynamicValueKeys[field],
    );
  return user;
};

const dynamicAssignmentTargets = async (
  tx: PrismaTypes.TransactionClient,
  actor: RequestActor,
) => {
  if (await autoAssignToInternalCounsellor(tx, actor)) return [actor.userId];
  const scope = await permissionScope(tx, actor, "leads:assign");
  if (scope === "ALL") return undefined;
  if (scope === "NONE") return [] as string[];
  if (scope === "SELF") return [actor.userId];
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

const resolveDynamicReference = <T extends DynamicReferenceRecord>(input: {
  kind: string;
  code: string;
  field: LeadImportTargetField;
  value?: string;
  match: "id" | "name";
  records: T[];
  getName: (record: T) => string;
  stateId?: string;
  getStateId?: (record: T) => string | undefined;
}) => {
  const raw = input.value?.trim() ?? "";
  if (!raw) return undefined;
  try {
    return resolveImportReference({
      kind: input.kind,
      ...(input.match === "id" ? { id: raw } : { name: raw }),
      records: input.records,
      getName: input.getName,
      ...(input.stateId && input.getStateId
        ? { stateId: input.stateId, getStateId: input.getStateId }
        : {}),
    });
  } catch (error) {
    if (error instanceof ImportRowError)
      throw new ImportRowError(
        input.code,
        `${input.kind} '${raw}' did not resolve in this organization: ${error.message}`,
        dynamicValueKeys[input.field],
      );
    throw error;
  }
};

type DynamicResolved = {
  input: ReturnType<typeof createInternalImportLeadSchema.parse>;
  stateRecord?: DynamicReferences["states"][number];
  sourceRecord?: DynamicReferences["sources"][number];
  branchRecord?: DynamicReferences["branches"][number];
  statusRecord?: DynamicReferences["statuses"][number];
  youTuberRecord?: DynamicReferences["youTubers"][number];
  nextFollowUpAt?: Date;
  warnings: string[];
};

/** Moves the mapped CSV cells of a draft row onto their lead fields. */
export const applyImportMapping = (
  staged: ParsedLeadImportRow,
  mapping: DynamicOptions["mapping"],
) => {
  const values = Object.fromEntries(
    Object.entries(mapping).flatMap(([field, entry]) => {
      if (!entry) return [];
      const key = dynamicValueKeys[field as LeadImportTargetField];
      const value = staged.values[String(entry.column)] ?? "";
      return [[key, value], [String(entry.column), value]];
    }),
  );
  return toDynamicStoredRow({ rowNumber: staged.rowNumber, values });
};

const importFieldLabels: Partial<Record<LeadImportTargetField, string>> = {
  name: "Name",
  phone: "Phone",
  source: "Source",
  branch: "Branch",
  state: "State",
  email: "Email",
};
const fieldLabels = (fields: readonly LeadImportTargetField[]) =>
  fields.map((field) => importFieldLabels[field] ?? field).join(", ");

export const withMandatoryFields = (fields: readonly LeadImportTargetField[]) => [
  ...new Set<LeadImportTargetField>([...LEAD_IMPORT_MANDATORY_FIELDS, ...fields]),
];

/** Returns the stored form (91 and ten digits), or null when it is not an Indian mobile number. */
export const parseImportMobile = (value: string, strict = false) => {
  // Queued rows store "+91..." as "'+91..." (see sanitizeImportText).
  const compact = value.replace(/^'(?=\+)/, "").replace(/[\s()\-]/g, "");
  if (!(strict ? /^\d{10}$/ : /^(?:\+?91|0)?\d{10}$/).test(compact)) return null;
  const digits = compact.slice(-10);
  return /^[6-9]/.test(digits) ? `91${digits}` : null;
};

export const parseImportEmail = (value: string) => {
  const email = value.trim().toLowerCase();
  return email.length <= 254 &&
    /^[a-z0-9_%+-]+(?:\.[a-z0-9_%+-]+)*@(?:[a-z0-9](?:[a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,}$/.test(email)
    ? email
    : null;
};

/** Checks the mandatory, phone and email cells together, so one upload shows every problem in a row. */
export const checkImportContact = (
  valueFor: (field: LeadImportTargetField) => string,
  requiredFields: readonly LeadImportTargetField[],
  strictPhone = false,
) => {
  const problems: Array<{ code: string; field: LeadImportTargetField; message: string }> = [];
  const missing = withMandatoryFields(requiredFields).filter((field) => !valueFor(field));
  if (missing.length)
    problems.push({
      code: "REQUIRED_FIELD_MISSING",
      field: missing[0]!,
      message: `${fieldLabels(missing)} cannot be blank`,
    });
  const phoneRaw = valueFor("phone");
  const phone = phoneRaw ? parseImportMobile(phoneRaw, strictPhone) : null;
  if (phoneRaw && !phone)
    problems.push({
      code: "PHONE_VALIDATION_FAILED",
      field: "phone",
      message: strictPhone
        ? `Phone '${phoneRaw}' must be exactly 10 digits and start with 6, 7, 8 or 9`
        : `Phone '${phoneRaw}' must be a 10-digit Indian mobile number starting with 6, 7, 8 or 9 (0 or +91 in front is allowed)`,
    });
  const emailRaw = valueFor("email");
  const email = emailRaw ? parseImportEmail(emailRaw) : null;
  if (emailRaw && !email)
    problems.push({
      code: "EMAIL_VALIDATION_FAILED",
      field: "email",
      message: `Email '${emailRaw}' is not valid. Use a format like name@example.com`,
    });
  return { phone, email, problems };
};

/** Stops a file that cannot create any lead before its rows are checked or queued. */
export const assertImportMappingUsable = (
  mapping: DynamicOptions["mapping"],
  requiredFields: readonly LeadImportTargetField[],
) => {
  const missing = withMandatoryFields(requiredFields).filter((field) => !mapping[field]);
  if (missing.length)
    throw new LeadApiError(
      400,
      "MAPPING_REQUIRED",
      `Match a column to: ${fieldLabels(missing)}. If your file does not have these columns, download the Sample CSV to see the correct format.`,
    );
};

/** The source shown in the leads list and used by its filter. */
export const importLeadSourceKind = leadSourceKind;

const validateDynamicRow = async (
  tx: PrismaTypes.TransactionClient,
  actor: RequestActor,
  row: StoredRow,
  options: DynamicOptions,
  references: DynamicReferences,
): Promise<DynamicResolved> => {
  const values = row.values;
  const valueFor = (field: LeadImportTargetField) =>
    options.mapping[field] ? values[dynamicValueKeys[field]]?.trim() ?? "" : "";

  const warnings: string[] = [];
  const { phone: normalizedPhone, email, problems } = checkImportContact(
    valueFor,
    options.requiredFields,
    options.phoneValidation === "INDIAN_STRICT",
  );
  if (problems.length)
    throw new ImportRowError(
      problems[0]!.code,
      problems.map(({ message }) => message).join(". "),
      dynamicValueKeys[problems[0]!.field],
    );

  const sourceRecord = resolveImportLeadSource(
    valueFor("source"),
    row.rowNumber,
    actor.organizationId,
    references.sources,
  );
  const stateRecord = resolveDynamicReference({
    kind: "State",
    code: "STATE_NOT_FOUND",
    field: "state",
    value: valueFor("state"),
    match: options.mapping.state?.match ?? "name",
    records: references.states,
    getName: (record) => record.name,
  });
  const branchValue = valueFor("branch");
  const branchRecord = /^\d+$/.test(branchValue ?? "")
    ? references.branches.find((record) => record.branchNumber === Number(branchValue))
    : resolveDynamicReference({
    kind: "Branch",
    code: "BRANCH_NOT_FOUND",
    field: "branch",
    value: valueFor("branch"),
    match: options.mapping.branch?.match ?? "name",
    records: references.branches,
    getName: (record) => record.branchName,
    ...(stateRecord ? { stateId: stateRecord.id, getStateId: (record: DynamicReferences["branches"][number]) => record.stateId } : {}),
  });
  const resolvedState =
    stateRecord ??
    (branchRecord
      ? references.states.find((record) => record.id === branchRecord.stateId)
      : undefined);
  if (branchRecord && !resolvedState)
    throw new ImportRowError("STATE_NOT_FOUND", "Branch State is unavailable", "state");
  if (branchRecord && actor.scope !== "ALL") {
    const permitted = await tx.branchUser.findFirst({
      where: {
        organizationId: actor.organizationId,
        userId: actor.userId,
        branchId: branchRecord.id,
      },
      select: { id: true },
    });
    if (!permitted)
      throw new ImportRowError(
        "BRANCH_OUT_OF_SCOPE",
        "Branch is outside your permitted scope",
        "branch",
      );
  }

  const statusRecord = resolveDynamicReference({
    kind: "Lead Status",
    code: "LEAD_STATUS_NOT_FOUND",
    field: "status",
    value: valueFor("status"),
    match: options.mapping.status?.match ?? "name",
    records: references.statuses,
    getName: (record) => record.name,
  });
  const youTuberRecord = resolveDynamicReference({
    kind: "YouTuber",
    code: "YOUTUBER_NOT_FOUND",
    field: "youTuber",
    value: valueFor("youTuber"),
    match: options.mapping.youTuber?.match ?? "name",
    records: references.youTubers,
    getName: (record) => record.name,
  });

  const autoAssignSelf = await autoAssignToInternalCounsellor(tx, actor);
  let ownerId = actor.userId;
  const ownerValue = valueFor("owner");
  if (ownerValue && !autoAssignSelf)
    ownerId = (
      await resolveDynamicUser(
        tx,
        actor,
        "owner",
        ownerValue,
        options.mapping.owner?.match ?? "name",
        false,
      )
    ).id;
  let assignedToId: string | undefined;
  const assigneeValue = valueFor("assignedTo");
  if (assigneeValue && !autoAssignSelf)
    assignedToId = (
      await resolveDynamicUser(
        tx,
        actor,
        "assignedTo",
        assigneeValue,
        options.mapping.assignedTo?.match ?? "name",
        true,
      )
    ).id;
  if (autoAssignSelf) assignedToId = actor.userId;
  else if (options.defaultAssignedToId)
    assignedToId = options.defaultAssignedToId;
  if (assignedToId) {
    const assignee = await tx.user.findFirst({
      where: {
        id: assignedToId,
        organizationId: actor.organizationId,
        status: "ACTIVE",
      },
      select: { id: true },
    });
    if (!assignee)
      throw new ImportRowError(
        "ASSIGNEE_NOT_FOUND",
        "Default assignee must be an active employee in this organization",
        "assignedTo",
      );
  }
  const permittedTargets = await dynamicAssignmentTargets(tx, actor);
  if (
    ownerId !== actor.userId &&
    (!permittedTargets || !permittedTargets.includes(ownerId))
  )
    throw new ImportRowError(
      "OWNER_OUT_OF_SCOPE",
      "Owner is outside your permitted assignment scope",
      "owner",
    );
  if (
    assignedToId &&
    (!permittedTargets || !permittedTargets.includes(assignedToId))
  )
    throw new ImportRowError(
      "ASSIGNEE_OUT_OF_SCOPE",
      "Assignee is outside your permitted assignment scope",
      "assignedTo",
    );

  const additional = parseAdditionalLeadFields(values);
  const name = sanitizeTextField("name", values.name ?? "").trim();
  if (name.length > 160)
    throw new ImportRowError("ROW_VALIDATION_FAILED", "Name must be at most 160 characters", "name");
  const nextFollowUpAt = parseImportDate(values.nextfollowupat, ["ISO"], "nextFollowUpAt");
  if (nextFollowUpAt && nextFollowUpAt.getTime() <= Date.now())
    throw new ImportRowError(
      "INVALID_FOLLOW_UP_DATE",
      "Follow-up date must be a valid future date",
      "nextFollowUpAt",
    );
  if (statusRecord?.isClosed && nextFollowUpAt)
    throw new ImportRowError(
      "CLOSED_STATUS_FOLLOW_UP",
      "A closed status cannot receive a follow-up",
      "nextFollowUpAt",
    );

  const parsed = createInternalImportLeadSchema.safeParse({
    name,
    phone: normalizedPhone ?? undefined,
    email,
    course: sanitizeTextField("course", values.course ?? "").trim() || null,
    ...buildNewImportAttribution(
      sourceRecord?.id,
      sanitizeTextField("campaign", values.campaign ?? "").trim() || null,
    ),
    parentName: additional.parentName,
    dateOfBirth: additional.dateOfBirth,
    gender: additional.gender,
    neetScore: additional.neetScore,
    hsScore: additional.hsScore,
    hsPassYear: additional.hsPassYear,
    address: additional.address,
    alternatePhone: additional.alternatePhone,
    enquiryDate: additional.enquiryDate,
    stateId: resolvedState?.id,
    branchId: branchRecord?.id ?? (/^\d+$/.test(branchValue ?? "") ? branchValue : undefined),
    areaName: valueFor("areaName") || undefined,
    pincode: valueFor("pincode") || undefined,
    ownerId,
    assignedToId,
  });
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new ImportRowError(
      "ROW_VALIDATION_FAILED",
      issue?.message ?? "Row data is invalid",
      String(issue?.path[0] ?? "row"),
    );
  }
  return {
    input: parsed.data,
    stateRecord: resolvedState,
    sourceRecord,
    branchRecord,
    statusRecord,
    youTuberRecord,
    ...(nextFollowUpAt ? { nextFollowUpAt } : {}),
    warnings,
  };
};

export const updateDynamicLeadImportMapping = async (
  actor: RequestActor,
  jobId: string,
  config: DynamicOptions,
  restrictedRequested: boolean,
) =>
  tenantTransaction(actor.organizationId, async (tx) => {
    const { options } = await visibleDynamicDraft(tx, actor, jobId);
    const importScope = await permissionScope(tx, actor, "leads:import");
    if (importScope === "NONE")
      throw new LeadApiError(403, "FORBIDDEN", "Lead import permission is required");

    const finalConfig: DynamicOptions = { ...config };
    if (actor.workspaceType === "INTERNAL") {
      if (restrictedRequested) {
        const lookupScope = await permissionScope(tx, actor, "lookups:manage");
        if (lookupScope === "NONE")
          throw new LeadApiError(
            403,
            "FORBIDDEN",
            "lookups:manage permission is required to change import settings",
          );
      }
    } else {
      finalConfig.requiredFields = [];
      finalConfig.phoneValidation = "INDIAN_STANDARD";
    }
    finalConfig.requiredFields = withMandatoryFields(finalConfig.requiredFields);

    for (const entry of Object.values(finalConfig.mapping)) {
      if (entry && entry.column >= options.headers.length)
        throw new LeadApiError(
          400,
          "INVALID_MAPPING",
          "A mapped column does not exist in the uploaded CSV",
        );
    }
    if (finalConfig.duplicateMode === "UPDATE") {
      const updateScope = await permissionScope(tx, actor, "leads:update");
      if (updateScope === "NONE")
        throw new LeadApiError(
          403,
          "FORBIDDEN",
          "Lead update permission is required for UPDATE imports",
        );
    }
    if (finalConfig.defaultAssignedToId) {
      const assignee = await tx.user.findFirst({
        where: {
          id: finalConfig.defaultAssignedToId,
          organizationId: actor.organizationId,
          status: "ACTIVE",
        },
        select: { id: true },
      });
      if (!assignee)
        throw new LeadApiError(
          400,
          "INVALID_ASSIGNEE",
          "Default assignee must be an active employee in this organization",
        );
    }
    const updated = {
      ...options,
      stage: "ready" as const,
      mapping: finalConfig.mapping,
      requiredFields: finalConfig.requiredFields,
      phoneValidation: finalConfig.phoneValidation,
      duplicateMode: finalConfig.duplicateMode,
      defaultAssignedToId: finalConfig.defaultAssignedToId,
      dryRun: finalConfig.dryRun,
    };
    await tx.leadImportJob.update({
      where: { id: jobId },
      data: { options: jsonOptions(updated as unknown as Record<string, unknown>) },
    });
    return {
      jobId,
      status: "PENDING" as const,
      mapping: finalConfig.mapping,
      requiredFields: finalConfig.requiredFields,
      phoneValidation: finalConfig.phoneValidation,
      duplicateMode: finalConfig.duplicateMode,
      dryRun: finalConfig.dryRun,
    };
  });

export const previewDynamicLeadImport = async (
  actor: RequestActor,
  jobId: string,
  limit = 20,
) =>
  tenantTransaction(actor.organizationId, async (tx) => {
    const { options } = await visibleDynamicDraft(tx, actor, jobId);
    const mapping = options.mapping;
    if (!mapping || !Object.keys(mapping).length)
      throw new LeadApiError(400, "MAPPING_REQUIRED", "Map at least one column before previewing");
    assertImportMappingUsable(mapping, options.requiredFields);
    const references = await loadDynamicReferences(tx, actor);
    const rows: Array<Record<string, unknown>> = [];
    const errorRows: Array<{ rowNumber: number; message: string }> = [];
    let valid = 0;
    let errors = 0;
    for (const staged of options.rows) {
      const row = applyImportMapping(staged, mapping);
      try {
        const resolved = await validateDynamicRow(
          tx,
          actor,
          row,
          { ...options, mapping },
          references,
        );
        valid += 1;
        if (rows.length < limit)
          rows.push({
            rowNumber: row.rowNumber,
            status: "VALID",
            fields: Object.fromEntries(
              Object.entries(mapping).map(([field, entry]) => [
                field,
                entry ? row.values[dynamicValueKeys[field as LeadImportTargetField]] ?? "" : "",
              ]),
            ),
            resolved: {
              name: resolved.input.name,
              phone: resolved.input.phone ?? "",
              state: resolved.stateRecord?.name ?? "",
              source: resolved.sourceRecord?.name ?? "",
              branch: resolved.branchRecord?.branchName ?? "",
              status: resolved.statusRecord?.name ?? "",
              youTuber: resolved.youTuberRecord?.name ?? "",
            },
          });
      } catch (error) {
        errors += 1;
        const issue =
          error instanceof ImportRowError
            ? { code: error.code, field: error.field, message: error.message }
            : { code: "ROW_VALIDATION_FAILED", field: "row", message: "Row could not be imported" };
        if (errorRows.length < 50)
          errorRows.push({ rowNumber: row.rowNumber, message: issue.message });
        if (rows.length < limit) {
          rows.push({
            rowNumber: row.rowNumber,
            status: "ERROR",
            fields: Object.fromEntries(
              Object.entries(mapping).map(([field, entry]) => [
                field,
                entry ? row.values[dynamicValueKeys[field as LeadImportTargetField]] ?? "" : "",
              ]),
            ),
            ...issue,
          });
        }
      }
    }
    return {
      jobId,
      totalRows: options.rows.length,
      valid,
      errors,
      fields: LEAD_IMPORT_TARGET_FIELDS.filter((field) => mapping[field]),
      rows,
      errorRows,
    };
  });

export const confirmDynamicLeadImport = async (actor: RequestActor, jobId: string) =>
  tenantTransaction(actor.organizationId, async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${actor.organizationId}, 0))`;
    const { options } = await visibleDynamicDraft(tx, actor, jobId);
    const mapping = options.mapping;
    if (!mapping || !Object.keys(mapping).length)
      throw new LeadApiError(400, "MAPPING_REQUIRED", "Map at least one column before confirming");
    assertImportMappingUsable(mapping, options.requiredFields);

    const importScope = await permissionScope(tx, actor, "leads:import");
    const createScope = await permissionScope(tx, actor, "leads:create");
    const updateScope = await permissionScope(tx, actor, "leads:update");
    if (importScope === "NONE")
      throw new LeadApiError(403, "FORBIDDEN", "Lead import permission is required");
    if (createScope === "NONE")
      throw new LeadApiError(403, "FORBIDDEN", "Lead creation permission is required for imports");
    if (options.duplicateMode === "UPDATE" && updateScope === "NONE")
      throw new LeadApiError(403, "FORBIDDEN", "Lead update permission is required for UPDATE imports");
    if (options.defaultAssignedToId) {
      const assignee = await tx.user.findFirst({
        where: {
          id: options.defaultAssignedToId,
          organizationId: actor.organizationId,
          status: "ACTIVE",
        },
        select: { id: true },
      });
      if (!assignee)
        throw new LeadApiError(
          400,
          "INVALID_ASSIGNEE",
          "Default assignee must be an active employee in this organization",
        );
    }
    const active = await tx.leadImportJob.findFirst({
      where: {
        organizationId: actor.organizationId,
        status: { in: ["QUEUED", "PROCESSING"] },
      },
      select: { id: true },
    });
    if (active)
      throw new LeadApiError(
        409,
        "IMPORT_ALREADY_RUNNING",
        "An import is already running for your organization",
      );

    const rows = options.rows.map((staged) => applyImportMapping(staged, mapping));
    const queuedOptions = { ...options, stage: "queued" as const, rows: [] };
    await tx.leadImportJob.update({
      where: { id: jobId },
      data: {
        status: "QUEUED",
        totalRows: rows.length,
        options: jsonOptions(queuedOptions as unknown as Record<string, unknown>),
        rows: {
          create: rows.map((row) => ({
            rowNumber: row.rowNumber,
            payload: rowPayload(row, true),
            status: "PENDING",
          })),
        },
      },
    });
    return {
      jobId,
      status: "QUEUED" as const,
      totalRows: rows.length,
      warnings: options.warnings,
    };
  });

export const getLeadImportJob = (actor: RequestActor, jobId: string) =>
  tenantTransaction(actor.organizationId, async (tx) => {
    const job = await visibleJob(tx, actor, jobId);
    const where = { jobId, status: { in: [SyncStatus.FAILED, SyncStatus.IGNORED] } };
    const [rows, errorsTotal, warningRows] = await Promise.all([
      tx.leadImportRow.findMany({ where, orderBy: { rowNumber: "asc" }, take: 50, select: { rowNumber: true, payload: true, errorDetails: true, status: true } }),
      tx.leadImportRow.count({ where }),
      tx.leadImportRow.findMany({ where: { jobId, status: SyncStatus.SUCCEEDED }, orderBy: { rowNumber: "asc" }, select: { rowNumber: true, payload: true } }),
    ]);
    const rowWarnings = warningRows.flatMap((row) => parseStoredRow(row.payload, row.rowNumber).warnings.map((message) => `Row ${row.rowNumber}: ${message}`));
    const view = importJobView(job, actor.workspaceType);
    return { ...view, warnings: [...(view.warnings as string[]), ...rowWarnings], errorsTotal, errors: rows.map((row) => { const values = parseStoredRow(row.payload, row.rowNumber).values; const error = parseRowError(row.errorDetails); return { rowNumber: row.rowNumber, name: importRowValue(values, "name") || importRowValue(values, "phone"), status: row.status, ...error, reason: error.message }; }) };
  });

const parseRowError = (errorDetails: string | null) => {
  if (!errorDetails)
    return {
      field: "row",
      column: "row",
      code: "ROW_VALIDATION_FAILED",
      message: "Row could not be imported",
    };
  try {
    const value = JSON.parse(errorDetails) as Record<string, unknown>;
    return {
      field: typeof value.field === "string" ? value.field : "row",
      column: typeof value.column === "string" ? value.column : typeof value.field === "string" ? value.field : "row",
      value: typeof value.value === "string" ? value.value : "",
      code:
        typeof value.code === "string" ? value.code : "ROW_VALIDATION_FAILED",
      message:
        typeof value.message === "string"
          ? value.message
          : "Row could not be imported",
    };
  } catch {
    return {
      field: "row",
      column: "row",
      code: "ROW_VALIDATION_FAILED",
      message: "Row could not be imported",
    };
  }
};

export const listLeadImportErrors = (
  actor: RequestActor,
  jobId: string,
  page: number,
  limit: number,
) =>
  tenantTransaction(actor.organizationId, async (tx) => {
    await visibleJob(tx, actor, jobId);
    const where = {
      jobId,
      status: { in: [SyncStatus.FAILED, SyncStatus.IGNORED] },
    };
    const [rows, total] = await Promise.all([
      tx.leadImportRow.findMany({
        where,
        orderBy: { rowNumber: "asc" },
        skip: (page - 1) * limit,
        take: limit,
        select: {
          rowNumber: true,
          payload: true,
          errorDetails: true,
          status: true,
        },
      }),
      tx.leadImportRow.count({ where }),
    ]);
    return {
      items: rows.map((row) => {
        const stored = parseStoredRow(row.payload, row.rowNumber);
        return {
          rowNumber: row.rowNumber,
          name: importRowValue(stored.values, "name") || importRowValue(stored.values, "phone"),
          status: row.status,
          values: safeImportRowCopy(stored.values),
          ...parseRowError(row.errorDetails),
        };
      }),
      total,
      page,
      limit,
    };
  });

export const getLeadImportErrorsCsv = (actor: RequestActor, jobId: string) =>
  tenantTransaction(actor.organizationId, async (tx) => {
    const job = await visibleJob(tx, actor, jobId);
    const rows = await tx.leadImportRow.findMany({
      where: { jobId, status: { in: [SyncStatus.FAILED, SyncStatus.IGNORED] } },
      orderBy: { rowNumber: "asc" },
      take: 5000,
      select: { rowNumber: true, payload: true, errorDetails: true },
    });
    const options =
      job.options &&
      typeof job.options === "object" &&
      !Array.isArray(job.options)
        ? (job.options as Record<string, PrismaTypes.JsonValue>)
        : {};
    let headers: string[] = [];
    let keys: string[] = [];
    if (options.schemaVersion === 2 && options.mode === DYNAMIC_IMPORT_MODE) {
      const mapping =
        options.mapping && typeof options.mapping === "object" && !Array.isArray(options.mapping)
          ? (options.mapping as Record<string, PrismaTypes.JsonValue>)
          : {};
      const targetByColumn = new Map<number, string>();
      for (const [field, value] of Object.entries(mapping)) {
        if (!value || typeof value !== "object" || Array.isArray(value)) continue;
        const column = (value as Record<string, PrismaTypes.JsonValue>).column;
        if (typeof column === "number") targetByColumn.set(column, dynamicValueKeys[field as LeadImportTargetField] ?? field);
      }
      const dynamicHeaders = Array.isArray(options.headers) ? options.headers : [];
      for (const header of dynamicHeaders) {
        if (!header || typeof header !== "object" || Array.isArray(header)) continue;
        const record = header as Record<string, PrismaTypes.JsonValue>;
        const index = record.index;
        const label = typeof record.label === "string" ? record.label : "";
        const key = typeof index === "number" ? targetByColumn.get(index) : undefined;
        if (!key || forbiddenDynamicHeaders.has(normalizeImportHeader(label))) continue;
        headers.push(label);
        keys.push(key);
      }
    } else {
      headers = Array.isArray(options.headers)
        ? options.headers.filter((header): header is string => typeof header === "string")
        : [];
      keys = headers.map(normalizeImportHeader);
    }
    const columns = ["rowNumber", ...headers, "column", "value", "reason"];
    const lines = [columns.map(csvCell).join(",")];
    for (const row of rows) {
      const stored = parseStoredRow(row.payload, row.rowNumber);
      const error = parseRowError(row.errorDetails);
      lines.push(
        [
          row.rowNumber,
          ...keys.map((key) => importRowValue(stored.values, key)),
          error.column,
          error.value,
          error.message,
        ]
          .map(csvCell)
          .join(","),
      );
    }
    return lines.join("\r\n") + "\r\n";
  });

export type RegisteredStudentInput = {
  organizationId: string;
  leadId?: string | null;
  userId?: string | null;
  fullName: string;
  firstName?: string | null;
  middleName?: string | null;
  lastName?: string | null;
  fatherName?: string | null;
  dob?: Date | null;
  gender?: string | null;
  address?: string | null;
  phone: string;
  email?: string | null;
  branchId: string;
  stateId: string;
  agentId?: string | null;
  agentAdmissionAssigneeId?: string | null;
  agentHandledBySnapshot?: string | null;
  agentCountryIdSnapshot?: string | null;
  agentCollegeIdSnapshot?: string | null;
};

/** Registers the student only. A payment starts when the student submits proof of payment. */
export const createRegisteredStudentInTransaction = async (
  tx: PrismaTypes.TransactionClient,
  input: RegisteredStudentInput,
) =>
  tx.student.create({
    data: {
      ...input,
      statusId: null,
      registrationNo: `REG-${generateRegistrationId(input.organizationId)}`,
      registrationId: await generateShortRegistrationId(tx, input.organizationId),
    },
    select: { id: true, registrationId: true, fullName: true, statusId: true, createdAt: true },
  });

export const registerStudent = async (
  actor: RequestActor,
  leadId: string,
  organizationId: string
) =>
  tenantTransaction(actor.organizationId, async (tx) => {
    const internal = actor.workspaceType === "INTERNAL";
    const scopeWhere = internal ? undefined : await leadScopeWhere(tx, actor);
    const visibleLead = internal
      ? await tx.lead.findFirst({
          where: { id: leadId, organizationId: actor.organizationId, deletedAt: null },
        })
      : await findVisibleLead(tx, actor, leadId, scopeWhere!);
    if (!visibleLead)
      throw new LeadApiError(404, "LEAD_NOT_FOUND", "Lead not found");
    if (internal) {
      const user = await tx.user.findFirst({
        where: { id: actor.userId, organizationId: actor.organizationId, status: "ACTIVE" },
        select: { role: true },
      });
      if (!canRegisterInternalLeadStudent({
        role: user?.role,
        assignedToId: visibleLead.assignedToId,
        actorId: actor.userId,
      }))
        throw new LeadApiError(403, "FORBIDDEN", "Only the assigned counsellor or your Organization Admin can register this lead.");
    } else {
      const registerScope = await permissionScope(tx, actor, "students:write");
      if (registerScope === "NONE")
        throw new LeadApiError(403, "FORBIDDEN", "You do not have permission to register students.");
    }
    const studentEmail = visibleLead.email?.trim();
    const studentFullName = visibleLead.name.trim();
    if (!studentEmail)
      throw new LeadApiError(400, "LEAD_EMAIL_REQUIRED", "Add an email to the lead before registration.");
    // Check if a Student already exists for this lead in this organization
    // before creating or touching any login account.
    const existingStudent = await tx.student.findFirst({
      where: {
        organizationId,
        leadId,
      },
      select: { id: true, registrationId: true, userId: true },
    });

    if (existingStudent) {
      if (actor.workspaceType === "INTERNAL")
        throw new LeadApiError(409, "STUDENT_ALREADY_REGISTERED", "This lead already has a registered student.");
      return {
        success: false,
        message: "A student account already exists for this lead",
        studentId: existingStudent.id,
        studentUserId: existingStudent.userId,
        registrationId: existingStudent.registrationId,
      };
    }

    // Check if a User with this email already exists in the organization
    const existingUser = await tx.user.findFirst({
      where: {
        organizationId,
        email: studentEmail,
      },
      select: {
        id: true,
        email: true,
        role: true,
        customRoleId: true,
        permissionMode: true,
        customPermissions: { select: { permissionId: true } },
        studentProfile: { select: { id: true } },
      },
    });

    let userId: string;
    if (existingUser) {
      if (existingUser.role !== "STUDENT" && !existingUser.studentProfile)
        throw new LeadApiError(
          409,
          "EMAIL_IS_STAFF",
          "This email belongs to a staff account. Use a different email for the student.",
        );
      if (existingUser.role !== "STUDENT") {
        await tx.userPermission.deleteMany({ where: { organizationId, userId: existingUser.id } });
        await tx.user.update({
          where: { id: existingUser.id },
          data: { role: "STUDENT", customRoleId: null, permissionMode: "INHERIT" },
        });
        await tx.auditLog.create({ data: { organizationId, actorUserId: actor.userId, action: "USER_DEPARTMENT_CHANGED", recordType: "User", recordId: existingUser.id, metadata: { oldValue: { role: existingUser.role, customRoleId: existingUser.customRoleId, permissionMode: existingUser.permissionMode, permissions: existingUser.customPermissions.map(({ permissionId }) => permissionId) }, newValue: { role: "STUDENT", customRoleId: null, permissionMode: "INHERIT", permissions: [] }, reason: "student_profile_normalization" } } });
      }
      userId = existingUser.id;
    } else {
      // Student login accounts are not staff: they get the dedicated STUDENT
      // role and no staff permissions.
      const newUser = await tx.user.create({
        data: {
          organizationId,
          email: studentEmail,
          name: studentFullName,
          role: "STUDENT",
          customRoleId: null,
          status: "ACTIVE",
          passwordHash: null, // No password yet; will be set by counsellor or on first login
        },
        select: { id: true, email: true },
      });
      userId = newUser.id;
    }

    // Use the lead's own branch/state and contact details so the student record
    // has valid relations instead of placeholder values.
    const lead = await tx.lead.findFirst({
      where: { id: leadId, organizationId },
      select: {
        id: true,
        branchId: true,
        stateId: true,
        phone: true,
      },
    });
    if (!lead)
      throw new LeadApiError(404, "LEAD_NOT_FOUND", "Lead not found");
    const branch = lead.branchId
      ? await tx.branch.findFirst({
          where: { id: lead.branchId, organizationId },
          select: { id: true, stateId: true },
        })
      : await tx.branch.findFirst({
          where: { organizationId, isActive: true },
          select: { id: true, stateId: true },
          orderBy: { createdAt: "asc" },
        });
    if (!branch)
      throw new LeadApiError(
        400,
        "BRANCH_REQUIRED",
        "Create a branch before registering a student.",
      );

    const newStudent = await createRegisteredStudentInTransaction(tx, {
      organizationId,
      leadId,
      userId,
      fullName: studentFullName,
      branchId: branch.id,
      stateId: lead.stateId ?? branch.stateId,
      phone: lead.phone || "+910000000000",
    });
    await tx.auditLog.create({
      data: { organizationId, actorUserId: actor.userId, action: "student.registered", recordType: "Student", recordId: newStudent.id, metadata: { leadId } },
    });

    return {
      success: true,
      message: "Student account created successfully",
      studentId: newStudent.id,
      studentUserId: userId,
      registrationId: newStudent.registrationId,
    };
  });

export const canRegisterInternalLeadStudent = (input: {
  role?: string;
  assignedToId: string | null;
  actorId: string;
}) =>
  input.role === "CRM_ORGANIZATION_ADMIN" ||
  (input.role === "COUNSELLOR" && input.assignedToId === input.actorId);

const generateRegistrationId = (organizationId: string): string => {
  // Generate a unique registration ID per organization
  // Format: REG-YYYYMMDD-<unique>
  const datePart = new Date()
    .toISOString()
    .split("T")[0]
    .replace(/-/g, "");
  const randomPart = Math.random()
    .toString(36)
    .substring(2, 8)
    .toUpperCase();
  return `REG-${organizationId.substring(0, 8)}-${datePart}-${randomPart}`;
};

const generateShortRegistrationId = async (
  tx: PrismaTypes.TransactionClient,
  organizationId: string,
) => {
  const alphabet = "0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  for (let attempt = 0; attempt < 5; attempt++) {
    const suffix = Array.from(randomBytes(8), (byte) => alphabet[byte % alphabet.length]).join("");
    const registrationId = `REG-${suffix}`;
    const exists = await tx.student.findFirst({
      where: { organizationId, registrationId },
      select: { id: true },
    });
    if (!exists) return registrationId;
  }
  throw new LeadApiError(500, "REGISTRATION_ID_UNAVAILABLE", "A unique registration ID could not be generated.");
};

export const uploadStudentDocument = async (
  actor: RequestActor,
  studentId: string,
  docTypeId: string,
  kind: "UPLOAD" | "SCAN" | "TRANSLATION",
  fileKey: string,
  fileName: string,
  _mimeType: string,
) => {
  let uploadedAsset: CloudinaryDocumentMetadata | null = null;
  const canViewHiv = await canViewHivReports(actor.organizationId, actor.userId, false);
  try {
    return await tenantTransaction(actor.organizationId, async (tx) => {
    // Verify the student exists and belongs to this organization
    const student = await tx.student.findFirst({
      where: {
        id: studentId,
        organizationId: actor.organizationId,
      },
      select: { id: true, userId: true, organizationId: true },
    });

    if (!student) {
      throw new Error("STUDENT_NOT_FOUND");
    }

    const sourceFile = await readLegacyStudentDocumentForImport(fileKey, actor.organizationId, student.id);
    if (!sourceFile) throw new LeadApiError(400, "INVALID_FILE_KEY", "The uploaded file does not belong to this student or could not be safely read.");

    const docType = await tx.lookupValue.findFirst({
      where: { id: docTypeId, organizationId: actor.organizationId, category: "student_document_type", isActive: true },
      select: { code: true },
    });
    // Without the permission, an HIV Report is the same as a type that does not exist.
    if (!docType || (RESTRICTED_DOCUMENT_TYPES.includes(docType.code) && !canViewHiv))
      throw new LeadApiError(400, "VALIDATION_ERROR", "The document type is invalid.");
    // An admission letter from staff is not a document to verify.
    const verified = docType.code !== "ADMISSION_LETTER";
    const place = { organizationId: actor.organizationId, studentId: student.id, docTypeId, kind };
    if (verified) await findRejected(tx, place);
    const latest = await tx.studentDocument.findFirst({ where: place, orderBy: { version: "desc" }, select: { version: true } });

    // Create the StudentDocument record
    const documentId = randomUUID();
    const asset = await uploadStudentDocumentToCloudinary({
      organizationId: actor.organizationId,
      studentId: student.id,
      documentId,
      fileName,
      file: sourceFile.file,
      extension: sourceFile.extension,
    });
    uploadedAsset = asset;
    const verification = verified ? await startVerification(tx, place) : {};
    const newDocument = await tx.studentDocument.create({
      data: {
        id: documentId,
        organizationId: actor.organizationId,
        studentId,
        docTypeId,
        kind,
        version: (latest?.version ?? 0) + 1,
        fileKey: null,
        ...asset,
        fileName,
        mimeType: sourceFile.mimeType,
        uploadedById: actor.userId,
        ...verification,
      },
      select: {
        id: true,
        fileKey: true,
        fileName: true,
        kind: true,
        version: true,
        statusId: true,
        createdAt: true,
      },
    });

    if (verified)
      await recordUpload(tx, { organizationId: actor.organizationId, studentId: student.id, documentId, typeCode: docType.code, actorId: actor.userId });

    return {
      success: true,
      message: "Document upload record created successfully",
      documentId: newDocument.id,
      fileKey: newDocument.fileKey,
      status: newDocument.statusId,
    };
    });
  } catch (error) {
    const assetToCleanup = uploadedAsset as CloudinaryDocumentMetadata | null;
    if (assetToCleanup) await destroyCloudinaryStudentDocument(assetToCleanup.cloudinaryPublicId, assetToCleanup.cloudinaryResourceType);
    const refused = isDoubleUpload(error) ? documentLocked() : error;
    if (refused instanceof ApiError) throw new LeadApiError(refused.status, refused.reason, refused.message);
    throw error;
  }
};

export const getLeadImportReferenceData = (actor: RequestActor) =>
  tenantTransaction(actor.organizationId, async (tx) => {
    const [sources, states, branches, permitted] = await Promise.all([
      tx.leadSource.findMany({ where: { organizationId: actor.organizationId, isActive: true }, orderBy: { name: "asc" }, select: { name: true, id: true } }),
      tx.state.findMany({ where: { isActive: true }, orderBy: { name: "asc" }, select: { name: true, id: true } }),
      tx.branch.findMany({ where: { organizationId: actor.organizationId, isActive: true, ...(actor.scope === "ALL" ? {} : { users: { some: { organizationId: actor.organizationId, userId: actor.userId } } }) }, orderBy: { branchName: "asc" }, select: { branchName: true, id: true, stateId: true } }),
      actor.scope === "ALL" ? Promise.resolve([] as Array<{ branchId: string }>) : tx.branchUser.findMany({ where: { organizationId: actor.organizationId, userId: actor.userId }, select: { branchId: true } }),
    ]);
    const visibleBranches = actor.scope === "ALL" ? branches : branches.filter((branch) => permitted.some((item) => item.branchId === branch.id));
    const lines = [["Type", "Name", "Id", "State Id"], ...sources.map((record) => ["Lead Source", record.name, record.id, ""]), ...states.map((record) => ["State", record.name, record.id, ""]), ...visibleBranches.map((record) => ["Branch", record.branchName, record.id, record.stateId])];
    return lines.map((line) => line.map(csvCell).join(",")).join("\r\n") + "\r\n";
  });

export const csvCell = (value: unknown) => {
  const text = String(value ?? "");
  const safe = /^[=+\-@\t\r]/.test(text) ? `'${text}` : text;
  return `"${safe.replaceAll('"', '""')}"`;
};

const rowFailure = (error: ImportRowError) => ({
  field: error.field.includes("|") ? error.field.split("|")[0] : error.field,
  column: error.column,
  code: error.code,
  message: error.message,
  rowStatus: error.rowStatus,
});

const validateAndResolveRow = async (
  tx: PrismaTypes.TransactionClient,
  actor: RequestActor,
  row: StoredRow,
  options: LeadImportOptions,
  references: ImportReferences,
) => {
  const values = row.values;
  if (!values.phone?.trim()) throw new ImportRowError("ROW_VALIDATION_FAILED", "Phone Number is empty", "phone");
  const normalizedPhone = normalizeImportPhone(values.phone);
  if (!normalizedPhone)
    throw new ImportRowError(
      "ROW_VALIDATION_FAILED",
      "Phone must be a valid Indian number, optionally prefixed by 0 or +91",
      "phone number",
    );
  const sourceRecord = resolveImportLeadSource(
    values.source,
    row.rowNumber,
    actor.organizationId,
    references.sources,
  );
  let state: ImportReferences["states"][number] | undefined;
  let branch: ImportReferences["branches"][number];
  if (values.state?.trim()) {
    try { state = resolveImportReference({ kind: "State", name: values.state, records: references.states, getName: (record) => record.name }); }
    catch (error) { if (error instanceof ImportRowError) throw new ImportRowError(error.code, `State is invalid (row ${row.rowNumber})`, "state"); throw error; }
  }
  try { branch = resolveImportReference({ kind: "Branch", name: values.branch, records: references.branches, getName: (record) => record.branchName, ...(state ? { stateId: state.id, getStateId: (record: ImportReferences["branches"][number]) => record.stateId } : {}) }); }
  catch (error) { if (error instanceof ImportRowError) throw new ImportRowError(error.code, `${error.message} (row ${row.rowNumber}, column Branch, value '${values.branch ?? values.branchid ?? ""}')`, "Branch", "FAILED", values.branch ? "Branch" : "Branch Id"); throw error; }
  state ??= references.states.find((record) => record.id === branch.stateId);
  if (!state) throw new ImportRowError("ROW_VALIDATION_FAILED", "Branch State is unavailable", "state");
  if (actor.scope !== "ALL") {
    const permitted = await tx.branchUser.findFirst({ where: { organizationId: actor.organizationId, userId: actor.userId, branchId: branch.id }, select: { id: true } });
    if (!permitted) throw new ImportRowError("ROW_VALIDATION_FAILED", "Branch is outside your permitted scope", "Branch");
  }
  const status = parseImportStatus(values.status);
  const purpose = values.purpose?.trim() || "COURSE_ENQUIRY";
  if (!LEAD_PURPOSE_VALUES.includes(purpose as (typeof LEAD_PURPOSE_VALUES)[number]))
    throw new ImportRowError("ROW_VALIDATION_FAILED", "Purpose is invalid", "purpose");
  const purposeNote = sanitizeTextField("purposeNote", values.purposenote ?? "").trim();

  const branchId = branch.id;

  const autoAssignSelf = await autoAssignToInternalCounsellor(tx, actor);
  let ownerId = actor.userId;
  const ownerEmail = values.owner?.trim();
  if (ownerEmail && !autoAssignSelf) {
    const owner = await tx.user.findFirst({
      where: {
        organizationId: actor.organizationId,
        email: { equals: ownerEmail, mode: "insensitive" },
      },
      select: { id: true },
    });
    if (!owner)
      throw new ImportRowError(
        "ROW_VALIDATION_FAILED",
        "Owner was not found in this organization",
        "owner",
      );
    ownerId = owner.id;
  }

  let assignedToId: string | undefined;
  const assigneeEmail = values.assignedto?.trim();
  if (assigneeEmail && !autoAssignSelf) {
    const assignee = await tx.user.findFirst({
      where: {
        organizationId: actor.organizationId,
        status: "ACTIVE",
        email: { equals: assigneeEmail, mode: "insensitive" },
      },
      select: { id: true },
    });
    if (!assignee)
      throw new ImportRowError(
        "ROW_VALIDATION_FAILED",
        "Assignee must be an active employee in this organization",
        "assignedTo",
      );
    assignedToId = assignee.id;
  } else if (!autoAssignSelf) {
    assignedToId = options.defaultAssignedToId;
    if (assignedToId) {
      const assignee = await tx.user.findFirst({
        where: {
          id: assignedToId,
          organizationId: actor.organizationId,
          status: "ACTIVE",
        },
        select: { id: true },
      });
      if (!assignee)
        throw new ImportRowError(
          "ROW_VALIDATION_FAILED",
          "Default assignee must be an active employee in this organization",
          "assignedTo",
        );
    }
  }
  if (autoAssignSelf) assignedToId = actor.userId;

  const assignmentScope = await permissionScope(tx, actor, "leads:assign");
  const permittedTargets = autoAssignSelf
    ? [actor.userId]
    : assignmentScope === "ALL"
      ? undefined
      : assignmentScope === "SELF"
        ? [actor.userId]
        : assignmentScope === "TEAM"
          ? (
              await tx.teamMember.findMany({
                where: {
                  organizationId: actor.organizationId,
                  team: {
                    members: {
                      some: {
                        userId: actor.userId,
                        organizationId: actor.organizationId,
                      },
                    },
                  },
                },
                select: { userId: true },
              })
            ).map((item) => item.userId)
          : [];
  if (
    ownerId !== actor.userId &&
    (!permittedTargets || !permittedTargets.includes(ownerId))
  )
    throw new ImportRowError(
      "ROW_VALIDATION_FAILED",
      "Owner is outside your permitted assignment scope",
      "owner",
    );
  if (
    assignedToId &&
    (!permittedTargets || !permittedTargets.includes(assignedToId))
  )
    throw new ImportRowError(
      "ROW_VALIDATION_FAILED",
      "Assignee is outside your permitted assignment scope",
      "assignedTo",
    );

  const warnings: string[] = [];
  const additional = parseAdditionalLeadFields(values);
  const name = sanitizeTextField("name", values.name ?? "").trim();
  const emailValue = values.email?.trim() || "";
  const email = emailValue && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailValue) && emailValue.length <= 254 ? emailValue : null;
  if (emailValue && !email) warnings.push("Email: invalid email address; ignored");
  const leadName = name.length <= 160 ? name : "";
  if (name && !leadName) throw new ImportRowError("ROW_VALIDATION_FAILED", "Name must be at most 160 characters", "name");
  const course = sanitizeTextField("course", values.course ?? "");
  const campaign = sanitizeTextField("campaign", values.campaign ?? "");
  const parsed = createCrmLeadSchema.safeParse({
    name: leadName,
    phone: normalizedPhone,
    email,
    course: course.trim() || null,
    source: sourceRecord.worksLike ?? "OTHER",
    purpose,
    purposeNote: purpose === "OTHER" ? (purposeNote || "CSV import") : null,
    ...buildNewImportAttribution(sourceRecord.id, campaign.trim() || null),
    branchId,
    stateId: state.id,
    countryId: state.countryId,
    parentName: additional.parentName,
    dateOfBirth: additional.dateOfBirth,
    gender: additional.gender,
    neetScore: additional.neetScore,
    hsScore: additional.hsScore,
    hsPassYear: additional.hsPassYear,
    address: additional.address,
    alternatePhone: additional.alternatePhone,
    enquiryDate: additional.enquiryDate,
    ownerId,
    assignedToId,
    status,
  });
  if (!parsed.success) {
    const issue = parsed.error.issues[0];
    throw new ImportRowError(
      "ROW_VALIDATION_FAILED",
      issue?.message ?? "Row data is invalid",
      String(issue?.path[0] ?? "row"),
    );
  }

  let nextFollowUpAt: Date | undefined;
  if (values.nextfollowupat?.trim()) {
    nextFollowUpAt = new Date(values.nextfollowupat.trim());
    if (
      !Number.isFinite(nextFollowUpAt.getTime()) ||
      nextFollowUpAt.getTime() <= Date.now()
    )
      throw new ImportRowError(
        "ROW_VALIDATION_FAILED",
        "Follow-up date must be a valid future date",
        "nextFollowUpAt",
      );
  }
  return { input: parsed.data, nextFollowUpAt, warnings };
};

export const parseImportDate = (value: string | undefined, formats: Array<"DD-MM-YYYY" | "YYYY-MM-DD" | "ISO">, field: string): Date | null => {
  if (!value?.trim()) return null;
  const raw = value.trim();
  for (const format of formats) {
    if (format === "ISO") {
      if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(raw)) continue;
      parseImportDate(raw.slice(0, 10), ["YYYY-MM-DD"], field);
      const date = new Date(raw);
      if (!Number.isFinite(date.getTime())) throw new ImportRowError("ROW_VALIDATION_FAILED", `${field} must be a valid ISO date-time`, field);
      return date;
    }
    const match = (format === "DD-MM-YYYY" ? /^(\d{2})-(\d{2})-(\d{4})$/ : /^(\d{4})-(\d{2})-(\d{2})$/).exec(raw);
    if (!match) continue;
    const [, first, second, third] = match;
    const year = +(format === "DD-MM-YYYY" ? third : first);
    const month = +second;
    const day = +(format === "DD-MM-YYYY" ? first : third);
    const date = new Date(Date.UTC(year, month - 1, day));
    if (date.getUTCFullYear() !== year || date.getUTCMonth() !== month - 1 || date.getUTCDate() !== day)
      throw new ImportRowError("ROW_VALIDATION_FAILED", `Date '${raw}' is impossible`, field);
    return date;
  }
  throw new ImportRowError("ROW_VALIDATION_FAILED", `Date '${raw}' must use ${formats.join(" or ")}`, field);
};

type AdditionalLeadFields = {
  parentName: string | null;
  dateOfBirth: Date | null;
  gender: "MALE" | "FEMALE" | "OTHER" | null;
  neetScore: number | null;
  hsScore: number | null;
  hsPassYear: number | null;
  address: string | null;
  alternatePhone: string | null;
  enquiryDate: Date | null;
};

export const parseImportStatus = (raw?: string) => {
  const status = raw?.trim().toUpperCase() || "NEW";
  if (!LEAD_STATUS_VALUES.includes(status as (typeof LEAD_STATUS_VALUES)[number]))
    throw new ImportRowError("ROW_VALIDATION_FAILED", "Status is invalid", "status");
  return status as (typeof LEAD_STATUS_VALUES)[number];
};

export const parseAdditionalLeadFields = (
  values: Record<string, string>,
  now = new Date(),
): AdditionalLeadFields => {
  const dateOfBirth = parseImportDate(values.dateofbirth, ["YYYY-MM-DD"], "dateOfBirth");
  if (dateOfBirth && dateOfBirth.getTime() > Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate()))
    throw new ImportRowError("ROW_VALIDATION_FAILED", "Date of birth cannot be in the future", "dateOfBirth");
  const enquiryDate = parseImportDate(values.enquirydate, ["YYYY-MM-DD", "ISO"], "enquiryDate");
  const parentName = values.parentname?.trim() || null;
  if (parentName && parentName.length > 160)
    throw new ImportRowError("ROW_VALIDATION_FAILED", "Parent name must be at most 160 characters", "parentName");
  const address = values.address?.trim() || null;
  if (address && address.length > 500)
    throw new ImportRowError("ROW_VALIDATION_FAILED", "Address must be at most 500 characters", "address");
  const alternatePhoneValue = values.alternatephone?.trim();
  const alternatePhone = alternatePhoneValue ? normalizeImportPhone(alternatePhoneValue) : null;
  if (alternatePhoneValue && !alternatePhone)
    throw new ImportRowError("ROW_VALIDATION_FAILED", "Alternate phone must be a valid Indian number", "alternatePhone");
  const genderValue = values.gender?.trim().toUpperCase();
  const gender = genderValue || null;
  if (gender && !["MALE", "FEMALE", "OTHER"].includes(gender))
    throw new ImportRowError("ROW_VALIDATION_FAILED", "Gender must be MALE, FEMALE, or OTHER", "gender");
  const score = (key: string, field: string, options: { integer?: boolean; max: number; maxDecimals?: number }) => {
    const raw = values[key]?.trim();
    if (!raw) return null;
    if (!/^\d+(?:\.\d+)?$/.test(raw))
      throw new ImportRowError("ROW_VALIDATION_FAILED", `${field} must be a valid number`, field);
    const value = Number(raw);
    if (!Number.isFinite(value) || value < 0 || value > options.max || (options.integer && !Number.isInteger(value)) || (options.maxDecimals !== undefined && (raw.split(".")[1]?.length ?? 0) > options.maxDecimals))
      throw new ImportRowError("ROW_VALIDATION_FAILED", `${field} is outside the allowed range or precision`, field);
    return value;
  };
  const neetScore = score("neetscore", "neetScore", { integer: true, max: 720 });
  const hsScore = score("hsscore", "hsScore", { max: 100, maxDecimals: 2 });
  const yearRaw = values.hspassyear?.trim();
  const hsPassYear = yearRaw ? Number(yearRaw) : null;
  const currentYear = now.getUTCFullYear();
  if (yearRaw && (!/^\d{4}$/.test(yearRaw) || !Number.isInteger(hsPassYear) || hsPassYear! < 1900 || hsPassYear! > currentYear))
    throw new ImportRowError("ROW_VALIDATION_FAILED", `H.S. Pass Year must be from 1900 through ${currentYear}`, "hsPassYear");
  return { parentName, dateOfBirth, gender: gender as AdditionalLeadFields["gender"], neetScore, hsScore, hsPassYear, address, alternatePhone, enquiryDate };
};

export const duplicateLeadUpdateFields = (
  values: Record<string, string>,
  input: Record<string, unknown>,
  existing: Record<string, unknown>,
) => {
  const fieldKeys: Record<string, string> = {
    parentName: "parentname",
    dateOfBirth: "dateofbirth",
    gender: "gender",
    neetScore: "neetscore",
    hsScore: "hsscore",
    hsPassYear: "hspassyear",
    address: "address",
    alternatePhone: "alternatephone",
    enquiryDate: "enquirydate",
    stateId: "state",
    branchId: "branch",
  };
  return Object.fromEntries(Object.entries(fieldKeys).flatMap(([field, key]) => {
    if (!values[key]?.trim()) return [];
    if (!isImportFieldEmpty(existing[field])) return [];
    return [[field, input[field]]];
  }));
};

export const buildLegacyLeadUpdate = (
  row: StoredRow,
  input: Record<string, unknown>,
  existing: Record<string, unknown>,
) => ({
  ...(row.values.name?.trim() && isImportFieldEmpty(existing.name) ? { name: input.name } : {}),
  ...(row.values.phone?.trim() && isImportFieldEmpty(existing.phone) ? { phone: input.phone } : {}),
  ...(row.values.email?.trim() && isImportFieldEmpty(existing.email) ? { email: row.values.email.trim() } : {}),
  ...duplicateLeadUpdateFields(row.values, input, existing),
  ...(row.values.course?.trim() && isImportFieldEmpty(existing.course) ? { course: input.course } : {}),
  ...(row.values.purpose?.trim() && isImportFieldEmpty(existing.purpose)
    ? { purpose: input.purpose, purposeNote: input.purposeNote }
    : {}),
});

const sanitizeTextField = (field: string, value: string) =>
  ["name", "course", "campaign", "purposeNote"].includes(field) && /^[=+\-@\t\r]/.test(value)
    ? `'${value}`
    : value;

const findDuplicate = async (
  tx: PrismaTypes.TransactionClient,
  actor: RequestActor,
  rowInput: { phone?: unknown; email?: unknown },
) => {
  const normalizedPhone = normalizeImportPhone(rowInput.phone as string | null | undefined);
  const normalizedEmail = normalizeLeadEmail(rowInput.email as string | null | undefined);
  const ids = await findLeadDuplicateIds(tx, actor.organizationId, normalizedPhone, normalizedEmail);
  if (!ids.length) return [];
  return tx.lead.findMany({ where: { id: { in: ids }, organizationId: actor.organizationId }, take: 2 });
};

const processImportRow = async (
  tx: PrismaTypes.TransactionClient,
  actor: RequestActor,
  jobId: string,
  row: StoredRow,
  options: LeadImportOptions,
  seenFileKeys: Set<string>,
  updateScope: RequestActor["scope"],
  dryRun: boolean,
  references: ImportReferences,
  beforeUpdate?: () => Promise<void>,
) => {
  const duplicateInFile = row.duplicateKeys.some((key) =>
    seenFileKeys.has(key),
  );
  if (duplicateInFile)
    throw new ImportRowError(
      "DUPLICATE_IN_FILE",
      "Duplicate phone or email in this file",
      "row",
      "IGNORED",
    );

  const resolved = await validateAndResolveRow(tx, actor, row, options, references);
  const targetState = references.states.find((candidate) => candidate.id === resolved.input.stateId);
  row.duplicateKeys.forEach((key) => seenFileKeys.add(key));
  const duplicates = await findDuplicate(tx, actor, resolved.input);
  if (duplicates.length > 1)
    throw new ImportRowError(
      "DUPLICATE_LEAD",
      "Duplicate phone or email matches existing leads",
      "row",
      "IGNORED",
    );
  const duplicate = duplicates[0];
  if (duplicate) {
    if (options.duplicateMode === "SKIP")
      throw new ImportRowError(
        "DUPLICATE_LEAD",
        "Duplicate phone or email already exists",
        "row",
        "IGNORED",
      );
    const scopedActor = { ...actor, scope: updateScope };
    const updateScopeWhere = await leadScopeWhere(tx, scopedActor);
    const visible = await findVisibleLead(
      tx,
      scopedActor,
      duplicate.id,
      updateScopeWhere,
    );
    if (!visible)
      throw new ImportRowError(
        "DUPLICATE_LEAD",
        "A matching lead was skipped because it is outside your scope",
        "row",
        "IGNORED",
      );

    const updateData = buildLegacyLeadUpdate(
      row,
      resolved.input as Record<string, unknown>,
      duplicate as unknown as Record<string, unknown>,
    );
    const safeUpdate = updateLeadSchema.safeParse(updateData);
    if (!safeUpdate.success) {
      const issue = safeUpdate.error.issues[0];
      throw new ImportRowError(
        "ROW_VALIDATION_FAILED",
        issue?.message ?? "Row data is invalid",
        String(issue?.path[0] ?? "row"),
      );
    }
    const phone = normalizeLeadPhone(safeUpdate.data.phone);
    const email = normalizeLeadEmail(safeUpdate.data.email);
    const updateConflicts = await tx.lead.findFirst({
      where: {
        organizationId: actor.organizationId,
        deletedAt: null,
        id: { not: duplicate.id },
        OR: [
          ...(phone ? [{ normalizedPhone: phone }] : []),
          ...(phone?.length === 10 ? [{ normalizedPhone: `91${phone}` }] : []),
          ...(email ? [{ normalizedEmail: email }] : []),
        ],
      },
      select: { id: true },
    });
    if (updateConflicts)
      throw new ImportRowError(
        "DUPLICATE_LEAD",
        "Updated values match another existing lead",
        "row",
        "IGNORED",
      );
    if (!dryRun) {
      await beforeUpdate?.();
      const updated = await tx.lead.update({
        where: {
          id_organizationId: {
            id: duplicate.id,
            organizationId: actor.organizationId,
          },
        },
        data: {
          ...(safeUpdate.data.name !== undefined
            ? { name: safeUpdate.data.name }
            : {}),
          ...(safeUpdate.data.phone !== undefined
            ? { phone: safeUpdate.data.phone, normalizedPhone: phone }
            : {}),
          ...(safeUpdate.data.email !== undefined
            ? { email: safeUpdate.data.email, normalizedEmail: email }
            : {}),
          ...(safeUpdate.data.course !== undefined
            ? { course: safeUpdate.data.course }
            : {}),
          ...(safeUpdate.data.parentName !== undefined ? { parentName: safeUpdate.data.parentName } : {}),
          ...(safeUpdate.data.dateOfBirth !== undefined ? { dateOfBirth: safeUpdate.data.dateOfBirth } : {}),
          ...(safeUpdate.data.gender !== undefined ? { gender: safeUpdate.data.gender } : {}),
          ...(safeUpdate.data.neetScore !== undefined ? { neetScore: safeUpdate.data.neetScore } : {}),
          ...(safeUpdate.data.hsScore !== undefined ? { hsScore: safeUpdate.data.hsScore } : {}),
          ...(safeUpdate.data.hsPassYear !== undefined ? { hsPassYear: safeUpdate.data.hsPassYear } : {}),
          ...(safeUpdate.data.address !== undefined ? { address: safeUpdate.data.address } : {}),
          ...(safeUpdate.data.alternatePhone !== undefined ? { alternatePhone: safeUpdate.data.alternatePhone } : {}),
          ...(safeUpdate.data.enquiryDate !== undefined ? { enquiryDate: safeUpdate.data.enquiryDate } : {}),
          ...(safeUpdate.data.stateId !== undefined ? { stateId: safeUpdate.data.stateId, ...(targetState ? { countryId: targetState.countryId } : {}) } : {}),
        },
      });
      await tx.leadActivity.create({
        data: {
          organizationId: actor.organizationId,
          leadId: updated.id,
          actorId: actor.userId,
          type: "UPDATED",
          metadata: { action: "IMPORT_UPDATE", jobId },
        },
      });
      if (resolved.nextFollowUpAt) {
        await tx.leadFollowUp.create({
          data: {
            leadId: updated.id,
            organizationId: actor.organizationId,
            employeeId: updated.assignedToId ?? actor.userId,
            scheduledAt: resolved.nextFollowUpAt,
            createdById: actor.userId,
            type: "CALL",
          },
        });
        const next = await tx.leadFollowUp.findFirst({
          where: {
            organizationId: actor.organizationId,
            leadId: updated.id,
            status: "PENDING",
          },
          orderBy: [{ scheduledAt: "asc" }, { id: "asc" }],
          select: { scheduledAt: true },
        });
        await tx.lead.update({
          where: {
            id_organizationId: {
              id: updated.id,
              organizationId: actor.organizationId,
            },
          },
          data: { nextFollowUpAt: next?.scheduledAt ?? null },
        });
      }
    }
    return { counter: dryRun ? ("validated" as const) : ("updated" as const), warnings: resolved.warnings };
  }

  if (
    resolved.nextFollowUpAt &&
    (resolved.input.status === "LOST" || resolved.input.status === "CONVERTED")
  )
    throw new ImportRowError(
      "ROW_VALIDATION_FAILED",
      "Closed leads cannot receive follow-ups",
      "nextFollowUpAt",
    );
  if (!dryRun)
    await createLeadInTransaction(tx, actor, resolved.input, {
      importJobId: jobId,
      nextFollowUpAt: resolved.nextFollowUpAt ?? null,
    });
  return { counter: dryRun ? ("validated" as const) : ("created" as const), warnings: resolved.warnings };
};

export const buildDynamicLeadUpdate = (
  row: StoredRow,
  options: DynamicOptions,
  resolved: DynamicResolved,
  existing: Record<string, unknown>,
): PrismaTypes.LeadUncheckedUpdateInput => {
  const values = row.values;
  const supplied = (field: LeadImportTargetField) =>
    !!options.mapping[field] && !!values[dynamicValueKeys[field]]?.trim();
  const data: Record<string, unknown> = {};
  if (supplied("name") && isImportFieldEmpty(existing.name)) data.name = resolved.input.name;
  if (supplied("phone") && isImportFieldEmpty(existing.phone)) {
    data.phone = resolved.input.phone;
    data.normalizedPhone = normalizeLeadPhone(resolved.input.phone);
  }
  if (supplied("email") && isImportFieldEmpty(existing.email)) {
    data.email = resolved.input.email;
    data.normalizedEmail = normalizeLeadEmail(resolved.input.email);
  }
  if (supplied("course") && isImportFieldEmpty(existing.course)) data.course = resolved.input.course;
  if (supplied("parentName") && isImportFieldEmpty(existing.parentName)) data.parentName = resolved.input.parentName;
  if (supplied("dateOfBirth") && isImportFieldEmpty(existing.dateOfBirth)) data.dateOfBirth = resolved.input.dateOfBirth;
  if (supplied("gender") && isImportFieldEmpty(existing.gender)) data.gender = resolved.input.gender;
  if (supplied("neetScore") && isImportFieldEmpty(existing.neetScore)) data.neetScore = resolved.input.neetScore;
  if (supplied("hsScore") && isImportFieldEmpty(existing.hsScore)) data.hsScore = resolved.input.hsScore;
  if (supplied("hsPassYear") && isImportFieldEmpty(existing.hsPassYear)) data.hsPassYear = resolved.input.hsPassYear;
  if (supplied("address") && isImportFieldEmpty(existing.address)) data.address = resolved.input.address;
  if (supplied("alternatePhone") && isImportFieldEmpty(existing.alternatePhone))
    data.alternatePhone = resolved.input.alternatePhone;
  if (supplied("enquiryDate") && isImportFieldEmpty(existing.enquiryDate)) data.enquiryDate = resolved.input.enquiryDate;
  if ((supplied("state") || supplied("branch")) && isImportFieldEmpty(existing.stateId)) {
    data.stateId = resolved.stateRecord?.id ?? null;
    data.countryId = resolved.stateRecord?.countryId ?? null;
  }
  if (supplied("branch") && isImportFieldEmpty(existing.branchId)) data.branchId = resolved.branchRecord?.id ?? null;
  return data as PrismaTypes.LeadUncheckedUpdateInput;
};

const createDynamicLeadFollowUp = async (
  tx: PrismaTypes.TransactionClient,
  actor: RequestActor,
  leadId: string,
  assigneeId: string | undefined,
  scheduledAt: Date,
) => {
  await tx.leadFollowUp.create({
    data: {
      leadId,
      organizationId: actor.organizationId,
      employeeId: assigneeId ?? actor.userId,
      scheduledAt,
      createdById: actor.userId,
      type: "CALL",
    },
  });
  const next = await tx.leadFollowUp.findFirst({
    where: { organizationId: actor.organizationId, leadId, status: "PENDING" },
    orderBy: [{ scheduledAt: "asc" }, { id: "asc" }],
    select: { scheduledAt: true },
  });
  await tx.lead.update({
    where: { id_organizationId: { id: leadId, organizationId: actor.organizationId } },
    data: { nextFollowUpAt: next?.scheduledAt ?? null },
  });
};

const processDynamicImportRow = async (
  tx: PrismaTypes.TransactionClient,
  actor: RequestActor,
  jobId: string,
  row: StoredRow,
  options: DynamicOptions,
  seenFileKeys: Set<string>,
  updateScope: RequestActor["scope"],
  dryRun: boolean,
  references: DynamicReferences,
  beforeUpdate?: () => Promise<void>,
) => {
  if (row.duplicateKeys.some((key) => seenFileKeys.has(key)))
    throw new ImportRowError(
      "DUPLICATE_IN_FILE",
      "Duplicate phone or email in this file",
      "row",
      "IGNORED",
    );
  const resolved = await validateDynamicRow(tx, actor, row, options, references);
  row.duplicateKeys.forEach((key) => seenFileKeys.add(key));
  const duplicates = await findDuplicate(tx, actor, resolved.input);
  if (duplicates.length > 1)
    throw new ImportRowError(
      "DUPLICATE_LEAD",
      "Duplicate phone or email matches existing leads",
      "row",
      "IGNORED",
    );

  const duplicate = duplicates[0];
  if (duplicate) {
    if (options.duplicateMode === "SKIP")
      throw new ImportRowError(
        "DUPLICATE_LEAD",
        "Duplicate phone or email already exists",
        "row",
        "IGNORED",
      );
    const scopedActor = { ...actor, scope: updateScope };
    const visible = await findVisibleLead(
      tx,
      scopedActor,
      duplicate.id,
      await leadScopeWhere(tx, scopedActor),
    );
    if (!visible)
      throw new ImportRowError(
        "DUPLICATE_LEAD",
        "A matching lead was skipped because it is outside your scope",
        "row",
        "IGNORED",
      );
    const update = buildDynamicLeadUpdate(
      row,
      options,
      resolved,
      duplicate as unknown as Record<string, unknown>,
    );
    const phone = update.normalizedPhone as string | null | undefined;
    const email = update.normalizedEmail as string | null | undefined;
    const updateConflicts = await tx.lead.findFirst({
      where: {
        organizationId: actor.organizationId,
        deletedAt: null,
        id: { not: duplicate.id },
        OR: [
          ...(phone ? [{ normalizedPhone: phone }] : []),
          ...(email ? [{ normalizedEmail: email }] : []),
        ],
      },
      select: { id: true },
    });
    if (updateConflicts)
      throw new ImportRowError(
        "DUPLICATE_LEAD",
        "Updated values match another existing lead",
        "row",
        "IGNORED",
      );
    if (!dryRun) {
      await beforeUpdate?.();
      const updated = await tx.lead.update({
        where: {
          id_organizationId: { id: duplicate.id, organizationId: actor.organizationId },
        },
        data: update,
      });
      await tx.leadActivity.create({
        data: {
          organizationId: actor.organizationId,
          leadId: updated.id,
          actorId: actor.userId,
          type: "UPDATED",
          metadata: { action: "IMPORT_UPDATE", jobId },
        },
      });
      if (resolved.nextFollowUpAt)
        await createDynamicLeadFollowUp(
          tx,
          actor,
          updated.id,
          updated.assignedToId ?? actor.userId,
          resolved.nextFollowUpAt,
        );
    }
    return { counter: dryRun ? ("validated" as const) : ("updated" as const), warnings: resolved.warnings };
  }

  if (!dryRun) {
    const created = await createLeadInTransaction(
      tx,
      actor,
      resolved.input as never,
      {
        importJobId: jobId,
        nextFollowUpAt: resolved.nextFollowUpAt ?? null,
      },
    );
    const rowUpdates: PrismaTypes.LeadUncheckedUpdateInput = {
      source: importLeadSourceKind(resolved.sourceRecord?.code, resolved.sourceRecord?.worksLike),
    };
    if (resolved.statusRecord) rowUpdates.statusId = resolved.statusRecord.id;
    if (resolved.youTuberRecord) rowUpdates.youTuberId = resolved.youTuberRecord.id;
    if (resolved.stateRecord) {
      rowUpdates.stateId = resolved.stateRecord.id;
      rowUpdates.countryId = resolved.stateRecord.countryId;
    }
    await tx.lead.update({
      where: {
        id_organizationId: { id: created.id, organizationId: actor.organizationId },
      },
      data: rowUpdates,
    });
  }
  return { counter: dryRun ? ("validated" as const) : ("created" as const), warnings: resolved.warnings };
};

/** True when an earlier job already imported this exact file. Dry runs do not count. */
const isRepeatedImportFile = async (
  tx: PrismaTypes.TransactionClient,
  organizationId: string,
  jobId: string,
  fileHash: string | null,
) => {
  if (!fileHash) return false;
  const earlier = await tx.leadImportJob.findMany({
    where: { organizationId, id: { not: jobId }, fileHash, startedAt: { not: null } },
    select: { options: true },
  });
  return earlier.some(({ options }) =>
    !(options && typeof options === "object" && !Array.isArray(options) && options.dryRun === true));
};

/** Import cells that look like formulas are stored with a leading quote. The clash history shows what was typed. */
const typedValue = (value: string | undefined) => value?.replace(/^'(?=[=+\-@\t\r])/, "");

/** Counts a blocked row. Its own savepoint keeps a failure here from affecting the import. */
const recordImportClash = async (tx: PrismaTypes.TransactionClient, actor: RequestActor, row: StoredRow) => {
  const phone = row.values.phone ?? row.values.phonenumber;
  await tx.$executeRaw`SAVEPOINT lead_import_clash`;
  try {
    await recordLeadClash(tx, {
      organizationId: actor.organizationId,
      workspaceType: actor.workspaceType,
      channel: "CSV_IMPORT",
      attemptedById: actor.userId,
      normalizedPhone: normalizeImportPhone(phone),
      normalizedEmail: normalizeLeadEmail(typedValue(row.values.email)),
      submitted: {
        name: typedValue(row.values.name),
        phone: typedValue(phone),
        email: typedValue(row.values.email),
        course: typedValue(row.values.course),
        campaign: typedValue(row.values.campaign),
      },
    });
  } catch (error) {
    await tx.$executeRaw`ROLLBACK TO SAVEPOINT lead_import_clash`;
    logClashFailure(actor.organizationId, error);
  }
  await tx.$executeRaw`RELEASE SAVEPOINT lead_import_clash`;
};

export const claimQueuedLeadImport = (organizationId: string) =>
  tenantTransaction(organizationId, async (tx) => {
    const job = await tx.leadImportJob.findFirst({
      where: { organizationId, status: "QUEUED" },
      orderBy: { createdAt: "asc" },
      select: { id: true },
    });
    if (!job) return null;
    const claim = await tx.leadImportJob.updateMany({
      where: { id: job.id, organizationId, status: "QUEUED" },
      data: { status: "PROCESSING", startedAt: new Date() },
    });
    return claim.count ? job.id : null;
  });

export const recoverStaleLeadImports = (organizationId: string) =>
  tenantTransaction(organizationId, async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${organizationId}, 0))`;
    const staleBefore = new Date(Date.now() - 5 * 60 * 1000);
    await tx.leadImportJob.updateMany({
      where: {
        organizationId,
        status: "PROCESSING",
        startedAt: { lt: staleBefore },
      },
      data: { status: "QUEUED", startedAt: null },
    });
  });

export const processLeadImport = async (
  organizationId: string,
  jobId: string,
) => {
  await tenantTransaction(organizationId, async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtextextended(${organizationId}, 0))`;
  });
  const state = await tenantTransaction(organizationId, async (tx) => {
    const organization = await tx.organization.findUnique({
      where: { id: organizationId },
      select: { workspaceType: true },
    });
    if (!organization) return { error: "Organization is unavailable" } as const;
    const job = await tx.leadImportJob.findFirst({
      where: { id: jobId, organizationId, status: "PROCESSING" },
      select: { id: true, createdBy: true, options: true, fileHash: true },
    });
    if (!job || !job.createdBy) return null;
    const user = await tx.user.findFirst({
      where: { id: job.createdBy, organizationId, status: "ACTIVE" },
      select: { id: true },
    });
    if (!user) return { error: "Import creator is no longer active" } as const;
    const actor: RequestActor = {
      organizationId,
      userId: user.id,
      workspaceType: organization.workspaceType,
      scope: "NONE",
    };
    actor.scope = await permissionScope(tx, actor, "leads:create");
    const updateScope = await permissionScope(tx, actor, "leads:update");
    const options =
      job.options &&
      typeof job.options === "object" &&
      !Array.isArray(job.options)
        ? (job.options as Record<string, PrismaTypes.JsonValue>)
        : {};
    const parsedDraft = leadImportDraftOptionsSchema.safeParse(options);
    const isDynamic =
      parsedDraft.success && parsedDraft.data.mode === DYNAMIC_IMPORT_MODE;
    let dynamicConfig: DynamicOptions | null = null;
    if (isDynamic && parsedDraft.success) {
      const parsedConfig = leadImportDynamicConfigSchema.safeParse({
        mapping: parsedDraft.data.mapping ?? {},
        requiredFields: parsedDraft.data.requiredFields,
        phoneValidation: parsedDraft.data.phoneValidation,
        duplicateMode: parsedDraft.data.duplicateMode,
        defaultAssignedToId: parsedDraft.data.defaultAssignedToId,
        dryRun: parsedDraft.data.dryRun,
      });
      if (!parsedConfig.success) return { error: "Import options are invalid" } as const;
      dynamicConfig = parsedConfig.data;
    }
    const normalizedOptions = importOptionsSchema.safeParse({
      duplicateMode: dynamicConfig?.duplicateMode ?? options.duplicateMode,
      defaultAssignedToId:
        dynamicConfig?.defaultAssignedToId ?? options.defaultAssignedToId ?? undefined,
      dryRun: dynamicConfig?.dryRun ?? options.dryRun,
    });
    if (!normalizedOptions.success)
      return { error: "Import options are invalid" } as const;
    if (actor.scope === "NONE")
      return {
        error: "Lead creation permission is no longer available",
      } as const;
    if (
      normalizedOptions.data.duplicateMode === "UPDATE" &&
      updateScope === "NONE"
    )
      return {
        error: "Lead update permission is no longer available",
      } as const;
    const [rows, sources, states, branches, dynamicReferences] = await Promise.all([
      tx.leadImportRow.findMany({
        where: { jobId },
        orderBy: { rowNumber: "asc" },
        select: { id: true, rowNumber: true, payload: true, status: true, errorDetails: true },
      }),
      tx.leadSource.findMany({ where: { organizationId, isActive: true }, select: { id: true, organizationId: true, code: true, name: true, isActive: true, worksLike: true } }),
      tx.state.findMany({ select: { id: true, name: true, countryId: true, isActive: true } }),
      tx.branch.findMany({ where: { organizationId }, select: { id: true, branchName: true, stateId: true, isActive: true } }),
      isDynamic ? loadDynamicReferences(tx, actor) : Promise.resolve(null),
    ]);
    const common = {
      actor,
      updateScope,
      repeatedFile: isClashWorkspace(organization.workspaceType)
        && await isRepeatedImportFile(tx, organizationId, jobId, job.fileHash),
      rows: rows.map((row) => ({
        id: row.id,
        ...parseStoredRow(row.payload, row.rowNumber),
        status: row.status,
        errorDetails: row.errorDetails,
      })),
    };
    if (isDynamic && dynamicConfig && dynamicReferences)
      return {
        mode: "dynamic" as const,
        ...common,
        options: dynamicConfig,
        references: dynamicReferences,
      };
    return {
      mode: "legacy" as const,
      ...common,
      options: normalizedOptions.data,
      references: { sources, states, branches },
    };
  });

  if (!state) return;
  if ("error" in state && state.error) {
    await finishLeadImport(organizationId, jobId, "FAILED", state.error);
    return;
  }

  const seenFileKeys = new Set<string>();
  const recordsClashes = isClashWorkspace(state.actor.workspaceType);
  // After a restart, a repeat of an already blocked row must still count as a repeat inside the file.
  const doneRows = state.rows.filter((row) => row.status === "SUCCEEDED"
    || (recordsClashes && row.status === "IGNORED" && !row.errorDetails?.includes("DUPLICATE_IN_FILE")));
  const countsAttempts = recordsClashes && !state.options.dryRun && !state.repeatedFile;
  for (const row of doneRows)
    row.duplicateKeys.forEach((key) => seenFileKeys.add(key));

  try {
    while (true) {
      const batch = await tenantTransaction(organizationId, (tx) =>
        tx.leadImportRow.findMany({
          where: { jobId, status: "PENDING" },
          orderBy: { rowNumber: "asc" },
          take: 100,
          select: { id: true, rowNumber: true, payload: true },
        }),
      );
      if (!batch.length) break;
      await tenantTransaction(organizationId, async (tx) => {
        let created = 0;
        let updated = 0;
        let skipped = 0;
        let clashed = 0;
        let failed = 0;
        for (const stored of batch) {
          const row = parseStoredRow(stored.payload, stored.rowNumber);
          const beforeUpdate = countsAttempts ? () => recordImportClash(tx, state.actor, row) : undefined;
          await tx.$executeRaw`SAVEPOINT lead_import_row`;
          try {
            const result =
              state.mode === "dynamic"
                ? await processDynamicImportRow(
                    tx,
                    state.actor,
                    jobId,
                    row,
                    state.options,
                    seenFileKeys,
                    state.updateScope,
                    state.options.dryRun,
                    state.references,
                    beforeUpdate,
                  )
                : await processImportRow(
                    tx,
                    state.actor,
                    jobId,
                    row,
                    state.options,
                    seenFileKeys,
                    state.updateScope,
                    state.options.dryRun,
                    state.references,
                    beforeUpdate,
                  );
            row.warnings = result.warnings;
            if (result.counter === "created") created += 1;
            else if (result.counter === "updated") updated += 1;
            await tx.leadImportRow.update({
              where: { id: stored.id },
              data: { status: "SUCCEEDED", payload: rowPayload(row, true) },
            });
            await tx.$executeRaw`RELEASE SAVEPOINT lead_import_row`;
          } catch (error) {
            await tx.$executeRaw`ROLLBACK TO SAVEPOINT lead_import_row`;
            await tx.$executeRaw`RELEASE SAVEPOINT lead_import_row`;
            let issue: {
              code: string;
              message: string;
              field: string;
              column?: string;
              rowStatus: "FAILED" | "IGNORED";
            };
            if (error instanceof ImportRowError) issue = rowFailure(error);
            else if (
              (error &&
              typeof error === "object" &&
              "code" in error &&
              error.code === "P2002") ||
              // Someone added the same lead while this row was being processed.
              (recordsClashes && isDuplicateLeadError(error))
            )
              issue = {
                code: "DUPLICATE_LEAD",
                message: "Duplicate phone or email already exists",
                field: "row",
                rowStatus: "IGNORED",
              };
            else if (
              error &&
              typeof error === "object" &&
              "code" in error &&
              error.code === "P2003"
            )
              issue = {
                code: "ROW_VALIDATION_FAILED",
                message: "A referenced record is invalid",
                field: "reference",
                rowStatus: recordsClashes ? "FAILED" : "IGNORED",
              };
            else throw error;
            if (issue.rowStatus === "IGNORED") skipped += 1;
            else failed += 1;
            if (recordsClashes && issue.code === "DUPLICATE_LEAD") {
              issue.message = CLASH_MESSAGE;
              clashed += 1;
              if (countsAttempts) await recordImportClash(tx, state.actor, row);
            }
            await tx.leadImportRow.update({
              where: { id: stored.id },
              data: {
                status: issue.rowStatus === "IGNORED" ? "IGNORED" : "FAILED",
                payload: rowPayload(row),
    errorDetails: JSON.stringify({
                  field: issue.field,
                  column: issue.column ?? issue.field,
                  value: row.values[normalizeImportHeader(issue.column ?? issue.field)] ?? "",
                  code: issue.code,
                  message: issue.message,
                }),
              },
            });
          }
        }
        await tx.leadImportJob.update({
          where: { id: jobId },
          data: {
            startedAt: new Date(),
            createdCount: { increment: created },
            updatedCount: { increment: updated },
            skippedCount: { increment: skipped },
            ...(clashed ? { clashedCount: { increment: clashed } } : {}),
            failedCount: { increment: failed },
          },
        });
      });
    }
    const result = await tenantTransaction(organizationId, async (tx) => {
      const job = await tx.leadImportJob.findFirst({
        where: { id: jobId, organizationId },
        select: {
          createdBy: true,
          createdCount: true,
          updatedCount: true,
          skippedCount: true,
          failedCount: true,
        },
      });
      if (!job) return "FAILED" as const;
      const status =
        job.failedCount || job.skippedCount
          ? "COMPLETED_WITH_ERRORS"
          : "COMPLETED";
      await tx.leadImportJob.update({
        where: { id: jobId },
        data: { status, finishedAt: new Date(), completedAt: new Date() },
      });
      await tx.auditLog.create({
        data: {
          organizationId,
          actorUserId: job.createdBy,
          action: "leads.import.completed",
          recordType: "LeadImportJob",
          recordId: jobId,
          metadata: {
            status,
            created: job.createdCount,
            updated: job.updatedCount,
            skipped: job.skippedCount,
            failed: job.failedCount,
          },
        },
      });
      return status;
    });
    return result;
  } catch (error) {
    try {
      await finishLeadImport(
        organizationId,
        jobId,
        "FAILED",
        "Import could not be completed",
      );
    } catch (finishError) {
      console.error("Lead import job finalization failed", {
        organizationId,
        jobId,
        errorCode: prismaErrorCode(finishError),
      });
    }
    console.error("Lead import worker failed", {
      organizationId,
      jobId,
      errorCode: prismaErrorCode(error),
      errorName: error instanceof Error ? error.name : "UnknownError",
    });
  }
};

const prismaErrorCode = (error: unknown) =>
  error &&
  typeof error === "object" &&
  "code" in error &&
  typeof error.code === "string"
    ? error.code
    : "UNKNOWN";

const finishLeadImport = (
  organizationId: string,
  jobId: string,
  status: "FAILED",
  reason: string,
) =>
  tenantTransaction(organizationId, async (tx) => {
    const job = await tx.leadImportJob.findFirst({
      where: { id: jobId, organizationId },
      select: {
        createdBy: true,
        createdCount: true,
        updatedCount: true,
        skippedCount: true,
        failedCount: true,
      },
    });
    if (!job) return;
    await tx.leadImportJob.update({
      where: { id: jobId },
      data: { status, finishedAt: new Date(), completedAt: new Date() },
    });
    await tx.auditLog.create({
      data: {
        organizationId,
        actorUserId: job.createdBy,
        action: "leads.import.failed",
        recordType: "LeadImportJob",
        recordId: jobId,
        metadata: {
          status,
          reason,
          created: job.createdCount,
          updated: job.updatedCount,
          skipped: job.skippedCount,
          failed: job.failedCount,
        },
      },
    });
  });

export const optionsFromStored = (value: PrismaTypes.JsonValue) => {
  const options =
    value && typeof value === "object" && !Array.isArray(value)
      ? (value as Record<string, PrismaTypes.JsonValue>)
      : {};
  return importOptionsSchema.parse({
    duplicateMode: options.duplicateMode,
    defaultAssignedToId: options.defaultAssignedToId ?? undefined,
    dryRun: options.dryRun,
  });
};
