import { z } from "zod";
import { emailSchema } from "./auth.ts";

export const LEAD_STATUS_VALUES = [
  "NEW",
  "CONTACTED",
  "QUALIFIED",
  "FOLLOW_UP",
  "INVALID",
  "CONVERTED",
  "LOST",
  "NOT_SURE",
] as const;

export const LEAD_SOURCE_VALUES = [
  "MANUAL",
  "WEBSITE",
  "ADS",
  "WHATSAPP",
  "META_ADS",
  "REFERRAL",
  "OTHER",
] as const;
export const LEAD_PURPOSE_VALUES = ["COURSE_ENQUIRY", "ADMISSION", "FEES_PRICING", "DEMO_REQUEST", "CALLBACK_REQUEST", "OTHER"] as const;
export const FOLLOW_UP_TYPE_VALUES = ["CALL", "EMAIL", "WHATSAPP", "MEETING", "SECOND_CALL"] as const;
export const CALL_OUTCOME_VALUES = ["CALL_PICKUP", "SWITCH_OFF", "NOT_REACHABLE", "NOT_ANSWERING", "NUMBER_DOES_NOT_EXIST", "INCOMING_NOT_AVAILABLE", "LEAD_DECLINE", "OTHER"] as const;
/** What the lead said when the call was picked up. */
export const LEAD_RESPONSE_VALUES = ["INTERESTED", "NOT_SURE", "NOT_INTERESTED", "CALL_LATER"] as const;
/** Ready-made lead lists behind the Lead Manager dashboard cards. */
export const LEAD_VIEW_VALUES = ["UNTOUCHED", "INTERESTED", "NOT_SURE", "NOT_INTERESTED", "NOT_PICKED", "REMINDER_TODAY", "OVERDUE", "REGISTERED", "CANCELLED", "REFERRAL"] as const;
export type LeadView = (typeof LEAD_VIEW_VALUES)[number];
export const FOLLOW_UP_STATUS_VALUES = ["PENDING", "COMPLETED", "CANCELLED", "MISSED"] as const;

export const LEAD_ACTIVITY_VALUES = [
  "CREATED",
  "UPDATED",
  "STATUS_CHANGED",
  "ASSIGNED",
  "REASSIGNED",
  "NOTE_ADDED",
  "FOLLOW_UP_SET",
  "MARKED_LOST",
] as const;

const phoneSchema = z
  .string()
  .min(10)
  .max(24)
  .regex(/^\+?[()\-\s0-9]+$/)
  .refine((value) => {
    const digits = value.replace(/\D/g, "");
    return digits.length === 10 || (digits.length === 11 && digits.startsWith("0")) || (digits.length === 12 && digits.startsWith("91"));
  }, "Phone must be a 10-digit Indian number, optionally prefixed by 0 or +91");

const optionalText = (max: number) => z.string().trim().max(max).nullish();
const optionalId = z.string().trim().min(1).max(128).optional();
/** The code of an option the workspace added. It is sent beside the built-in value it works like, and null means the built-in option. */
const addedOption = z.string().trim().min(1).max(100).nullable().optional();
const needsBuiltInValue = (input: Record<string, unknown>, ctx: z.RefinementCtx) => {
  for (const field of ["status", "source", "purpose"])
    if (input[`${field}Option`] !== undefined && input[field] === undefined)
      ctx.addIssue({ code: "custom", path: [field], message: `Send ${field} together with ${field}Option` });
};
const isCalendarDate = (value: string) => {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(value);
  if (!match) return false;
  const [, year, month, day] = match.map(Number);
  const date = new Date(Date.UTC(year, month - 1, day));
  return date.getUTCFullYear() === year && date.getUTCMonth() === month - 1 && date.getUTCDate() === day;
};
const isIsoDateTime = (value: string) =>
  /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?(?:Z|[+-]\d{2}:\d{2})$/.test(value) &&
  isCalendarDate(value.slice(0, 10)) &&
  Number.isFinite(Date.parse(value));
