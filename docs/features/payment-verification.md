# Payment verification
**Status:** In progress | **Last updated:** 2026-12-31 | **Owner area:** Accounts and Student portal

## 1. What it does
Students send the UTR and receipt of a registration payment from their [Payment section](registration-payment.md). Users with `payments:verify` review submitted proofs. Students see the status and rejection remarks and can submit a replacement after rejection.

## 2. Who can use it
Students can upload and view only their own proofs. Users with `payments:read` or `payments:verify` can list, count and preview payments in their own organization; denying only `payments:read` does not remove this from a user who can verify. Active users with effective `payments:verify` can decide; organization administrators remain view-only, including with `ALL` scope.

## 3. Endpoints
| Method | Path | Auth | CSRF | Purpose |
|---|---|---|---|---|
| POST | `/api/student/me/payments/proof` | Student session | Yes | Send a receipt for the unpaid part of the ₹20,000, paid without the Payment section |
| GET | `/api/student/me/payments/:paymentId/proof` | Student session | No | Preview own proof |
| GET | `/api/organization/payments` | Tenant `payments:read` or `payments:verify` | No | List registration payments |
| GET | `/api/organization/payments/counts` | Tenant `payments:read` or `payments:verify` | No | Count registration payments by status |
| GET | `/api/organization/payments/:paymentId/proof` | Tenant `payments:read` or `payments:verify` | No | Preview proof in the same organization |
| GET | `/api/organization/payments/:paymentId/online-details` | Same, and only the `ACCOUNTS` and `CRM_ORGANIZATION_ADMIN` roles | No | Details of a Razorpay payment |
| PATCH | `/api/organization/payments/:paymentId/verify` | Tenant session; `payments:verify` | Yes | Approve or reject a submitted payment |

## 4. Request / Response examples
Upload multipart fields are positive `amount`, `utr`, `paidOn` (not in the future) and one `file`. Approval requires `{ "decision": "VERIFIED", "utr": "bank-reference", "amountPaid": 25000 }`. If received and submitted amounts differ, include `reason`. Rejection requires `{ "decision": "REJECTED", "reason": "Proof is unreadable" }`.

Online details return `studentName`, `registrationId`, `amount`, `status`, `paidAt`, `method`, `razorpayPaymentId`, `razorpayLinkId`, `bankReference`, `createdBy` and `razorpayReachable`. The method, exact time and bank reference are read from Razorpay each time View Details is opened and are not saved. Any of them can be null, for example a card payment without a bank reference. When Razorpay does not answer, `razorpayReachable` is false, the saved details are returned, and `paidAt` is the time the CRM confirmed the payment. Payer email, phone and card details are never returned.

## 5. Business rules & edge cases
- Since 2026-12-30 each registration payment belongs to an attempt and shows the account it was paid into (`receivedIn`). Approval sets the attempt to `PAID`, and rejection to `FAILED` with the reason.
- Registration creates no payment. Since 2026-12-31 every `POST /api/student/me/payments/proof` creates its own `REGISTRATION` payment, so it is in the Accounts list at once and a rejected receipt stays in the history. It needs a saved form, a valid file and an amount of at least ₹0.01. The same receipt sent twice within a minute is saved once.
- The amount can never be above what remains of the ₹20,000 after verified and pending money, and nothing is accepted once ₹20,000 is verified (`REGISTRATION_ALREADY_PAID`).
- Receipts sent before that have the stage `REMAINING` and are not on the Accounts Payments page. They are checked in [Student Receipts](consultancy.md), which also lists the newer ones. While pending they use the student's limit (`olderReceipts` in `readRegistrationFee`), but they do not lower what Accounts may approve for another payment. Verifying one turns it into a `REGISTRATION` payment.
- Registrations before 2026-12-26 left empty pending rows (zero amount, no proof). They are kept in the database, left out of every Accounts list and count and of the student portal, and cannot be decided. A new receipt gets its own row.
- The list accepts `status` as `PENDING`, `VERIFIED` or `REJECTED` only.
- Approval requires a proof, UTR, and a received amount of at least ₹0.01. Differing amounts require remarks. Rejection requires a reason.
- Only an active same-organization user with effective `payments:verify` can decide on the Payments page, and in Student Receipts also one with `consultancy:verify-receipts`; organization administrators cannot. The list response includes `canDecide` for the UI. Review uses an organization-scoped conditional update and audit entry.
- Registration is confirmed only when the full ₹20,000 is verified (`Student.registrationCompletedAt`).
- A UTR that is already verified, or pending for another student or stage, is refused in any letter case. Two students submitting the same UTR at the same instant can both be pending; the unique index still stops the second approval.
- Approval is refused with `UTR_ALREADY_USED` when the UTR is already on a [consultancy payment](consultancy.md) that was not reversed, or on a refund.
- A registration proof is refused while the student has an open [payment link](razorpay-payments.md), or once registration is paid.
- Online payments appear in the list as verified with `paidOnline: true` and need no review.
- If no Admission employee can take an application, organization administrators are notified.
- Proof upload notifies active same-organization Accounts users, and in INTERNAL workspaces those with Verify Student Receipts (`payments/receipt-notices.ts`). Decisions notify the student and linked counsellor; rejection includes the reason.
- The list returns `submittedAt`: the latest proof upload time, falling back to `paidOn`, then `createdAt`.
- After a rejection the student sends a new receipt, also with the same UTR. The rejected payment and its reason stay.
- Payment proofs are signature-checked PDF/JPG/PNG uploads capped at 2 MB and stored privately in Cloudinary; see [Student documents](student-documents.md) for the format and for older local files. Each upload is recorded in the existing `PaymentProof` table; the same file key is kept on `Payment` for previews. The file is uploaded after the first check and removed again if the payment cannot be saved. Accounts list responses expose only `hasProof`, never the private storage key.
- The Accounts Verify control is disabled until the reviewer opens the proof. The API independently enforces proof, active reviewer, same-tenant scope, required UTR/amount, and single pending-to-decision transition.
- A normalized verified registration UTR is unique within an organization. The service checks before writing and migration `20261223150000_verified_registration_utr_unique` adds race-safe enforcement.
- Approval creates a student-visible `StudentUpdate`. When the fee is complete it also confirms registration, hands off eligible college applications, and notifies the student and counsellor with the decision date/time in IST. Rejection requires a reason and allows proof replacement.

