# Admission portal
**Status:** âœ… Completed | **Last updated:** 2026-12-18 | **Owner area:** Admission Department

## 1. What it does
Provides an Admission-only workspace to review verified student applications, update each college application independently, manage exam/interview details and admission letters, and let Organization Admin assign college access and application ownership. Students receive a safe Updates feed in their existing portal.

Admission employees are sent to `/admission` after password/MFA login and when they open the login page with an existing session. The overview groups only applications returned for that employee, one row per student, with each assigned college preference and status. It does not indicate that other applications exist. The Students list has a status action per application.

## 2. Who can use it
- Admission employees: `applications:read SELF`, `applications:manage SELF`, `colleges:read SELF`; only assigned applications for colleges with current employee access are visible.
- Admission read grants are `SELF` for new and existing Internal CRM organizations. Additive migrations repair missing or mismatched grants; application assignment and college access filters still constrain records.
- Organization Admin: existing organization-wide application and college permissions; can grant/revoke college access, assign/reassign applications, and withdraw-and-replace a processed preference.
- Admission college access is limited to four colleges per employee. The Admin selector lists active Admission users only and displays their current assigned-college count; concurrent assignments are serialized in the tenant transaction.
- Accounts: approved `payments:write ALL`; can verify/reject a registration payment. A verified registration payment is required before applications enter the admission queue.
- Tenant scope comes from authenticated context. Request-supplied organization IDs are ignored/rejected by existing tenant middleware and Prisma scoping.

## 3. Endpoints
| Method | Path | Auth | CSRF | Purpose |
|---|---|---|---|---|
| GET | `/api/organization/admissions/me` | Admission / Org Admin | No | Profile and assigned colleges |
| GET | `/api/organization/admissions/overview` | Admission / Org Admin | No | Application, college and status counts |
| GET | `/api/organization/admissions/colleges` | Admission / Org Admin | No | Colleges available to the employee |
| GET | `/api/organization/admissions/colleges/:collegeId/applications` | Admission / Org Admin | No | Paginated applications for a college |
| GET | `/api/organization/admissions/applications` | Admission / Org Admin | No | Filtered, paginated application list |
| GET | `/api/organization/admissions/applications/:applicationId` | Admission / Org Admin | No | Authorized student/application detail and exam choices |
| PATCH | `/api/organization/admissions/applications/:applicationId/status` | Admission / Org Admin | Yes | Update application status and staff remarks |
| PATCH | `/api/organization/admissions/applications/:applicationId/exam` | Admission / Org Admin | Yes | Update exam/interview type, time, mode, status, result and remarks |
| POST | `/api/organization/admissions/applications/:applicationId/letter` | Admission / Org Admin | Yes | Upload private PDF letter; records letter and status atomically |
| GET | `/api/organization/admissions/applications/:applicationId/letter/file` | Admission / Org Admin | No | Authorized private letter preview |
| GET | `/api/organization/admissions/applications/:applicationId/documents/:documentId/file` | Admission / Org Admin | No | Authorized private student-document preview |
| POST | `/api/organization/admissions/applications/:applicationId/assignment` | Org Admin | Yes | Assign/reassign an eligible application to an employee with college access |
| DELETE | `/api/organization/admissions/applications/:applicationId/assignment` | Org Admin | Yes | Remove the current application assignee and record history |
| POST | `/api/organization/admissions/applications/:applicationId/withdraw-and-replace` | Org Admin | Yes | Withdraw the old record and create a replacement, preserving history |
| GET | `/api/organization/admissions/applications/:applicationId/assignment-history` | Org Admin | No | Application assignment history |
| GET | `/api/organization/admissions/colleges/:collegeId/access-history` | Org Admin | No | College access history |
| GET | `/api/organization/employees/admission-assignees` | Org Admin | No | Active Admission employees and assigned-college counts |
| POST / DELETE | `/api/organization/colleges/:id/employees/:employeeId` | Org Admin | Yes | Grant/remove employee college access; records history |
| PATCH | `/api/organization/payments/:paymentId/verify` | Accounts / Org Admin | Yes | Verify/reject pending registration payment and notify Admission employees on verification |

## 4. Request / response examples
- Status: `PATCH .../status` with `{ "status": "UNDER_COLLEGE_REVIEW", "remarks": "Internal note" }`.
- Exam: `PATCH .../exam` with `{ "examTypeId": "...", "examAt": "2026-12-18T09:00:00.000Z", "examModeId": "...", "examStatus": "SCHEDULED", "result": null, "remarks": "Internal note" }`.
- Payment verification: `PATCH .../verify` with `{ "decision": "VERIFIED", "remarks": "Checked" }`.
- Student Updates contain only `{ id, collegeName, event, message, createdAt }`; internal remarks and file keys are omitted.

