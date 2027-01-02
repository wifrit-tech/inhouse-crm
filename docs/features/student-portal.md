# Student Portal
**Status:** In progress | **Last updated:** 2027-01-02 | **Owner area:** Student portal

## 1. What it does
Provides a student-only dashboard, an Updates page, a Payments page with receipt upload, registration form, document upload and preview, downloads, and a Coming soon help desk.

## 2. Who can use it
Authenticated students use `/student-portal/*`. Student data and file endpoints resolve the student from the authenticated user and organization. Staff endpoints remain protected by the existing tenant middleware.

## 3. Endpoints
| Method | Path | Auth | CSRF | Purpose |
|---|---|---|---|---|
| GET | `/api/student/me` | Student session | No | Load the student's own profile, statuses, documents, payments, preferences, and issued files |
| GET | `/api/student/me/updates` | Student session | No | List the newest 100 own updates and the unread count |
| POST | `/api/student/me/updates/seen` | Student session | Yes | Mark updates up to `through` (ISO time) as seen |
| PUT | `/api/student/me/profile` | Student session | Yes | Save registration details, including mobile and college preferences |
| PUT | `/api/student/me/preferences` | Student session | Yes | Save college preferences |
| POST | `/api/student/me/documents` | Student session | Yes | Upload an own document |
| GET | `/api/student/me/documents/:id/file` | Student session | No | Preview an own document |
| GET, POST | `/api/student/me/registration-payment*` | Student session | POST | Pay the registration fee; see [Registration payment](registration-payment.md) |
| GET | `/api/student/me/payments` | Student session | No | Totals, every payment and its files, for the Payments page |
| POST | `/api/student/me/payments/proof` | Student session | Yes | Send a receipt for the unpaid part of the ₹20,000 |
| GET | `/api/student/me/payments/:id/proof` | Student session | No | Own receipt; `?download=1` saves it |
| GET | `/api/student/me/payments/:paymentId/online-details` | Student session | No | Time, method, bank reference and Razorpay payment ID of an own online payment; 30 a minute |
| GET | `/api/student/me/payments/consultancy/:entryId/files/:index` | Student session | No | File of an own payment that Accounts recorded; `?download=1` saves it |
| GET | `/api/student/me/payments/refunds/:refundId/proof` | Student session | No | Proof of an own refund; `?download=1` saves it |
| GET | `/api/student/me/registration-letter` | Student session | No | Generate and download the registration letter |
| GET | `/api/student/me/admissions/:applicationId/:kind/file` | Student session | No | Preview or download own admission, invitation, or visa file |
| GET | `/api/student/me/flight-ticket/file` | Student session | No | Preview or download own flight ticket |

## 4. Request / Response examples
`PUT /api/student/me/profile` accepts the existing validated registration fields plus `phone`. Email is not accepted by this API. `GET /api/student/me` includes student document `sizeBytes` and the most recent active batch assignment when present.

