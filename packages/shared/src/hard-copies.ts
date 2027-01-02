/**
 * Hard Copy: the paper documents the office receives from registered students. It has no imports, because the API and the
 * web app use different Zod versions.
 *
 * This is the only place that says which papers there are and which soft copies each one needs.
 */
export const HARD_COPY_DOCUMENTS = ["PASSPORT", "TEN_MARKSHEET", "TWELFTH_MARKSHEET", "AADHAAR", "PASSPORT_SIZE_PHOTO"] as const;
export type HardCopyDocument = (typeof HARD_COPY_DOCUMENTS)[number];
export const HARD_COPY_LABELS: Record<HardCopyDocument, string> = {
  PASSPORT: "Passport",
  TEN_MARKSHEET: "10th Marksheet",
  TWELFTH_MARKSHEET: "12th Marksheet",
  AADHAAR: "Aadhaar",
  PASSPORT_SIZE_PHOTO: "Passport Size Photo",
};
/** A paper can be received only when all of these soft copies passed both verifications. The codes are those of `student_document_type`. */
export const HARD_COPY_SOFT_COPIES: Record<HardCopyDocument, readonly string[]> = {
  PASSPORT: ["PASSPORT_FRONT", "PASSPORT_BACK"],
  TEN_MARKSHEET: ["TEN_MARKSHEET"],
  TWELFTH_MARKSHEET: ["TWELFTH_MARKSHEET"],
  AADHAAR: ["AADHAAR_FRONT", "AADHAAR_BACK"],
  PASSPORT_SIZE_PHOTO: ["PASSPORT_SIZE_PHOTO"],
};

/** Why a mark was taken away. RETURNED comes only from Document Handover, MISTAKE only from the Hard Copy page. */
export const HARD_COPY_REMOVALS = ["RETURNED", "MISTAKE"] as const;
export type HardCopyRemoval = (typeof HARD_COPY_REMOVALS)[number];
export const HARD_COPY_REMOVAL_LABELS: Record<HardCopyRemoval, string> = {
  RETURNED: "Returned to student",
  MISTAKE: "Marked by mistake",
};

/** Document Handover: the parent who signs together with the student. */
export const HANDOVER_RELATIONS = ["FATHER", "MOTHER"] as const;
export type HandoverRelation = (typeof HANDOVER_RELATIONS)[number];
export const HANDOVER_RELATION_LABELS: Record<HandoverRelation, string> = { FATHER: "Father", MOTHER: "Mother" };
/** Both people sign this. Old receipts print it too, so a new wording needs its own record of who signed which one. */
export const HANDOVER_STATEMENT = "I have received the original documents listed above.";
/** English letters only, because the font of the receipt has no others. */
export const HANDOVER_NAME = /^[A-Za-z][A-Za-z .'-]{1,99}$/;

/** CANCELLED: the registration was cancelled and the office still has papers of the student. */
export const HARD_COPY_STATUSES = ["NOT_RECEIVED", "RECEIVED", "CANCELLED"] as const;
export type HardCopyStatus = (typeof HARD_COPY_STATUSES)[number];
export const HARD_COPY_STATUS_LABELS: Record<HardCopyStatus, string> = {
  NOT_RECEIVED: "Not Received",
  RECEIVED: "Received",
  CANCELLED: "Cancelled, documents with us",
};