const dateInput = (dateOnly: boolean) => z.union([
  z.date(),
  z.string()
    .refine((value) => isCalendarDate(value) || (!dateOnly && isIsoDateTime(value)), "Date must be a valid calendar date or ISO date-time")
    .transform((value) => new Date(value)),
]);
const genderInput = z.preprocess(
  (value) => typeof value === "string" ? value.trim().toUpperCase() : value,
  z.enum(["MALE", "FEMALE", "OTHER"]),
);
const hsScoreSchema = z.number().min(0).max(100).refine(
  (value) => Math.abs(value * 100 - Math.round(value * 100)) < 1e-8,
  "H.S. Score may have at most two decimal places",
);
const passYearSchema = z.number().int().min(1900).max(new Date().getUTCFullYear());

export const createCrmLeadSchema = z
  .object({
    name: z.string().trim().max(160).default(""),
    phone: phoneSchema.nullish(),
    email: emailSchema.nullish(),
    course: optionalText(160),
    source: z.enum(LEAD_SOURCE_VALUES),
    purpose: z.enum(LEAD_PURPOSE_VALUES),
    purposeNote: optionalText(500),
    campaign: optionalText(160),
    parentName: optionalText(160),
    dateOfBirth: dateInput(true).nullable().optional(),
    gender: genderInput.nullable().optional(),
    neetScore: z.number().int().min(0).max(720).nullable().optional(),
    hsScore: hsScoreSchema.nullable().optional(),
    hsPassYear: passYearSchema.nullable().optional(),
    address: optionalText(500),
    alternatePhone: phoneSchema.nullish(),
    enquiryDate: dateInput(false).nullable().optional(),
    stateId: optionalId,
    sourceId: optionalId,
    branchId: optionalId,
    areaName: optionalText(160),
    pincode: z.string().trim().max(16).nullish(),
    ownerId: optionalId,
    assignedToId: optionalId,
    status: z.enum(LEAD_STATUS_VALUES).default("NEW"),
    sourceOption: addedOption,
    purposeOption: addedOption,
  })
  .strict()
  .superRefine((input, ctx) => {
    if (!input.phone && !input.email)
      ctx.addIssue({ code: "custom", path: ["phone"], message: "Provide a phone number or email" });
    if (input.purpose === "OTHER" && !input.purposeNote?.trim()) ctx.addIssue({ code: "custom", path: ["purposeNote"], message: "Purpose note is required when purpose is OTHER" });
    if (input.purpose !== "OTHER" && input.purposeNote) ctx.addIssue({ code: "custom", path: ["purposeNote"], message: "Purpose note is only allowed when purpose is OTHER" });
  });

export const leadImportOptionsSchema = z
  .object({
    duplicateMode: z.enum(["SKIP", "UPDATE"]).default("SKIP"),
    defaultAssignedToId: optionalId,
    dryRun: z.boolean().default(false),
  })
  .strict();

// Dynamic CSV import targets are organization row IDs, never Lead enums.
// purpose, priority, lifecycleStatus and enum source are intentionally absent.
export const LEAD_IMPORT_TARGET_FIELDS = [
  "phone", "name", "email", "course", "campaign", "parentName", "dateOfBirth",
  "gender", "neetScore", "hsScore", "hsPassYear", "address", "alternatePhone",
  "enquiryDate", "state", "source", "branch", "areaName", "pincode", "status", "youTuber", "owner",
  "assignedTo", "nextFollowUpAt",
] as const;
export type LeadImportTargetField = (typeof LEAD_IMPORT_TARGET_FIELDS)[number];

export const leadImportTargetFieldSchema = z.enum(LEAD_IMPORT_TARGET_FIELDS);
/** Every imported lead needs these, whatever else a workspace requires. */
export const LEAD_IMPORT_MANDATORY_FIELDS = ["name", "phone", "source"] as const satisfies readonly LeadImportTargetField[];
export const leadImportRequiredFieldsSchema = z
  .array(leadImportTargetFieldSchema)
  .max(LEAD_IMPORT_TARGET_FIELDS.length)
  .refine((fields) => new Set(fields).size === fields.length, "Required fields must be unique")
  .default([...LEAD_IMPORT_MANDATORY_FIELDS]);

