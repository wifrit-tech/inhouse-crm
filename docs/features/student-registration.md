# Student registration management
**Status:** In progress | **Last updated:** 2026-12-30 | **Owner area:** Student portal

## 1. What it does
The employee Students API lists registered students with registration timestamps and Active/Cancelled status. The Internal CRM Students page supports name, phone, and Student ID search, pagination, and a staff detail view. Registration time comes from `Student.createdAt` and is displayed in IST. Course is read from the linked Lead; missing values display as an em dash. Staff can cancel an unpaid registration with a required reason. Only an organization administrator can cancel one that has payments. Organization administrators can restore a cancelled registration. Cancellation preserves the student and all related records.

## 2. Who can use it
Only authenticated employees in an INTERNAL workspace may access the staff Students API. Organization administrators can manage students in their organization. Counsellors need `students:read` to view students, and `students:write` to cancel a registration, review documents or upload an admission letter. With either permission they still reach only students whose lead is assigned to them. Only organization administrators can restore registrations. A Lead Manager (active custom role `lead_manager`) with `students:read` can view the students of every lead they can see, including document previews. With `students:write` they can also cancel a registration, review documents and upload an admission letter for those students. Restoring stays with the admin and payment links with the assigned counsellor. A Lead Manager whose built-in role is COUNSELLOR follows the counsellor rules.

## 3. Endpoints
| Method | Path | Auth | CSRF | Purpose |
|---|---|---|---|---|
| GET | `/api/organization/students` | Organization admin, or counsellor or Lead Manager with `students:read` | No | List students in the caller's scope; optional `search`, `page`, `pageSize` query; pagination in `meta` |
| GET | `/api/organization/students/:id` | Organization admin, or assigned counsellor or Lead Manager with `students:read` | No | Read a scoped staff student detail |
| GET | `/api/organization/students/:studentId/documents/:documentId/file` | Organization admin, or assigned counsellor or Lead Manager with `students:read` | No | Preview a same-tenant document after current assignment authorization |
| POST | `/api/organization/students/:studentId/cancel-registration` | Organization admin, or assigned counsellor or Lead Manager with `students:write` | Yes | Cancel a registration; requires a reason. A paid one needs the organization admin and `confirmPaid` |
| POST | `/api/organization/students/:studentId/restore-registration` | Organization admin | Yes | Restore a cancelled registration |
| PATCH | `/api/organization/students/:studentId/documents/:documentId/review` | Assigned counsellor or Lead Manager with `students:write` | Yes | Verify or reject a document |
| POST | `/api/organization/students/:studentId/admission-letter` | Organization admin, or assigned counsellor or Lead Manager with `students:write` | Yes | Upload an admission letter |

## 4. Request / Response examples
Cancel with `{ "reason": "Duplicate registration" }`. The API returns HTTP 409 if already cancelled. For a student who has paid it returns 409 with the amount, and an organization admin confirms with `{ "reason": "...", "confirmPaid": true }`. Restore takes no body.

## 5. Business rules & edge cases
- Registration time is `Student.createdAt`; the employee UI displays date and time in Asia/Kolkata.
- The list response retains its prior fields and adds lead course and paginated `meta`; counsellor scope is applied before search and pagination.
- Student detail and document preview use the current lead assignee, so reassignment immediately removes the prior counsellor's access.
- Registering a student creates no payment. See [Payment verification](payment-verification.md).
- Status is Active when `cancelledAt` is null and Cancelled otherwise.
- Cancellation requires a trimmed, non-empty reason (maximum 1000 characters) and records timestamp, actor, and reason.
- A student has paid when a REGISTRATION payment is verified or a [consultancy payment](consultancy.md) was not reversed. Only an organization admin can then cancel, after confirming the amount. Payments stay on record and nothing is refunded. The student is listed on Cancelled Students.
- Only a same-organization linked user whose role is STUDENT and whose account is ACTIVE is disabled by cancellation. A missing account is allowed; a staff account is never set to DISABLED.
- Restore is organization-admin-only and re-enables the linked student account only when the matching cancellation audit event says that cancellation disabled it.
- Cancellation and restoration do not delete or modify student, document, payment, or membership rows.
- The student portal continues to use its separate `/student/portal` route and APIs.

