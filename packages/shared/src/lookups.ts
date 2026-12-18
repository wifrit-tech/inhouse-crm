import { z } from "zod";

export const lookupCategorySchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(1)
  .max(60)
  .regex(
    /^[a-z0-9][a-z0-9_-]*$/,
    "Use lowercase letters, numbers, underscore or hyphen only.",
  );

export type LookupFieldDefinition = {
  label: string;
  model: string;
  table: string;
  column: string;
  relation: string;
};

export const LOOKUP_FIELD_BINDINGS = {
  "student.status": {
    label: "Student status",
    model: "Student",
    table: "Student",
    column: "statusId",
    relation: "status",
  },
  "student.ticket_status": {
    label: "Student ticket status",
    model: "Student",
    table: "Student",
    column: "ticketStatusId",
    relation: "ticketStatus",
  },
  "student_document.doc_type": {
    label: "Student document type",
    model: "StudentDocument",
    table: "StudentDocument",
    column: "docTypeId",
    relation: "docType",
  },
  "student_document.status": {
    label: "Student document status",
    model: "StudentDocument",
    table: "StudentDocument",
    column: "statusId",
    relation: "status",
  },
  "student_document.translation_status": {
    label: "Student document translation status",
    model: "StudentDocument",
    table: "StudentDocument",
    column: "translationStatusId",
    relation: "translationStatus",
  },
  "college_application.status": {
    label: "College application status",
    model: "CollegeApplication",
    table: "CollegeApplication",
    column: "statusId",
    relation: "status",
  },
  "college_application.exam_type": {
    label: "College application exam type",
    model: "CollegeApplication",
    table: "CollegeApplication",
    column: "examTypeId",
    relation: "examType",
  },
  "college_application.exam_mode": {
    label: "College application exam mode",
    model: "CollegeApplication",
    table: "CollegeApplication",
    column: "examModeId",
    relation: "examMode",
  },
  "college_application.exam_status": {
    label: "College application exam status",
    model: "CollegeApplication",
    table: "CollegeApplication",
    column: "examStatusId",
    relation: "examStatus",
  },
  "college_application.invitation_status": {
    label: "College application invitation status",
    model: "CollegeApplication",
    table: "CollegeApplication",
    column: "invitationStatusId",
    relation: "invitationStatus",
  },
  "college_application.visa_status": {
    label: "College application visa status",
    model: "CollegeApplication",
    table: "CollegeApplication",
    column: "visaStatusId",
    relation: "visaStatus",
  },
  "document_movement.doc_type": {
    label: "Document movement document type",
    model: "DocumentMovement",
    table: "DocumentMovement",
    column: "docTypeId",
    relation: "docType",
  },
  "document_movement.condition": {
    label: "Document movement condition",
    model: "DocumentMovement",
    table: "DocumentMovement",
    column: "conditionId",
    relation: "condition",
  },
  "batch.status": {
    label: "Batch status",
    model: "Batch",
    table: "Batch",
    column: "statusId",
    relation: "status",
  },
  "batch_student.status": {
    label: "Batch student status",
    model: "BatchStudent",
    table: "BatchStudent",
    column: "statusId",
    relation: "status",
  },
} as const satisfies Record<string, LookupFieldDefinition>;

export type LookupFieldKey = keyof typeof LOOKUP_FIELD_BINDINGS;

export const LOOKUP_FIELD_KEYS = Object.keys(LOOKUP_FIELD_BINDINGS) as LookupFieldKey[];

export const lookupFieldKeySchema = z.enum(
  LOOKUP_FIELD_KEYS as [LookupFieldKey, ...LookupFieldKey[]],
);

export const fieldBindingUpsertSchema = z
  .object({ category: lookupCategorySchema })
  .strict();

export type FieldBindingUpsert = z.infer<typeof fieldBindingUpsertSchema>;