export const leadImportPhoneValidationSchema = z.enum([
  "INDIAN_STANDARD",
  "INDIAN_STRICT",
]);
export type LeadImportPhoneValidation = z.infer<typeof leadImportPhoneValidationSchema>;

export const leadImportReferenceMatchSchema = z.enum(["id", "name"]);
export const leadImportMappingEntrySchema = z.object({
  column: z.number().int().min(0),
  match: leadImportReferenceMatchSchema.default("name"),
});
const leadImportMappingShape = Object.fromEntries(
  LEAD_IMPORT_TARGET_FIELDS.map((field) => [field, leadImportMappingEntrySchema.optional()]),
) as Record<LeadImportTargetField, z.ZodOptional<typeof leadImportMappingEntrySchema>>;
export const leadImportMappingSchema = z
  .object(leadImportMappingShape)
  .strict()
  .refine((mapping) => {
    const columns = Object.values(mapping)
      .filter((entry): entry is z.infer<typeof leadImportMappingEntrySchema> => !!entry)
      .map((entry) => entry.column);
    return new Set(columns).size === columns.length;
  }, "Each CSV column can be mapped only once");

export const leadImportDynamicConfigSchema = z
  .object({
    mapping: leadImportMappingSchema,
    requiredFields: leadImportRequiredFieldsSchema,
    phoneValidation: leadImportPhoneValidationSchema.default("INDIAN_STANDARD"),
    duplicateMode: z.enum(["SKIP", "UPDATE"]).default("SKIP"),
    defaultAssignedToId: optionalId,
    dryRun: z.boolean().default(false),
  })
  .strict();
export type LeadImportDynamicConfig = z.infer<typeof leadImportDynamicConfigSchema>;

export const LEAD_IMPORT_MAX_ROWS = 5000;
export const LEAD_IMPORT_DRAFT_TTL_MS = 24 * 60 * 60 * 1000;
export const leadImportDraftOptionsSchema = z.object({
  schemaVersion: z.literal(2),
  mode: z.literal("dynamic"),
  stage: z.enum(["draft", "ready", "queued"]),
  headers: z.array(z.object({
    index: z.number().int().min(0),
    label: z.string().max(255),
  })).max(500),
  rows: z.array(z.object({
    rowNumber: z.number().int().min(1),
    values: z.record(z.string(), z.string()),
  })).max(LEAD_IMPORT_MAX_ROWS),
  mapping: leadImportMappingSchema.nullable(),
  requiredFields: leadImportRequiredFieldsSchema,
  phoneValidation: leadImportPhoneValidationSchema,
  duplicateMode: z.enum(["SKIP", "UPDATE"]),
  defaultAssignedToId: optionalId,
  dryRun: z.boolean(),
  warnings: z.array(z.string()),
});
export type LeadImportDraftOptions = z.infer<typeof leadImportDraftOptionsSchema>;

export const createInternalImportLeadSchema = z
  .object({
    name: z.string().trim().max(160).default(""),
    phone: phoneSchema.nullish(),
    email: emailSchema.nullish(),
    course: optionalText(160),
    campaign: optionalText(160),
    parentName: optionalText(160),
    dateOfBirth: dateInput(true).nullable().optional(),
    gender: genderInput.nullable().optional(),
    neetScore: z.number().int().min(0).max(720).nullable().optional(),
    hsScore: hsScoreSchema.nullable().optional(),
    hsPassYear: passYearSchema.nullable().optional(),
    address: optionalText(500),
    alternatePhone: phoneSchema.nullish(),
    enquiryDate: dateInput(false).nullable().optional(),
    stateId: optionalId,
    areaName: optionalText(160),
    pincode: z.string().trim().max(16).nullish(),
    sourceId: optionalId,
    branchId: optionalId,
    ownerId: optionalId,
    assignedToId: optionalId,
    statusId: optionalId,
    youTuberId: optionalId,
  })
  .strict()
  .superRefine((input, ctx) => {
    if (!input.phone && !input.email)
      ctx.addIssue({ code: "custom", path: ["phone"], message: "Provide a phone number or email" });
  });

