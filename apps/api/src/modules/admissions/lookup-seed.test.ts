import assert from "node:assert/strict";
import test from "node:test";
import {
  admissionLookupCodes,
  admissionLookupValues,
  seedAdmissionLookups,
} from "./lookup-seed.js";

test("admission lookups contain the exact supported status values", () => {
  assert.deepEqual(admissionLookupCodes["college_application.status"], [
    "CREATED",
    "DOCUMENTS_PENDING",
    "READY_FOR_SUBMISSION",
    "APPLIED",
    "UNDER_COLLEGE_REVIEW",
    "ADMISSION_LETTER_RECEIVED",
    "REJECTED",
    "ON_HOLD",
    "WITHDRAWN",
  ]);
  assert.deepEqual(admissionLookupCodes.student_document_status, [
    "UPLOADED",
    "UNDER_REVIEW",
    "APPROVED",
    "REJECTED",
    "RE_UPLOAD_REQUIRED",
  ]);
  assert.deepEqual(admissionLookupCodes["payment.verification_decision"], [
    "VERIFIED",
    "REJECTED",
  ]);
  assert.deepEqual(admissionLookupCodes["college_application.exam_status"], [
    "PENDING",
    "SCHEDULED",
    "COMPLETED",
    "PASSED",
    "FAILED",
    "RESCHEDULED",
    "NOT_REQUIRED",
  ]);
  assert.deepEqual(admissionLookupCodes["college_application.exam_type"], ["EXAM", "INTERVIEW"]);
  assert.deepEqual(admissionLookupCodes["college_application.exam_mode"], ["ONLINE", "OFFLINE"]);
  assert.deepEqual(
    admissionLookupCodes["college_application.invitation_status"],
    [
      "PENDING",
      "APPLIED",
      "UNDER_PROCESSING",
      "RECEIVED",
      "REJECTED",
      "ON_HOLD",
    ],
  );
  assert.deepEqual(
    admissionLookupCodes["college_application.visa_status"],
    admissionLookupCodes["college_application.invitation_status"],
  );
  assert.deepEqual(admissionLookupCodes.TICKET_STATUS, [
    "PENDING",
    "BOOKING_IN_PROGRESS",
    "BOOKED",
    "CANCELLED",
    "RESCHEDULED",
  ]);
});

test("lookup seeding is tenant-scoped and skips all existing values", async () => {
  let args: unknown;
  await seedAdmissionLookups(
    {
      $executeRaw: async () => 1,
      lookupValue: {
        createMany: async (input: unknown) => {
          args = input;
          return { count: 0 };
        },
      },
    } as never,
    "org-test",
  );
  assert.deepEqual(args, {
    data: admissionLookupValues.map((value) => ({
      ...value,
      organizationId: "org-test",
      isSystem: true,
    })),
    skipDuplicates: true,
  });
});