### Find counsellors who need a grant
Built-in counsellor grants default to `NONE`, so run this read-only report before deploying. It lists active counsellors in INTERNAL workspaces who lack `students:read` or `students:write`, using the same permission resolver as the API. PostgreSQL runs it in read-only transactions, so it cannot change data.

```sh
cd apps/api
npm run build
node dist/modules/student/list-counsellor-access.js
```

It reads `LOCAL_DATABASE_URL`, or `NEON_DATABASE_URL` when `NODE_ENV=production`. Grant access in Org Hub > Employees > Permissions. The output contains staff names and emails, so do not share it publicly.

## 6. Error cases
| Code | Message | What to do |
|---|---|---|
| `FORBIDDEN` | You do not have permission to do this. Ask your organization admin for access to student records. | Ask an admin for `students:read` or `students:write`. |
| `REGISTRATION_ALREADY_CANCELLED` | This student registration is already cancelled. | Refresh the Students list. |
| `VERIFIED_REGISTRATION_PAYMENT`, `CONSULTANCY_FEE_PAID` | This student has already paid, so only your Organization Admin can cancel the registration. | Ask your Organization Admin. |
| `CONFIRM_PAID_CANCELLATION` | This student has paid the amount shown. | Check it and confirm in the popup. |
| `REGISTRATION_NOT_CANCELLED` | This student registration is not cancelled. | Refresh the Students list. |

## 7. Files involved
- `apps/api/src/modules/student/staff-routes.ts`
- `apps/api/src/modules/student/staff-access.integration.test.ts`
- `apps/api/src/modules/student/counsellor-access.ts`, `apps/api/src/modules/student/list-counsellor-access.ts` (read-only report)
- `apps/api/src/modules/student/registration-cancellation.ts`
- `apps/api/src/modules/student/registration-cancellation.test.ts`
- `prisma/schema.prisma`
- `prisma/migrations/20261217180000_student_registration_cancellation/migration.sql`

## 8. Data / DB tables
`Student` has nullable `cancelledAt`, `cancelledById`, and `cancelReason`. A database check requires all three to be null or all three to be populated with a non-empty reason. `cancelledById` references `User(id, organizationId)`. Migration `20261217180000_student_registration_cancellation` was applied to local `crm_dev` on 2026-12-17; it added the columns and constraints without resetting the database.

## 9. Security notes
- Organization scope comes from the authenticated session. Counsellor requests check the effective permission first, and queries always include the assigned lead predicate, whatever the permission scope.
- Cancellation uses a conditional update on `cancelledAt IS NULL`; student/account/audit writes occur in the same transaction.
- Cancellation audit metadata records the amount paid, concession and dues, and whether the operation disabled a linked student account; restore uses that record to decide whether to re-enable it.

## 10. How to test
1. Confirm `npx prisma migrate status` reports the migration applied to the intended development database.
2. Test an organization admin, an assigned counsellor, an unassigned counsellor, another organization, and an unauthorized employee role.
3. Cancel an unpaid student with a reason, attempt a second cancellation, and test a student with no user account or a linked staff account.
4. Confirm a counsellor cannot cancel a student with a verified registration payment, an organization admin can after confirming the amount, and restore works only for an organization admin.
5. Confirm student, document, payment, and membership rows remain present.
6. As two counsellors, verify list search/page, detail, and document preview boundaries before and after reassignment.

## 11. Change history
- 2026-12-17: Applied the additive cancellation migration to local `crm_dev`; staff cancellation/restoration actions now match the database schema.
- 2026-12-26: A registration cannot be cancelled while the student has an open [payment link](razorpay-payments.md); the student detail returns `paymentLink` and `registrationPaid`.
- 2026-12-26: Registration no longer creates an empty registration payment.
- 2026-12-26: Counsellors now need `students:read` or `students:write` in the staff Students API; added a read-only report of counsellors who lack them. Organization admins are unchanged.
- 2026-12-30: Lead Managers with `students:read` can view students. With `students:write` they can cancel registrations, review documents and upload admission letters.
- 2026-12-29: The organization admin can cancel a student who has paid, after confirming the amount. Counsellors cannot, also when only consultancy fees were paid. No migration.