const patchStatusValues = LEAD_STATUS_VALUES.filter((status) => status !== "INVALID") as Exclude<(typeof LEAD_STATUS_VALUES)[number], "INVALID">[];

export const updateLeadSchema = z
  .object({
    name: z.string().trim().max(160).optional(),
    phone: phoneSchema.nullish(),
    email: emailSchema.nullish(),
    course: optionalText(160),
    source: z.enum(LEAD_SOURCE_VALUES).optional(),
    campaign: optionalText(160),
    parentName: optionalText(160),
    dateOfBirth: dateInput(true).nullable().optional(),
    gender: genderInput.nullable().optional(),
    neetScore: z.number().int().min(0).max(720).nullable().optional(),
    hsScore: hsScoreSchema.nullable().optional(),
    hsPassYear: passYearSchema.nullable().optional(),
    address: optionalText(500),
    alternatePhone: phoneSchema.nullish(),
    enquiryDate: dateInput(false).nullable().optional(),
    stateId: optionalId,
    sourceId: optionalId,
    areaName: optionalText(160),
    pincode: z.string().trim().max(16).nullish(),
    purpose: z.enum(LEAD_PURPOSE_VALUES).optional(),
    purposeNote: optionalText(500),
    lostReason: z.string().trim().min(1).max(500).optional(),
    status: z
      .enum(patchStatusValues, {
        error: "Invalid lead status",
      })
      .optional(),
    nextFollowUpAt: z.coerce.date().nullable().optional(),
    statusOption: addedOption,
    sourceOption: addedOption,
    purposeOption: addedOption,
  })
  .strict()
  .superRefine((input, ctx) => {
    needsBuiltInValue(input, ctx);
    if (input.purpose === "OTHER" && !input.purposeNote?.trim()) ctx.addIssue({ code: "custom", path: ["purposeNote"], message: "Purpose note is required when purpose is OTHER" });
    if (input.purpose && input.purpose !== "OTHER" && input.purposeNote) ctx.addIssue({ code: "custom", path: ["purposeNote"], message: "Purpose note is only allowed when purpose is OTHER" });
    if (input.status === "LOST" && !input.lostReason?.trim()) ctx.addIssue({ code: "custom", path: ["lostReason"], message: "Lost reason is required" });
    if (input.status !== "LOST" && input.lostReason !== undefined) ctx.addIssue({ code: "custom", path: ["lostReason"], message: "Lost reason is only allowed when setting status to LOST" });
  })
  .refine(
    (input) => Object.values(input).some((value) => value !== undefined),
    {
      message: "At least one lead field must be provided",
    },
  );

export const assignLeadSchema = z
  .object({
    assignedToId: z.string().trim().min(1).max(128),
    reason: optionalText(500),
  })
  .strict();

const bulkLeadIds = z
  .array(z.string().trim().min(1).max(128))
  .min(1)
  .max(100)
  .refine((ids) => new Set(ids).size === ids.length, "Lead IDs must be unique");

export const bulkAssignLeadsSchema = z
  .object({
    leadIds: bulkLeadIds,
    assignedToId: z.string().trim().min(1).max(128),
    reason: optionalText(500),
  })
  .strict();

export const bulkUpdateLeadStatusSchema = z
  .object({
    leadIds: bulkLeadIds,
    status: z.enum(LEAD_STATUS_VALUES.filter((status) => status !== "LOST" && status !== "INVALID") as Exclude<(typeof LEAD_STATUS_VALUES)[number], "LOST" | "INVALID">[], {
      error: "LOST status cannot be set in a bulk update",
    }),
    statusOption: addedOption,
  })
  .strict();

export const markLeadLostSchema = z
  .object({
    lostReason: z.string().trim().min(1).max(500),
  })
  .strict();

