# Payment verification
**Status:** In progress | **Last updated:** 2026-12-23 | **Owner area:** Accounts and Student portal

## 1. What it does
Students upload registration payment amount and proof through the existing private storage flow. Users with `payments:verify` review submitted proofs. Students see the status and rejection remarks and can submit a replacement after rejection.

## 2. Who can use it
Students can upload and view only their own proofs. Users with `payments:read` can list and preview organization payments. Active users with effective `payments:verify` can decide; organization administrators remain view-only, including with `ALL` scope.

## 3. Endpoints
| Method | Path | Auth | CSRF | Purpose |
|---|---|---|---|---|
| POST | `/api/student/me/payments/proof` | Student session | Yes | Upload or replace payment proof |
| GET | `/api/student/me/payments/:paymentId/proof` | Student session | No | Preview own proof |
| GET | `/api/organization/payments` | Tenant `payments:read` | No | List registration payments |
| GET | `/api/organization/payments/:paymentId/proof` | Tenant `payments:read` | No | Preview proof in the same organization |
| PATCH | `/api/organization/payments/:paymentId/verify` | Tenant session; `payments:verify` | Yes | Approve or reject a submitted payment |

## 4. Request / Response examples
Upload multipart fields include `stage`, positive `amount`, optional `utr` and `paidOn`, and one `file`. Approval requires `{ "decision": "VERIFIED", "utr": "bank-reference", "amountPaid": 25000 }`. If received and submitted amounts differ, include `reason`. Rejection requires `{ "decision": "REJECTED", "reason": "Proof is unreadable" }`.

## 5. Business rules & edge cases
- Placeholder rows with zero amount or no proof appear under Not submitted, are excluded from pending results and counts, and cannot be decided. No rows are deleted.
- Approval requires a proof, UTR, and positive received amount. Differing amounts require remarks. Rejection requires a reason.
- Only an active same-organization user with effective `payments:verify` can decide; organization administrators cannot. The list response includes `canDecide` for the UI. Review uses an organization-scoped conditional update and audit entry.
- Registration confirmation is returned only after a VERIFIED registration payment.
- Proof upload notifies active same-organization Accounts users. Decisions notify the student and linked counsellor; rejection includes the reason.
- Re-upload resets a rejected/pending payment to pending and clears prior decision remarks.
- Payment proofs are signature-checked PDF/JPG/PNG uploads capped at 2 MB and stored privately. Each upload is recorded in the existing `PaymentProof` table; the legacy file key remains on `Payment` for existing preview code. Accounts list responses expose only `hasProof`, never the private storage key.
- The Accounts Verify control is disabled until the reviewer opens the proof. The API independently enforces proof, active reviewer, same-tenant scope, required UTR/amount, and single pending-to-decision transition.
- A normalized verified registration UTR is unique within an organization. The service checks before writing and migration `20261223150000_verified_registration_utr_unique` adds race-safe enforcement.
- Approval creates a student-visible `StudentUpdate`, confirms registration, hands off eligible college applications, and notifies the student and counsellor with the decision date/time in IST. Rejection requires a reason and allows proof replacement.

## 6. Error cases
| Code | Meaning | What to do |
|---|---|---|
| `PAYMENT_PROOF_REQUIRED` | No submitted proof exists | Ask the student to submit proof first |
| `PAYMENT_ALREADY_REVIEWED` | Payment is no longer pending | Refresh the payment list |
| `VALIDATION_ERROR` | Required UTR, amount, reason, or amount-difference remarks are missing | Correct the review fields |
| `FORBIDDEN` | Caller lacks `payments:verify`, or is an organization administrator | Ask an organization administrator to grant the permission to an eligible employee |

## 7. Files involved
- `apps/api/src/modules/student/service.ts`
- `apps/api/src/modules/student/upload.ts`
- `apps/api/src/modules/payments/routes.ts`
- `apps/api/src/modules/payments/service.ts`
- `apps/web/src/lib/crm-workspace.ts`
- `apps/web/src/app/student/portal/page.tsx`
- `apps/web/src/app/dashboard/payments/page.tsx`
- `prisma/migrations/20261223150000_verified_registration_utr_unique/migration.sql`

## 8. Data / DB tables
Uses existing `Payment`, `PaymentVerification`, `AuditLog`, and `Notification` records and existing private student file storage. No migration or seed change is part of this step.

## 9. Security notes
Organization ID comes from the authenticated session. Payment queries and updates are tenant-scoped. Proof previews use authenticated routes. Decision writes check the active user and effective `payments:verify` permission in the same tenant transaction, with an explicit organization-admin exclusion.

## 10. How to test
Use the test database only (`crm_permissions_test`) after it is set up. Verify a user with `payments:verify` can decide; an organization admin, read-only user, and user from another organization cannot. In browser, upload a proof as a student; preview it as an eligible reviewer; reject with a reason; re-upload; approve with UTR and received amount; confirm the student sees confirmation and both decision parties receive notifications. Confirm placeholders appear under Not submitted and not in pending counts.

## 11. Change history
- 2026-12-22: Added Step 1 payment proof display, review rules, and notifications using existing APIs and storage.
- 2026-12-23: Added private proof metadata, proof-view gate, unique verified UTR protection, student Updates, and timestamped registration notifications. The additive UTR migration was not applied because guarded Prisma migration status failed in the schema engine.