## 6. Error cases
| Code | Meaning | What to do |
|---|---|---|
| `PAYMENT_PROOF_REQUIRED` | No submitted proof exists | Ask the student to submit proof first |
| `PAYMENT_ALREADY_REVIEWED` | Payment is no longer pending | Refresh the payment list |
| `VALIDATION_ERROR` | Required UTR, amount, reason, or amount-difference remarks are missing | Correct the review fields |
| `FORBIDDEN` | Caller lacks `payments:verify`, or is an organization administrator | Ask an organization administrator to grant the permission to an eligible employee |
| `UTR_ALREADY_USED` | The UTR was already submitted | Check the number |
| `PAYMENT_LINK_ACTIVE` | The student has an open payment link | Pay it, or ask the counsellor to cancel it |
| `REGISTRATION_ALREADY_PAID` | The full ₹20,000 is verified | Nothing to do. Accounts records any other payment |
| `ABOVE_REGISTRATION_FEE` | More than what remains, with payments being checked | Send a smaller amount, or wait for the check |

## 7. Files involved
- `apps/api/src/modules/student/service.ts`, `payment-proof.ts`
- `apps/api/src/modules/student/upload.ts`
- `apps/api/src/modules/payments/routes.ts`
- `apps/api/src/modules/payments/service.ts`
- `apps/api/src/modules/payments/access.integration.test.ts`
- `apps/api/src/modules/payments/online-details.ts`
- `apps/web/src/features/payments/VerifyPaymentModal.tsx`, `ProofViewer.tsx`, `OnlinePaymentDetails.tsx`
- `apps/web/src/lib/crm-workspace.ts`
- `apps/web/src/app/student-portal/page.tsx`, `apps/web/src/app/accounts-portal/payments/page.tsx`, `apps/web/src/app/payments/page.tsx`
- `prisma/migrations/20261223150000_verified_registration_utr_unique/migration.sql`

## 8. Data / DB tables
Uses existing `Payment`, `PaymentVerification`, `AuditLog`, and `Notification` records and existing private student file storage. No migration or seed change is part of this step.

## 9. Security notes
Organization ID comes from the authenticated session. Payment queries and updates are tenant-scoped. Proof previews use authenticated routes. Decision writes check the active user and effective `payments:verify` permission in the same tenant transaction, with an explicit organization-admin exclusion.

## 10. How to test
Use the test database only (`crm_permissions_test`) after it is set up. Verify a user with `payments:verify` can decide; an organization admin, read-only user, and user from another organization cannot. In browser, upload a proof as a student; preview it as an eligible reviewer; reject with a reason; re-upload; approve with UTR and received amount; confirm the student sees confirmation and both decision parties receive notifications. Register a student and confirm no payment appears until the student submits proof.

## 11. Change history
- 2026-12-31: A UTR that is on a refund is refused too. Money above ₹20,000 goes to [Refunds](consultancy.md).
- 2026-12-31: Receipts can also be checked in [Student Receipts](consultancy.md), with a permission of its own.
- 2026-12-31: Receipts from the student's Payments page are registration payments with their own row and stay within the unpaid amount. No migration.
- 2026-12-30: Registration payments come from the Payment section and can be paid in parts. The review popup shows the account.
- 2026-12-22: Added Step 1 payment proof display, review rules, and notifications using existing APIs and storage.
- 2026-12-23: Added private proof metadata, proof-view gate, unique verified UTR protection, student Updates, and timestamped registration notifications. The additive UTR migration was not applied because guarded Prisma migration status failed in the schema engine.
- 2026-12-26: Payment read routes also accept `payments:verify`, added `submittedAt`, and moved the review modal to a shared component for the [Accounts portal](accounts-portal.md). No migration.
- 2026-12-26: Payments are created only when a student submits proof of at least ₹0.01; registration no longer adds an empty row. Removed the `NOT_SUBMITTED` filter and an unused approval function in the admissions service. No migration and no existing rows changed.
- 2026-12-26: UTR and payment date are now required for proofs, and reused UTRs are refused at upload. Added online payments through [Razorpay payment links](razorpay-payments.md).
- 2026-12-27: Payment proofs are stored in Cloudinary instead of on the API server, and a student's own proof now opens in the browser instead of downloading.
- 2026-12-27: Added View Details for online payments, and a proof viewer that shows the whole file, with zoom for images and Open in new tab. No migration.
- 2026-12-29: A UTR used for a consultancy payment can no longer be approved for a registration payment. No migration.