export const listLeadsQuerySchema = z
  .object({
    id: optionalId,
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
    search: z.string().trim().max(200).optional(),
    status: z.enum(LEAD_STATUS_VALUES).optional(),
    purpose: z.enum(LEAD_PURPOSE_VALUES).optional(),
    source: z.enum(LEAD_SOURCE_VALUES).optional(),
    /** Codes of added options. `status` and `source` also find the leads whose added option works like them. */
    statusOption: optionalId,
    sourceOption: optionalId,
    campaign: z.string().trim().max(160).optional(),
    branchId: optionalId,
    assignedToId: optionalId,
    view: z.enum(LEAD_VIEW_VALUES).optional(),
    dateFrom: z.coerce.date().optional(),
    dateTo: z.coerce.date().optional(),
    sortBy: z.enum(["createdAt", "nextFollowUpAt"]).default("createdAt"),
    sortOrder: z.enum(["asc", "desc"]).default("desc"),
  })
  .strict();

export const leadStatsQuerySchema = z
  .object({
    dateFrom: z.coerce.date().optional(),
    dateTo: z.coerce.date().optional(),
    branchId: optionalId,
    source: z.enum(LEAD_SOURCE_VALUES).optional(),
    campaign: z.string().trim().max(160).optional(),
  })
  .strict()
  .refine(
    ({ dateFrom, dateTo }) =>
      !dateFrom || !dateTo || dateFrom.getTime() <= dateTo.getTime(),
    { path: ["dateTo"], message: "End date must be on or after start date" },
  )
  .refine(
    ({ dateFrom, dateTo }) =>
      !dateFrom ||
      !dateTo ||
      dateTo.getTime() - dateFrom.getTime() <= 366 * 24 * 60 * 60 * 1000,
    { path: ["dateTo"], message: "Date range cannot exceed 366 days" },
  );

export const leadIdParamSchema = z.object({
  id: z.string().trim().min(1).max(128),
});

const paginationQuery = {
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
};

/** Where a blocked duplicate came from. INTERNAL workspaces only. */
export const LEAD_CLASH_CHANNEL_VALUES = ["MANUAL", "CSV_IMPORT", "META", "GOOGLE", "WHATSAPP", "WEBSITE"] as const;
export const LEAD_CLASH_MATCH_VALUES = ["PHONE", "EMAIL", "PHONE_AND_EMAIL"] as const;

export const listLeadClashesQuerySchema = z
  .object({
    ...paginationQuery,
    search: z.string().trim().max(200).optional(),
    channel: z.enum(LEAD_CLASH_CHANNEL_VALUES).optional(),
    /** PHONE and EMAIL also find attempts that matched both. */
    matchedField: z.enum(["PHONE", "EMAIL"]).optional(),
    from: z.coerce.date().optional(),
    to: z.coerce.date().optional(),
  })
  .strict()
  .refine(({ from, to }) => !from || !to || from.getTime() <= to.getTime(), {
    path: ["to"],
    message: "The end date must be on or after the start date",
  });

/** The four cards of the Lead Report. Every lead belongs to exactly one. INTERNAL workspaces only. */
export const LEAD_REPORT_STATUS_VALUES = ["FOLLOW_UP", "UNTOUCHED", "REGISTERED", "CANCELLED"] as const;
export const LEAD_REPORT_SORT_VALUES = [
  "counsellor", "source", "branch", "name", "fatherName", "phone", "country", "state", "createdAt", "status",
] as const;

/** Several values arrive as one comma-separated value. */
const commaList = z
  .string()
  .trim()
  .max(8000)
  .transform((value) => [...new Set(value.split(",").map((item) => item.trim()).filter(Boolean))])
  .pipe(z.array(z.string().max(128)).max(200))
  .optional();