## 5. Business rules & edge cases
- Profile and file access stay scoped to authenticated organization and student.
- The tracker, Current Status and progress share seven steps in `portal-model.ts`: Fees (the full registration fee is verified; "Partly paid" before that), Application (sent to the college, even if later on hold), Exam / Interview (completed, passed or not required), Invitation and Visa (received or file issued), Batch (in a batch), Flight Ticket (booked or file issued). With two colleges they follow the one furthest along that was not rejected.
- Updates combine application history, payments, receipts, documents, batch and flight changes, newest first. Only text written for students is read. A new notification type stays hidden until it is added to `STUDENT_NOTIFICATIONS` in `updates.ts`. Reversal messages saved before 2026-12-31 contain the staff reason; it is cut off when Updates are read, and the saved message is not changed.
- The unread count uses `Student.updatesSeenAt`, which only moves forward. Opening the page marks updates as seen; new ones stay highlighted until the student leaves.
- `payments[].remarks` is returned only for rejected payments, because other remarks are Accounts' own notes.
- Document types are returned from tenant lookup configuration; unavailable types are not fabricated.
- File Upload shows Upload for a missing document and Re-upload, with the level and the reason, for a rejected one. A document that is being checked or is verified has no upload button. An update about a rejection opens this page at that document (`?document=<type ID>`). Required documents are those in `packages/shared/src/document-steps.ts`.
- Missing profile values display as unavailable. Download actions require a generated registration letter or an issued file key.
- Student document upload limits and supported formats are unchanged. Payment receipt upload needs a valid file, an amount of at least ₹0.01, a UTR and the payment date.
- Payments (`payments-page.ts`) shows total, paid, pending, remaining and excess of the ₹20,000 and, once Accounts has added the full fee, a second summary from `readFeeTotals`, so it always equals Fees Receivable. The full fee includes the registration payments.
- Each summary is a card with a bar and badges. The rules are in `feeProgress` (`packages/shared/src/fee-progress.ts`): the bar stops at 100%, and Fully paid needs paid plus concession to reach the total with no receipt being checked and no cheque waiting to be cleared. What remains, Cheque not cleared, Being checked and Excess are separate badges. Zero amounts are left out, except Total Fee and Remaining.
- View Details opens a popup for every payment, with its reference, receipt number and files. Download is also in the row. For an online payment the popup asks Razorpay once when it opens, never on a timer. All its requests together have 5 seconds (`STUDENT_WAIT_MS`); after that the saved details are shown. Ownership is checked before Razorpay is asked, and only five fields are returned: no card, phone, email, UPI ID or staff name.
- Extra Amount on that page shows what happens to money above the ₹20,000: Pending decision, Approved for refund, Refunded (with date, UTR and proof) or Kept/Adjusted. Remarks, notes and staff names are never returned. See [Consultancy fees](consultancy.md).
- The list has every receipt, online payment and payment that Accounts recorded. Open online payments are listed too, because they are part of Pending. Never returned: staff names, ledger, narration, sender, remarks on a verified payment, and the reason of a reversal. A reversed payment is listed without its reference and files, because it may have belonged to someone else. A receipt for a payment that is already in the list has `isRepeat` and a note that it is not counted again.
- Remaining Fee Receipt is shown while less than ₹20,000 is verified, and the API refuses a receipt after that. It is switched off, with a message, while payments being checked cover the rest. See [Payment verification](payment-verification.md).
- Saving the registration form opens the Payment section of the dashboard, where the fee is paid. The receipt popup on the Payments page is for money that was paid without that section.
- When an older payment link is still open, the dashboard shows the amount and a Pay online button that opens in the same tab and returns to the portal, and no other payment can start until the link is paid or cancelled. See [Razorpay payments](razorpay-payments.md).
- Signing in always opens the Dashboard. Change Password in its top corner is optional and uses `POST /api/auth/change-password`.
- Before any payment, the tracker shows Fees as "Not paid" and the payment list is empty.

- Custom fields of leads, applications and payments are never sent to a student. A student cannot leave a college while its application has a filled custom field. See [Custom fields](custom-fields.md).

## 6. Error cases
Existing student API validation, ownership, storage, and authorization errors apply. Staff API access from a student session returns 403.

## 7. Files involved
- `apps/web/src/app/student-portal/`
- `apps/api/src/modules/student/routes.ts`
- `apps/api/src/modules/student/service.ts`, `updates.ts`, `payments-page.ts`, `payment-proof.ts`
- `apps/web/src/features/payments/student/`
- `apps/api/src/modules/payments/online-details.ts`, `packages/shared/src/fee-progress.ts` (tested in `apps/api/src/modules/student/fee-progress.test.ts`)
- `apps/api/src/modules/employees/permissions.integration.test.ts`

## 8. Data / DB tables
Uses existing Student, StudentDocument, Payment, CollegeApplication, BatchStudent, Batch, and LookupValue records. The portal pages needed no migration; `PaymentLink` was added for online payments and `Student.updatesSeenAt` for Updates.

## 9. Security notes
No client-supplied student or organization identifier is used for student profile/file access. The existing `withTenant` middleware blocks student sessions from staff API paths. Email remains read-only in the portal and is not accepted by profile update validation.

## 10. How to test
1. Run `npm run typecheck --workspace=apps/web` and `npm run build --workspace=apps/api`.
2. Run the guarded API test suite against local `crm_permissions_test`; the integration test directly requests `/api/organization/students` with a student session and expects 403.
3. Sign in as a student and verify each portal route, own document previews, receipt submission, and available downloads. Sign in as staff and verify existing dashboard and routes.

## 11. Change history
- 2027-01-02: New look of the Payments page and View Details for every payment. No migration.
- 2027-01-01: A filled custom field on an application locks that college choice.
- 2026-12-31: The Payments page shows the current name of the payment mode, also of an added one, and "Bank Transfer" instead of "Bank transfer".
- 2026-12-31: The Payments page shows refunds.
- 2026-12-31: Updates shows visa reminders on days 30, 40 and 45 and when luggage was added.
- 2026-12-31: Added the Payments page and moved the receipt upload there from the dashboard. No migration.
- 2026-12-30: Added the Payment section.
- 2026-12-26: Added the separate student portal pages, mobile-only profile editing, backend-derived dashboard stages, batch/document metadata, and direct student-to-staff API denial coverage.
- 2026-12-26: Show "Not submitted" for the fee until proof is submitted, and hide empty payment rows left by older registrations.
- 2026-12-26: Added the Pay online button; UTR and payment date are required for receipts.
- 2026-12-28: Added Updates and the seven-step tracker.
- 2026-12-29: Removed the forced password change and added the optional Change Password popup.
