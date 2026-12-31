/**
 * Document verification in the Documents module. It has no imports, because the API and the web app use different Zod versions.
 *
 * Every document a student uploads goes to Verification 1, and from there to Verification 2. Each document moves on its own.
 * This is the only place that says which types are required. The codes are those of the `student_document_type` lookup values.
 */
export const REQUIRED_DOCUMENT_TYPES: readonly string[] = [
  "TEN_MARKSHEET",
  "TWELFTH_MARKSHEET",
  "AADHAAR_FRONT",
  "AADHAAR_BACK",
  "PASSPORT_SIZE_PHOTO",
  "PASSPORT_FRONT",
  "PASSPORT_BACK",
  "PHOTO_FOR_PASSPORT",
];
/** Health reports. Staff need `documents:view-hiv` to know that such a document exists. */
export const RESTRICTED_DOCUMENT_TYPES: readonly string[] = ["HIV_REPORT"];

export const VERIFICATION_LEVELS = [1, 2] as const;
export type VerificationLevel = (typeof VERIFICATION_LEVELS)[number];

export const DOCUMENT_VERIFICATIONS = ["PENDING_V1", "REJECTED_V1", "PENDING_V2", "REJECTED_V2", "VERIFIED"] as const;
export type DocumentVerification = (typeof DOCUMENT_VERIFICATIONS)[number];
export const DOCUMENT_STATUSES = ["NOT_UPLOADED", ...DOCUMENT_VERIFICATIONS] as const;
export type DocumentStatus = (typeof DOCUMENT_STATUSES)[number];
export const DOCUMENT_STATUS_LABELS: Record<DocumentStatus, string> = {
  NOT_UPLOADED: "Not Uploaded",
  PENDING_V1: "Pending V1",
  REJECTED_V1: "Rejected at V1",
  PENDING_V2: "Pending V2",
  REJECTED_V2: "Rejected at V2",
  VERIFIED: "Verified",
};

export const LEVEL_STATUSES = ["PENDING", "APPROVED", "REJECTED"] as const;
export type LevelStatus = (typeof LEVEL_STATUSES)[number];
export const LEVEL_STATUS_LABELS: Record<LevelStatus, string> = { PENDING: "Pending", APPROVED: "Approved", REJECTED: "Rejected" };

/** Which documents each level shows. A document that has not passed Verification 1 is in no list of Verification 2. */
export const LEVEL_DOCUMENTS: Record<VerificationLevel, Record<LevelStatus, readonly DocumentVerification[]>> = {
  1: { PENDING: ["PENDING_V1"], APPROVED: ["PENDING_V2", "REJECTED_V2", "VERIFIED"], REJECTED: ["REJECTED_V1"] },
  2: { PENDING: ["PENDING_V2"], APPROVED: ["VERIFIED"], REJECTED: ["REJECTED_V2"] },
};
/** What a level decided about a document, or null when the document has not reached the level. */
export const levelStatusOf = (level: VerificationLevel, status: DocumentStatus): LevelStatus | null =>
  LEVEL_STATUSES.find((item) => (LEVEL_DOCUMENTS[level][item] as readonly string[]).includes(status)) ?? null;

/** Where a student stands in one level, worked out from all their documents there. */
export const STUDENT_LEVEL_STATUSES = ["PENDING", "PARTIAL", "APPROVED", "REJECTED", "AWAITING_V1"] as const;
export type StudentLevelStatus = (typeof STUDENT_LEVEL_STATUSES)[number];
export const STUDENT_LEVEL_STATUS_LABELS: Record<StudentLevelStatus, string> = {
  PENDING: "Pending",
  PARTIAL: "Partially Updated",
  APPROVED: "Approved",
  REJECTED: "Rejected",
  AWAITING_V1: "Awaiting Verification 1",
};
/** The buttons above the students of a level. PENDING and REJECTED mean at least one such document. */
export const LEVEL_TABS = {
  1: ["PENDING", "APPROVED", "REJECTED"],
  2: ["PENDING", "APPROVED", "REJECTED", "AWAITING_V1"],
} as const;
export type LevelTab = (typeof LEVEL_TABS)[VerificationLevel][number];
/**
 * `requiredPassed`: every required document passed Verification 1. Without it nobody is Approved in Verification 2.
 * The same rule in SQL is `tabCondition` in `documents/level-students.ts` of the API, so change both together.
 */
export const studentLevelStatusOf = (
  level: VerificationLevel,
  { pending, approved, rejected }: { pending: number; approved: number; rejected: number },
  requiredPassed: boolean,
): StudentLevelStatus =>
  !approved && !rejected ? "PENDING"
    : !pending && !approved ? "REJECTED"
      : pending || rejected ? "PARTIAL"
        : level === 2 && !requiredPassed ? "AWAITING_V1" : "APPROVED";

/** The level that rejected the document, or null. Only a rejected document can be uploaded again. */
export const rejectedLevelOf = (status: DocumentStatus | null | undefined): VerificationLevel | null =>
  status === "REJECTED_V1" ? 1 : status === "REJECTED_V2" ? 2 : null;

export const OVERALL_STATUSES = ["DONE", "SECOND_NOT_DONE", "FIRST_NOT_DONE"] as const;
export type OverallStatus = (typeof OVERALL_STATUSES)[number];
export const OVERALL_STATUS_LABELS: Record<OverallStatus, string> = {
  DONE: "Document Verification Done",
  SECOND_NOT_DONE: "Second Verification Not Done",
  FIRST_NOT_DONE: "First Verification Not Done",
};
/** `statuses` has one entry for each required document. The same rule in SQL is `overallStatus` in `documents/progress.ts` of the API. */
export const overallStatusOf = (statuses: readonly DocumentStatus[]): OverallStatus =>
  statuses.length > 0 && statuses.every((status) => status === "VERIFIED")
    ? "DONE"
    : statuses.some((status) => status === "PENDING_V2" || status === "REJECTED_V2")
      ? "SECOND_NOT_DONE"
      : "FIRST_NOT_DONE";