const calendarDay = z.string().trim().refine(isCalendarDate, "Enter a real date").optional();
const leadReportFilters = {
  search: z.string().trim().max(200).optional(),
  /** `id:<lead source>` for a source from the list, or `kind:<source>` for leads without one. */
  sources: commaList,
  branchIds: commaList,
  /** An employee ID, or NONE for leads without a counsellor. */
  counsellorIds: commaList,
  stateIds: commaList,
  statuses: commaList.pipe(z.array(z.enum(LEAD_REPORT_STATUS_VALUES)).optional()),
  /** Upload dates, as whole days in India. */
  from: calendarDay,
  to: calendarDay,
  sortBy: z.enum(LEAD_REPORT_SORT_VALUES).default("createdAt"),
  sortOrder: z.enum(["asc", "desc"]).default("desc"),
};
const reportDatesInOrder = ({ from, to }: { from?: string; to?: string }) => !from || !to || from <= to;
const reportDatesError = { path: ["to"], message: "The end date must be on or after the start date" };

export const leadReportQuerySchema = z
  .object({ ...leadReportFilters, ...paginationQuery })
  .strict()
  .refine(reportDatesInOrder, reportDatesError);

/** Without `page` every matching lead is exported. With it, only that page. */
export const leadReportExportQuerySchema = z
  .object({
    ...leadReportFilters,
    format: z.enum(["xlsx", "csv"]),
    page: z.coerce.number().int().min(1).optional(),
    limit: paginationQuery.limit,
  })
  .strict()
  .refine(reportDatesInOrder, reportDatesError);

export const listLeadClashAttemptsQuerySchema = z.object(paginationQuery).strict();

/** The date and time are read as India time. Whether they have passed is checked by reminderTimeError when saving. */
export const createLeadReminderSchema = z
  .object({
    date: calendarDay.unwrap(),
    time: z.string().trim().regex(/^([01]\d|2[0-3]):[0-5]\d$/, "Enter a real time"),
    note: z.string().trim().max(500).optional(),
  })
  .strict();

export const createLeadNoteSchema = z
  .object({
    content: z.string().trim().min(1, "Note content is required").max(2000),
  })
  .strict();

export const listLeadNotesQuerySchema = z.object(paginationQuery).strict();

export const listLeadActivitiesQuerySchema = z
  .object({
    ...paginationQuery,
    type: z.enum(LEAD_ACTIVITY_VALUES).optional(),
  })
  .strict();

export const createLeadFollowUpSchema = z
  .object({
    type: z.enum(FOLLOW_UP_TYPE_VALUES),
    callOutcome: z.enum(CALL_OUTCOME_VALUES).optional(),
    outcomeReason: optionalText(500),
    notes: optionalText(2000),
    scheduledAt: z.coerce.date(),
  })
  .strict()
  .superRefine((input, ctx) => {
    if (input.callOutcome && input.type !== "CALL")
      ctx.addIssue({ code: "custom", path: ["callOutcome"], message: "Call result is only allowed for CALL follow-ups" });
    if (input.callOutcome === "OTHER" && !input.outcomeReason?.trim())
      ctx.addIssue({ code: "custom", path: ["outcomeReason"], message: "Outcome reason is required for OTHER" });
    if (input.callOutcome !== "OTHER" && input.outcomeReason)
      ctx.addIssue({ code: "custom", path: ["outcomeReason"], message: "Outcome reason is only allowed for OTHER" });
    if (input.callOutcome && input.callOutcome !== "CALL_PICKUP" && input.notes)
      ctx.addIssue({ code: "custom", path: ["notes"], message: "Notes are only allowed for Call Pickup" });
  });

export const completeLeadFollowUpSchema = z
  .object({
    callOutcome: z.enum(CALL_OUTCOME_VALUES),
    outcomeReason: optionalText(500),
    notes: optionalText(2000),
  })
  .strict()
  .superRefine((input, ctx) => {
    if (input.callOutcome === "OTHER" && !input.outcomeReason?.trim()) ctx.addIssue({ code: "custom", path: ["outcomeReason"], message: "Outcome reason is required for OTHER" });
    if (input.callOutcome !== "OTHER" && input.outcomeReason) ctx.addIssue({ code: "custom", path: ["outcomeReason"], message: "Outcome reason is only allowed for OTHER" });
  });

