import type { PrismaClient } from "../../generated/prisma/client.js";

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
  ...["PENDING", "SCHEDULED", "COMPLETED", "PASSED", "FAILED", "RESCHEDULED", "NOT_REQUIRED"].map((code, index) => ({ category: "college_application.exam_status", code, label: code.replaceAll("_", " "), sortOrder: index + 1 })),
  { category: "college_application.exam_type", code: "EXAM", label: "Exam", sortOrder: 1 },
  { category: "college_application.exam_type", code: "INTERVIEW", label: "Interview", sortOrder: 2 },
  { category: "college_application.exam_mode", code: "ONLINE", label: "Online", sortOrder: 1 },
  { category: "college_application.exam_mode", code: "OFFLINE", label: "Offline", sortOrder: 2 },
  ...["PENDING", "APPLIED", "UNDER_PROCESSING", "RECEIVED", "REJECTED", "ON_HOLD"].flatMap((code, index) => [
    { category: "college_application.invitation_status", code, label: code.replaceAll("_", " "), sortOrder: index + 1 },
    { category: "college_application.visa_status", code, label: code.replaceAll("_", " "), sortOrder: index + 1 },
  ]),
  ...["PENDING", "BOOKING_IN_PROGRESS", "BOOKED", "CANCELLED", "RESCHEDULED"].map((code, index) => ({ category: "TICKET_STATUS", code, label: code.replaceAll("_", " "), sortOrder: index + 1 })),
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
