import { DROPDOWN_ONLY_CATEGORIES, DROPDOWNS } from "@crm/shared";
import type { PrismaClient } from "../../generated/prisma/client.js";

const optionsOf = (category: string, options: Record<string, string>) =>
  Object.entries(options).map(([code, label], index) => ({ category, code, label, sortOrder: index + 1 }));

/** Options of the lead and payment dropdowns. Their records keep the built-in code in an enum column. */
const dropdownValues = Object.values(DROPDOWNS).flatMap(({ category, options }) =>
  category !== null && DROPDOWN_ONLY_CATEGORIES.includes(category)
    ? optionsOf(category, options)
    : []);

export const admissionLookupValues = [
  ...[
    ["CREATED", "Created"],
    ["DOCUMENTS_PENDING", "Documents Pending"],
    ["READY_FOR_SUBMISSION", "Ready for Submission"],
    ["APPLIED", "Applied"],
    ["UNDER_COLLEGE_REVIEW", "Under College Review"],
    ["ADMISSION_LETTER_RECEIVED", "Admission Letter Received"],
    ["REJECTED", "Rejected"],
    ["ON_HOLD", "On Hold"],
    ["WITHDRAWN", "Withdrawn"],
  ].map(([code, label], index) => ({ category: "college_application.status", code, label, sortOrder: index + 1 })),
  { category: "student_document_status", code: "UPLOADED", label: "Uploaded", sortOrder: 4 },
  { category: "student_document_status", code: "UNDER_REVIEW", label: "Under Review", sortOrder: 5 },
  { category: "student_document_status", code: "APPROVED", label: "Approved", sortOrder: 6 },
  { category: "student_document_status", code: "REJECTED", label: "Rejected", sortOrder: 7 },
  { category: "student_document_status", code: "RE_UPLOAD_REQUIRED", label: "Re-upload Required", sortOrder: 8 },
  ...["VERIFIED", "REJECTED"].map((code, index) => ({ category: "payment.verification_decision", code, label: code, sortOrder: index + 1 })),
  ...optionsOf("college_application.exam_status", DROPDOWNS["exam-status"].options),
  { category: "college_application.exam_type", code: "EXAM", label: "Exam", sortOrder: 1 },
  { category: "college_application.exam_type", code: "INTERVIEW", label: "Interview", sortOrder: 2 },
  { category: "college_application.exam_mode", code: "ONLINE", label: "Online", sortOrder: 1 },
  { category: "college_application.exam_mode", code: "OFFLINE", label: "Offline", sortOrder: 2 },
  ...optionsOf("college_application.invitation_status", DROPDOWNS["invitation-status"].options),
  ...optionsOf("college_application.visa_status", DROPDOWNS["visa-status"].options),
  ...optionsOf("TICKET_STATUS", DROPDOWNS["flight-ticket-status"].options),
  ...dropdownValues,
] as const;

export const seedAdmissionLookups = async (tx: PrismaClient, organizationId: string) => {
  await tx.$executeRaw`SELECT set_config('app.organization_id', ${organizationId}, true)`;
  return tx.lookupValue.createMany({
    data: admissionLookupValues.map((value) => ({ ...value, organizationId, isSystem: true })),
    skipDuplicates: true,
  });
};

export const admissionLookupCodes = admissionLookupValues.reduce<Record<string, string[]>>((result, value) => {
  (result[value.category] ??= []).push(value.code);
  return result;
}, {});