export const cancelLeadFollowUpSchema = z
  .object({ notes: optionalText(2000) })
  .strict();

export const rescheduleLeadFollowUpSchema = z
  .object({ scheduledAt: z.coerce.date() })
  .strict();

const completeFollowUpActionSchema = z
  .object({
    action: z.literal("COMPLETE"),
    callOutcome: z.enum(CALL_OUTCOME_VALUES),
    outcomeReason: optionalText(500),
    notes: optionalText(2000),
    nextScheduledAt: z.coerce.date().optional(),
    leadResponse: z.enum(LEAD_RESPONSE_VALUES).optional(),
    lostReason: z.string().trim().min(1).max(500).optional(),
  })
  .strict()
  .superRefine((input, ctx) => {
    const declined = input.leadResponse === "NOT_INTERESTED";
    if (input.leadResponse && input.callOutcome !== "CALL_PICKUP") ctx.addIssue({ code: "custom", path: ["leadResponse"], message: "The lead's response is only allowed for Call Pickup" });
    if (declined && !input.lostReason) ctx.addIssue({ code: "custom", path: ["lostReason"], message: "Enter why the lead is not interested" });
    if (input.lostReason && !declined && input.callOutcome !== "LEAD_DECLINE") ctx.addIssue({ code: "custom", path: ["lostReason"], message: "A lost reason is only allowed when the lead is not interested" });
    if (declined && input.nextScheduledAt) ctx.addIssue({ code: "custom", path: ["nextScheduledAt"], message: "A next follow-up is not allowed when the lead is not interested" });
    if (input.leadResponse === "CALL_LATER" && !input.nextScheduledAt) ctx.addIssue({ code: "custom", path: ["nextScheduledAt"], message: "Choose when to call the lead again" });
    if (input.callOutcome === "OTHER" && !input.outcomeReason?.trim()) ctx.addIssue({ code: "custom", path: ["outcomeReason"], message: "Outcome reason is required for OTHER" });
    if (input.callOutcome !== "OTHER" && input.outcomeReason) ctx.addIssue({ code: "custom", path: ["outcomeReason"], message: "Outcome reason is only allowed for OTHER" });
    if ((input.callOutcome === "NUMBER_DOES_NOT_EXIST" || input.callOutcome === "LEAD_DECLINE") && input.nextScheduledAt)
      ctx.addIssue({ code: "custom", path: ["nextScheduledAt"], message: "A next follow-up is not allowed for this outcome" });
  });

export const leadFollowUpActionSchema = z.discriminatedUnion("action", [
  completeFollowUpActionSchema,
  z.object({ action: z.literal("RESCHEDULE"), scheduledAt: z.coerce.date(), notes: optionalText(2000) }).strict(),
  z.object({ action: z.literal("CANCEL"), notes: optionalText(2000) }).strict(),
]);

export const listLeadFollowUpsQuerySchema = z
  .object({
    ...paginationQuery,
    bucket: z.enum(["today", "overdue", "upcoming"]).optional(),
    employeeId: optionalId,
    leadId: optionalId,
    status: z.enum(FOLLOW_UP_STATUS_VALUES).optional(),
    type: z.enum(FOLLOW_UP_TYPE_VALUES).optional(),
    callOutcome: z.enum(CALL_OUTCOME_VALUES).optional(),
    from: z.coerce.date().optional(),
    to: z.coerce.date().optional(),
  })
  .strict()
  .refine(({ from, to }) => !from || !to || from.getTime() <= to.getTime(), {
    path: ["to"],
    message: "The end date must be on or after the start date",
  });

export const normalizeLeadPhone = (phone?: string | null) => {
  if (!phone) return null;
  let digits = phone.replace(/\D/g, "").replace(/^0+/, "");
  if (digits.length === 10) digits = `91${digits}`;
  const normalized = digits;
  return normalized || null;
};

export const normalizeLeadEmail = (email?: string | null) =>
  email?.trim().toLowerCase() || null;
