/**
 * Hard Copy: the paper documents the office receives from registered students. It has no imports, because the API and the
 * web app use different Zod versions.
 *
 * This is the only place that says which papers there are, which of them are mandatory, and which soft copies each one needs.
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
/** A student is in Received, and ready for Document Handover, when all of these are with us. The others are optional. */
export const MANDATORY_HARD_COPIES: readonly HardCopyDocument[] = ["PASSPORT", "TWELFTH_MARKSHEET"];
export const OPTIONAL_HARD_COPIES: readonly HardCopyDocument[] = HARD_COPY_DOCUMENTS.filter((document) => !MANDATORY_HARD_COPIES.includes(document));
/** How many of each kind are with us, and whether the mandatory ones are complete. */
export const hardCopyProgress = (withUs: readonly HardCopyDocument[]) => {
  const mandatory = MANDATORY_HARD_COPIES.filter((document) => withUs.includes(document)).length;
  return {
    mandatory,
    optional: OPTIONAL_HARD_COPIES.filter((document) => withUs.includes(document)).length,
    complete: mandatory === MANDATORY_HARD_COPIES.length,
  };
};
/**
 * Document Handover: whether these papers can be given back. The mandatory ones that are with us must be among them, and the
 * optional ones are free. Without a mandatory one with us, any paper is enough.
 */
export const canHandOver = (withUs: readonly HardCopyDocument[], chosen: readonly HardCopyDocument[]) =>
  chosen.length > 0 && MANDATORY_HARD_COPIES.every((document) => !withUs.includes(document) || chosen.includes(document));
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

/**
 * The list of Document Handover. READY: the mandatory documents are with us, or the registration is cancelled and any
 * document is. INCOMPLETE: an active student with some documents with us, but not all mandatory ones. A student who got all
 * mandatory documents back is complete and in neither, also when an optional one stayed with us.
 */
export const HANDOVER_STATUSES = ["READY", "INCOMPLETE"] as const;
export type HandoverStatus = (typeof HANDOVER_STATUSES)[number];
export const HANDOVER_STATUS_LABELS: Record<HandoverStatus, string> = { READY: "Ready To Give", INCOMPLETE: "Incomplete, Documents With Us" };

/** RECEIVED: every mandatory document is with us. CANCELLED: the registration was cancelled and the office still has papers of the student. */
export const HARD_COPY_STATUSES = ["NOT_RECEIVED", "RECEIVED", "CANCELLED"] as const;
export type HardCopyStatus = (typeof HARD_COPY_STATUSES)[number];
export const HARD_COPY_STATUS_LABELS: Record<HardCopyStatus, string> = {
  NOT_RECEIVED: "Not Received",
  RECEIVED: "Received",
  CANCELLED: "Cancelled, documents with us",
};
