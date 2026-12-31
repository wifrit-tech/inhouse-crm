/**
 * Document verification in the Documents module. It has no imports, because the API and the web app use different Zod versions.
 *
 * This is the only place that says which documents belong to which step. To move a document, change its code here.
 * To add a step, add an entry: the sidebar, the lists and the reports follow. The codes are those of the
 * `student_document_type` lookup values. A type belongs to one step at most; types in no step are shown but not counted.
 */
export const DOCUMENT_STEPS = [
  {
    id: "step-1",
    label: "Step 1",
    types: ["TEN_MARKSHEET", "TWELFTH_MARKSHEET", "AADHAAR_FRONT", "AADHAAR_BACK", "PASSPORT_SIZE_PHOTO"],
  },
  // A student reaches a step when every document of the earlier steps is verified.
  {
    id: "step-2",
    label: "Step 2",
    types: ["PASSPORT_FRONT", "PASSPORT_BACK", "PHOTO_FOR_PASSPORT", "HIV_REPORT"],
  },
] as const satisfies ReadonlyArray<{ id: string; label: string; types: readonly string[] }>;

export type DocumentStepId = (typeof DOCUMENT_STEPS)[number]["id"];

/** Counsellors save VERIFIED and Admission staff save APPROVED. Both mean that the document was accepted. */
export const VERIFIED_DOCUMENT_CODES: readonly string[] = ["VERIFIED", "APPROVED"];
export const REJECTED_DOCUMENT_CODES: readonly string[] = ["REJECTED", "RE_UPLOAD_REQUIRED"];

export interface DocumentProgress {
  /** Documents with a file, whatever its status. */
  uploaded: number;
  verified: number;
  required: number;
}
export const DOCUMENT_PROGRESS_STATUSES = ["COMPLETED", "PARTIAL", "NOT_UPLOADED"] as const;
export type DocumentProgressStatus = (typeof DOCUMENT_PROGRESS_STATUSES)[number];

/** The same rule in SQL is in `documents/progress.ts` (list filter) and `documents/reports.ts` of the API. */
export const documentProgressStatus = ({ uploaded, verified, required }: DocumentProgress): DocumentProgressStatus =>
  uploaded === 0 ? "NOT_UPLOADED" : verified >= required ? "COMPLETED" : "PARTIAL";