## 5. Business rules & edge cases
- Only students with a verified `REGISTRATION` payment and not cancelled are included.
- Employee list queries filter to assigned applications in accessible colleges. Direct requests for an inaccessible college or application are denied with HTTP 403; an empty normal list remains HTTP 200.
- `WITHDRAWN` is available only to Organization Admin in the status control and routes to the existing withdraw-and-replace flow; it is never sent to the ordinary status endpoint. The old application and history are preserved.
- An Admission employee must both own the application assignment and have current college access. Reassignment removes the previous employee's visibility.
- Organization Admin can unassign an application; the action clears only its current assignee and records assignment history and an audit event.
- College applications remain independent. Reordering an untouched preference updates the existing application row; an untouched, unassigned application removed from preferences may be deleted. Records with assignment, status, letter, exam, or history are protected from student preference edits. Organization Admin withdraws the old row and creates a replacement, retaining the prior record.
- `ADMISSION_LETTER_RECEIVED` cannot be set until a private PDF letter is attached. Upload, application status, history and notifications are saved in a tenant transaction.
- `WITHDRAWN` remains an Org Admin-only withdraw-and-replace operation. The old application is retained and the replacement college is explicit; employee status changes never cascade to another application.
- Exam and status changes create history with separate student-facing messages and internal remarks. Students only see non-null student-facing messages.
- Invitation and visa status and private file are stored independently per CollegeApplication. Flight details and ticket file belong to Student; Admission managers can access organization-wide, while employees need a current application assignment and college access.
- Exam, invitation, visa, and flight lookup values are inserted with skip-duplicate behavior for new organizations. Existing local organizations use `npm run seed:admission-lookups:test --workspace=apps/api`, which reads only `apps/api/.env.test` `LOCAL_DATABASE_URL` and requires loopback host plus database `crm_dev`.
- Each status transition writes an `AuditLog` entry; letter receipt and withdraw-and-replace also audit their status changes.
- Registration payment verification triggers an in-app eligibility notification to active Admission employees. Letter receipt and exam updates notify the student and counsellor.

## 6. Error cases
- `401` â†’ log in again.
- `403` â†’ the role or permission does not allow this action.
- `404` â†’ the application is outside the caller's tenant/assignment scope or no longer available.
- `409 LETTER_REQUIRED` â†’ attach the letter before choosing that status.
- `409 PREFERENCE_LOCKED` â†’ the student must contact Admission; Org Admin can withdraw and replace the application.
- `409 COLLEGE_ACCESS_REQUIRED` â†’ grant the employee access to that college first.

## 7. Files involved
- `apps/api/src/modules/admissions/routes.ts`, `service.ts`
- `apps/api/src/modules/colleges/service.ts`, `apps/api/src/modules/employees/routes.ts`
- `apps/api/src/modules/student/service.ts`
- `apps/web/src/app/admission/*`, reusable `apps/web/src/components/portal-shell.tsx`, `apps/web/src/app/student/portal/internal-portal.tsx`
- `apps/web/src/lib/crm-workspace.ts`, `workspace-navigation.ts`

## 8. Data / DB tables
Uses existing `Organization`, `User`, `RoleGrant`, `Student`, `Payment`, `College`, `CollegeApplication`, `EmployeeCollegeAccess`, `LookupValue`, `Notification`, and `AuditLog`. Adds `EmployeeCollegeAccessHistory`, `CollegeApplicationHistory`, and `CollegeApplicationAssignmentHistory`, plus `CollegeApplication.withdrawnAt`.

## 9. Security notes
History foreign keys use `ON DELETE RESTRICT`, so deleting an application/employee/college cannot cascade-delete its history. History rows are append-only to the app role (SELECT and INSERT grants only); all three tables enable and force tenant RLS. File access is through authenticated API endpoints with existing private storage handling; no public file URLs are returned. Student serialization omits `internalRemarks` and private file keys.

## 10. How to test
1. Apply migrations `20261217190000_admission_portal_history` and `20261217200000_admission_withdrawn_preferences` before deploying.
2. Verify registration payment as Accounts; active Admission employees should receive an eligibility notification.
3. Grant college access as Org Admin, assign an eligible application, and confirm the employee sees it; reassign and confirm the former employee receives 404 / no longer sees it.
4. Update status and exam; attach a PDF before setting letter-received. Confirm student portal Updates show the college/message/date and do not show internal remarks.
5. Run API tests (276 passed, 1 skipped on Windows due to symlink restrictions), web routing/grouping tests (5 passed), API typecheck/build, changed-file web lint, and the web production build.

## 11. Change history
- 2026-12-17: Added the Admission portal, assignment and access history, payment-gated eligibility, safe student updates, private letter workflow, approved role grants, and regression tests.
- 2026-12-18: Routed Admission employee logins to the portal, grouped assigned applications per student, added per-application status actions, and covered login, grouping, assignment isolation, payment eligibility, and status auditing.
- 2026-12-22: Added invitation, visa, and student flight-ticket workflows, tenant-scoped portal file access, idempotent lookup provisioning, and status/file notifications.

