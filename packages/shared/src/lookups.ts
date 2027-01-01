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

// ---- Dropdowns an administrator can change ----

export type DropdownDefinition = {
  label: string;
  /** Category of its rows in LookupValue. Null for Lead Source, which has its own table. */
  category: string | null;
  /** The built-in options with their first names, in form order. Their codes never change and they are never deleted. */
  options: Readonly<Record<string, string>>;
  /** Built-in codes nothing depends on, so they can be switched off. The application decides by all the others. */
  optional: readonly string[];
  /** Codes the application sets itself. No form offers them, and no added option can work like them. */
  automatic: readonly string[];
  /** Options can be added. */
  canAdd: boolean;
  /** An added option must name the built-in option it works like, because reports and rules read that one. */
  needsWorksLike: boolean;
};

const TRAVEL_STATUS = {
  options: { PENDING: "Pending", APPLIED: "Applied", UNDER_PROCESSING: "Under Processing", RECEIVED: "Received", REJECTED: "Rejected", ON_HOLD: "On Hold" },
  optional: ["APPLIED", "UNDER_PROCESSING", "ON_HOLD"],
  automatic: [],
  canAdd: true,
  needsWorksLike: true,
} as const;

/** The only list of these dropdowns, their built-in options and which of those the application depends on. */
export const DROPDOWNS = {
  "lead-status": {
    label: "Lead Status",
    category: "lead.status",
    options: {
      NEW: "New", CONTACTED: "Contacted", QUALIFIED: "Qualified", NOT_SURE: "Not Sure", FOLLOW_UP: "Follow-up Scheduled",
      CONVERTED: "Converted", LOST: "Lost", INVALID: "Invalid",
    },
    optional: ["CONTACTED"],
    automatic: ["INVALID"],
    canAdd: true,
    needsWorksLike: true,
  },
  "lead-source": {
    label: "Lead Source",
    category: null,
    options: { MANUAL: "Manual", WEBSITE: "Website", ADS: "Ads", WHATSAPP: "WhatsApp", META_ADS: "Meta Ads", REFERRAL: "Referral", OTHER: "Other" },
    optional: ["WEBSITE"],
    automatic: [],
    canAdd: true,
    needsWorksLike: true,
  },
  "lead-purpose": {
    label: "Purpose",
    category: "lead.purpose",
    options: {
      COURSE_ENQUIRY: "Course Enquiry", ADMISSION: "Admission", FEES_PRICING: "Fees / Pricing", DEMO_REQUEST: "Demo Request",
      CALLBACK_REQUEST: "Callback Request", OTHER: "Other",
    },
    optional: ["ADMISSION", "FEES_PRICING", "DEMO_REQUEST", "CALLBACK_REQUEST"],
    automatic: [],
    canAdd: true,
    needsWorksLike: true,
  },
  "payment-mode": {
    label: "Payment Mode",
    category: "payment.mode",
    options: { CASH: "Cash", UPI: "UPI", BANK_TRANSFER: "Bank Transfer", CHEQUE: "Cheque", CARD: "Card" },
    optional: [],
    automatic: [],
    canAdd: true,
    needsWorksLike: true,
  },
  "application-status": {
    label: "Application Status",
    category: "college_application.status",
    options: {
      CREATED: "Created", DOCUMENTS_PENDING: "Documents Pending", READY_FOR_SUBMISSION: "Ready for Submission", APPLIED: "Applied",
      UNDER_COLLEGE_REVIEW: "Under College Review", ADMISSION_LETTER_RECEIVED: "Admission Letter Received", REJECTED: "Rejected",
      ON_HOLD: "On Hold", WITHDRAWN: "Withdrawn",
    },
    optional: ["ON_HOLD"],
    automatic: ["WITHDRAWN"],
    canAdd: true,
    needsWorksLike: true,
  },
  "exam-status": {
    label: "Exam Status",
    category: "college_application.exam_status",
    options: {
      PENDING: "Pending", SCHEDULED: "Scheduled", COMPLETED: "Completed", PASSED: "Passed", FAILED: "Failed", RESCHEDULED: "Rescheduled",
      NOT_REQUIRED: "Not Required",
    },
    optional: [],
    automatic: [],
    canAdd: true,
    needsWorksLike: true,
  },
  "exam-type": {
    label: "Exam Type",
    category: "college_application.exam_type",
    options: { EXAM: "Exam", INTERVIEW: "Interview" },
    optional: [],
    automatic: [],
    canAdd: true,
    needsWorksLike: false,
  },
  "exam-mode": {
    label: "Exam Mode",
    category: "college_application.exam_mode",
    options: { ONLINE: "Online", OFFLINE: "Offline" },
    optional: ["ONLINE", "OFFLINE"],
    automatic: [],
    canAdd: true,
    needsWorksLike: false,
  },
  "invitation-status": { label: "Invitation Letter Status", category: "college_application.invitation_status", ...TRAVEL_STATUS },
  "visa-status": { label: "Visa Status", category: "college_application.visa_status", ...TRAVEL_STATUS },
  "flight-ticket-status": {
    label: "Flight Ticket Status",
    category: "TICKET_STATUS",
    options: { PENDING: "Pending", BOOKING_IN_PROGRESS: "Booking in Progress", BOOKED: "Booked", CANCELLED: "Cancelled", RESCHEDULED: "Rescheduled" },
    optional: ["BOOKING_IN_PROGRESS", "CANCELLED", "RESCHEDULED"],
    automatic: [],
    canAdd: true,
    needsWorksLike: true,
  },
  // These three set the lead status, so nothing can be added to them.
  "follow-up-type": {
    label: "Follow-up Type",
    category: "lead.follow_up_type",
    options: { CALL: "Phone Call", WHATSAPP: "WhatsApp", EMAIL: "Email", MEETING: "Meeting", SECOND_CALL: "Second Call" },
    optional: [],
    automatic: ["SECOND_CALL"],
    canAdd: false,
    needsWorksLike: false,
  },
  "call-result": {
    label: "Call Result",
    category: "lead.call_outcome",
    options: {
      CALL_PICKUP: "Call Pickup", SWITCH_OFF: "Switch Off", NOT_REACHABLE: "Not Reachable", NOT_ANSWERING: "Not Answering",
      NUMBER_DOES_NOT_EXIST: "Number Does Not Exist", INCOMING_NOT_AVAILABLE: "Incoming Not Available", LEAD_DECLINE: "Lead Declined", OTHER: "Other",
    },
    optional: [],
    automatic: [],
    canAdd: false,
    needsWorksLike: false,
  },
  "lead-response": {
    label: "Lead Response",
    category: "lead.response",
    options: { INTERESTED: "Interested", NOT_SURE: "Not sure", NOT_INTERESTED: "Not interested", CALL_LATER: "Call later" },
    optional: [],
    automatic: [],
    canAdd: false,
    needsWorksLike: false,
  },
  "branch-type": {
    label: "Branch Type",
    category: "branch_type",
    options: { COUNSELLOR: "Counsellor" },
    optional: ["COUNSELLOR"],
    automatic: [],
    canAdd: true,
    needsWorksLike: false,
  },
  "document-type": {
    label: "Document Type",
    category: "student_document_type",
    options: {
      TEN_MARKSHEET: "10th Marksheet",
      TWELFTH_MARKSHEET: "12th Marksheet",
      AADHAAR_FRONT: "Aadhaar Front",
      AADHAAR_BACK: "Aadhaar Back",
      PASSPORT_FRONT: "Passport Front",
      PASSPORT_BACK: "Passport Back",
      NEET_SCORE_CARD: "NEET Score Card",
      PASSPORT_SIZE_PHOTO: "Passport Size Photo",
      TWELFTH_MARKSHEET_SECOND: "12th Marksheet (2nd)",
      AGREEMENT_LETTER: "Agreement Letter",
      HIV_REPORT: "HIV Report",
      PHOTO_FOR_PASSPORT: "Photo for Passport",
      ADMISSION_LETTER: "1st Choice Admission Letter",
    },
    // Verification, the HIV rule, the student photo and the admission letter read the other codes.
    optional: ["TWELFTH_MARKSHEET_SECOND", "NEET_SCORE_CARD", "AGREEMENT_LETTER"],
    automatic: [],
    canAdd: true,
    needsWorksLike: false,
  },
} as const satisfies Record<string, DropdownDefinition>;

export type DropdownKey = keyof typeof DROPDOWNS;
export const DROPDOWN_KEYS = Object.keys(DROPDOWNS) as DropdownKey[];
export const dropdownDefinition = (key: DropdownKey): DropdownDefinition => DROPDOWNS[key];

/** Categories that exist only for these dropdowns. Their records also keep the built-in code in an enum column. */
export const DROPDOWN_ONLY_CATEGORIES: readonly string[] = [
  "lead.status", "lead.purpose", "payment.mode", "lead.follow_up_type", "lead.call_outcome", "lead.response",
];
