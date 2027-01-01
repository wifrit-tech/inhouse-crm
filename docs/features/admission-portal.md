# Admission portal
**Status:** In progress | **Last updated:** 2027-01-01 | **Owner area:** Admission Department

## 1. What it does
Provides an Admission-only workspace to review verified student applications, update each college application independently, manage exam/interview details and admission files, and assign applications to employees who can access each college. Payment approval assigns the application when the college has one eligible employee, and shares it between all of them when there are several. Students receive statuses, reasons, private file downloads, and Updates in their existing portal.

Admission employees are sent to `/admission` after password/MFA login and when they open the login page with an existing session. The overview groups only applications returned for that employee, one row per student, with each assigned college preference and status. It does not indicate that other applications exist. The Students list has a status action per application.

## 2. Who can use it
- Admission employees: `applications:read SELF`, `applications:manage SELF`, `colleges:read SELF`; applications of colleges they can access are visible while assigned to them or to nobody.
- Application updates and uploads accept either effective `applications:manage` or `students:write`. `applications:manage SELF` covers the authenticated employee's own and unassigned applications; `students:write` allows updates across applications at colleges the authenticated employee can access. Both remain organization-scoped and require current college access. `applications:manage ALL` remains required for assignment management. The page disables mutation controls when neither update permission nor college access is present; server checks remain authoritative.
- Admission read grants are `SELF` for new and existing Internal CRM organizations. Additive migrations repair missing or mismatched grants; application assignment and college access filters still constrain records.
- Application assignment managers: effective `applications:manage ALL`; can view unassigned applications and assign/reassign them to an active Admission employee with access to that college. Organization Admin retains this access. No new role or permission is introduced.
- Organization Admin: existing organization-wide college permissions; can grant/revoke college access and withdraw-and-replace a processed preference.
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
| GET | `/api/organization/admissions/applications/:applicationId/assignees` | `applications:manage ALL` | No | Employees with access to the application's college |
| PATCH | `/api/organization/admissions/applications/:applicationId/status` | `applications:manage` or `students:write`, assignment and college access | Yes | Update application status and staff remarks |
| PATCH | `/api/organization/admissions/applications/:applicationId/documents/:documentId/review` | Assigned employee with college access or `applications:manage ALL` | Yes | Closed. Answers 410, because documents are checked in [Verification 1 and 2](documents.md) |
| PATCH | `/api/organization/admissions/applications/:applicationId/exam` | `applications:manage` or `students:write`, assignment and college access | Yes | Update exam/interview type, time, mode, status, result and remarks |
| POST | `/api/organization/admissions/applications/:applicationId/letter` | `applications:manage` or `students:write`, assignment and college access | Yes | Upload private PDF letter; records letter and status atomically |
| GET | `/api/organization/admissions/applications/:applicationId/letter/file` | Admission / Org Admin | No | Authorized private letter preview |
| GET | `/api/organization/admissions/applications/:applicationId/documents/:documentId/file` | Admission / Org Admin | No | Authorized private student-document preview |
| POST | `/api/organization/admissions/applications/:applicationId/assignment` | `applications:manage ALL` | Yes | Assign/reassign an eligible application to an employee with college access |
| DELETE | `/api/organization/admissions/applications/:applicationId/assignment` | `applications:manage ALL` | Yes | Remove the current application assignee and record history |
| POST | `/api/organization/admissions/applications/:applicationId/withdraw-and-replace` | Org Admin | Yes | Withdraw the old record and create a replacement, preserving history |
| GET | `/api/organization/admissions/applications/:applicationId/assignment-history` | Org Admin | No | Application assignment history |
| GET | `/api/organization/admissions/colleges/:collegeId/access-history` | Org Admin | No | College access history |
| GET | `/api/organization/employees/admission-assignees` | Org Admin | No | Active Admission employees and assigned-college counts |
| POST / DELETE | `/api/organization/colleges/:id/employees/:employeeId` | Org Admin | Yes | Grant/remove employee college access; records history |
| PATCH | `/api/organization/payments/:paymentId/verify` | Accounts / Org Admin | Yes | Verify/reject pending registration payment and notify Admission employees on verification |
| GET | `/api/organization/admissions/portal/overview` | Admission | No | Counts unique assigned students by admission stage and pending document state |
| GET | `/api/organization/admissions/portal/applications` | Admission | No | Search/filter/paginate unique students after grouping assigned college applications |
| GET | `/api/organization/admissions/portal/students/:studentId` | Admission | No | Shared student/document/flight summary and that employee's college applications |

## 4. Request / response examples
- Status: `PATCH .../status` with `{ "status": "UNDER_COLLEGE_REVIEW", "remarks": "Internal note" }`.
- Exam: `PATCH .../exam` with `{ "examTypeId": "...", "examAt": "2026-12-18T09:00:00.000Z", "examModeId": "...", "examStatus": "SCHEDULED", "result": null, "remarks": "Internal note" }`.
- Payment verification: `PATCH .../verify` with `{ "decision": "VERIFIED", "remarks": "Checked" }`.
- Student Updates contain only `{ id, collegeName, event, message, createdAt }`; internal remarks and file keys are omitted.

## 5. Business rules & edge cases
- The separate `/admission-portal` UI is for exact `ADMISSION` role accounts. Login and staff-page navigation redirect only that role; `/settings/security` stays outside the portal shell. Other roles and existing `/admissions` screens retain their existing routes.
- `admissionRoleApiBoundary` is the central API boundary for ADMISSION users. It allows auth/security, notifications, assigned admission application workflows, assigned college reads, and the endpoints used by `/admission-portal/agent-students` (see [Admission Agents](admission-agents.md)), independent of broader role grants. It blocks leads, students, the Agent list and Agent changes, lookups, contacts, payments, reports, college management, and assignment-management endpoints. Permission records are unchanged. The listed `/api/organization/batches` routes pass the boundary, and each one then needs its own batch permission. Without them the Batch heading is hidden and the API returns 403 (see [Batches](batches.md)).
- ADMISSION list, detail, mutation, and file access require the authenticated employee to be the current application assignee and to have current college access. `applications:manage ALL` and `students:write` do not widen Admission-role assignment scope. Admin assignment and organization-wide access remain as before.
- Portal rows are grouped by student after assignment filtering. College and status filters must match the same application, and only matching applications stay in the row; an application with no status counts as `CREATED`. Search then matches the student or a remaining college. Pagination is after grouping. Database application records remain one per college.
- Portal cards count unique students. A student may count in more than one status card when separate visible college applications have different statuses. Pending Docs counts a student once when the newest version of any shared document is `UPLOADED`, `UNDER_REVIEW`, `REJECTED`, or `RE_UPLOAD_REQUIRED`.
- Admission Apply uses the existing status API. For Admission-role requests only, it is accepted from `READY_FOR_SUBMISSION`; the backend rejects an early or repeated Apply. Admin and other role status behavior is unchanged.
- Documents are view-only here and show their verification status. HIV Reports are left out, also from Pending Docs, without `documents:view-hiv`.
- Document review displays the existing uploader/time or reviewer/time when present. Flight ticket last updater/time comes from existing student ticket audit events. No schema migration was added.
- Admission application status lookups (`CREATED` through `WITHDRAWN`) are provisioned with the existing idempotent admission lookup seed for new organizations and by `seed-existing-lookups` for existing local organizations. Student document rejection is also seeded.
- Status, document review, exam, invitation, visa, letter, and file actions apply the same tenant, application assignment, and college access predicate used by the application detail view. For roles other than `ADMISSION`, letter upload requires `APPLIED`; exam/interview requires `APPLIED` or `ADMISSION_LETTER_RECEIVED`; the letter does not wait for the exam; invitation requires a completed exam/interview; visa requires invitation `RECEIVED`. `user.role === "ADMISSION"` skips only these step checks and can work in any order. Document review has no stage check for any role.
- Portal detail opens one college application at `/admission-portal/applications/<slug>`. Older `:studentId?applicationId=...` links redirect to it. Tabs are Documents, Exam/Interview, Admission Letter, Invitation, Visa, Flight Ticket; the order is display only. List filters and page live in the URL, with the college as a readable name, and Back returns to them through session storage. The staff `/admissions/applications` drawer opens with View Details and keeps its own tabs: Documents, Exam / Interview, Admission Letter, Visa & Invitation, Batch, Flight Ticket, Assignment & History.
- `/admissions/exam-interview` (Organization Admin) lists applications with the status `APPLIED` through `GET .../applications?status=APPLIED`. Edit opens `ExamInterviewForm`, the same form as in the drawer. An application leaves this list when its status changes, for example after the letter is uploaded, and its exam is then edited from Applications.
- The options of Exam Type, Exam Mode and all statuses come from Settings > Dropdowns, also those an administrator added. An added status follows the rules of the built-in one it works like. See [Dropdown options](dropdowns.md). The form needs a type unless the status is `NOT_REQUIRED`, and a mode, date and time for `SCHEDULED` and `RESCHEDULED`. The API does not check this. A saved option that was switched off is shown and kept until another one is chosen. The application detail returns `examTypes` and `examModes` (`id`, `code`, `label`) and `dropdowns` with the options of the five statuses. The lists return `meta.statuses` and `meta.examStatuses`.
- The tab Additional Details shows the fields of Settings > Custom Fields, only when there are any (INTERNAL). They are saved with `PATCH .../applications/:id/custom-fields`, which follows the same assignment and college access as the other changes of an application. A filled field counts as work on the application, so the student can no longer leave that college. See [Custom fields](custom-fields.md).
- Settings > Custom Fields can also rename the fields of the application form and hide Exam Result, the exam Remarks and May Enter From (INTERNAL). Saving the exam or the invitation keeps what a hidden field holds.
- Staff-issued letters are removed from the Documents list for `ADMISSION`. A letter uploaded from the staff Students page has no recorded college. It appears in the Admission Letter tab (`staffLetters`) only when the student has exactly one application, counting withdrawn ones, that existed at upload time. Otherwise `hasUnplacedLetter` shows a notice, and the file endpoint returns 404. Known gap: if a second, untouched preference was deleted after the upload, the remaining application looks like the only one. Recording the application on `StudentDocument` would need a migration.
- `students:write` is an additional permission for existing student/application update routes. It does not change permission records, role grants, assignment visibility, college access, or PostgreSQL RLS. `applications:manage` remains available and continues to govern assignment management.
- Student-visible application updates include the college and new status. Exam updates include type, date/time in IST, mode, result, and exam status; internal remarks remain private.
- Only students with a verified `REGISTRATION` payment and not cancelled are included.
- Employee list queries filter to own and unassigned applications in accessible colleges. Direct requests for an inaccessible college or application are denied with HTTP 403; an empty normal list remains HTTP 200.
- `WITHDRAWN` is available only to Organization Admin in the status control and routes to the existing withdraw-and-replace flow; it is never sent to the ordinary status endpoint. The old application and history are preserved.
- An Admission employee must both own the application assignment and have current college access. Reassignment removes the previous employee's visibility.
- Organization Admin can unassign an application; the action clears only its current assignee and records assignment history and an audit event.
- College applications remain independent. Reordering an untouched preference updates the existing application row; an untouched, unassigned application removed from preferences may be deleted. Records with assignment, status, letter, exam, or history are protected from student preference edits. Organization Admin withdraws the old row and creates a replacement, retaining the prior record.
- `ADMISSION_LETTER_RECEIVED` cannot be set until a private PDF letter is attached. Upload, application status, history and notifications are saved in a tenant transaction.
- Payment approval preserves existing applications and assignments; a missing Agent college snapshot preference is created idempotently. With one active Admission employee who can access the college, that employee is assigned. With several, it stays unassigned, each is notified once (`admission.application_available`), and all can view and update it until an Admin assigns one. With no eligible employee, the Admins are alerted, the application remains unassigned and payment approval continues.
- `CollegeApplication.slug` is unique in the organization and never changes. `assignApplicationSlugs` must run after any code that creates applications. `GET /api/organization/admissions/applications/by-slug/:slug` returns 404 unless the caller may open the application.
- Detail and list responses include `assignedTo` and, while nobody is assigned, `eligibleOfficers`. `student.email` falls back to the login email.
- While a paid application is unassigned and untouched, the student can still change its college.
- Application status changes and file changes are audited. Document decisions are audited by the Documents module.
- Student document states use `student_document_status`, separately from college application states. `UPLOADED`, `UNDER_REVIEW`, `APPROVED`, `REJECTED`, and `RE_UPLOAD_REQUIRED` are added through the existing idempotent lookup helper. Existing local organizations can receive missing values with `npm run seed:admission-lookups:local --workspace=apps/api`; it is restricted to loopback `crm_dev` and does not reset existing values. Students can upload a new version at any stage, including after approval; it starts as `UPLOADED` and earlier versions are kept. The portal shows the newest version for review and lists the others under Older versions.
- Student-only routes `/api/student/me/documents/:id/file?download=1` and `/api/student/me/admissions/:applicationId/:kind/file?download=1` enforce ownership. Internal student UI is `apps/web/src/app/student/portal/page.tsx` rendering `internal-portal.tsx`.
- The backfill command `npm run backfill:admission-handoff --workspace=apps/api -- --organization=<id>` is dry-run by default; apply requires `--apply --confirm-organization=<same-id>`. It was not run. Students with no stored application preference and no Agent college snapshot are reported without inventing a preference.
- `WITHDRAWN` remains an Org Admin-only withdraw-and-replace operation. The old application is retained and the replacement college is explicit; employee status changes never cascade to another application.
- Exam and status changes create history with separate student-facing messages and internal remarks. Students only see non-null student-facing messages.
- Invitation and visa status and private file are stored independently per CollegeApplication. Flight details and ticket file belong to Student; Admission managers can access organization-wide, while employees need a current application assignment and college access.
- Exam, invitation, visa, and flight lookup values are inserted with skip-duplicate behavior for new organizations. Existing local organizations use `npm run seed:admission-lookups:test --workspace=apps/api`, which reads only `apps/api/.env.test` `LOCAL_DATABASE_URL` and requires loopback host plus database `crm_dev`.
- Each status transition writes an `AuditLog` entry; letter receipt and withdraw-and-replace also audit their status changes.
- Registration payment verification triggers an in-app eligibility notification to active Admission employees. Letter receipt and exam updates notify the student and counsellor.

## 6. Error cases
- `401` â†’ log in again.
- `403` â†’ the role or permission does not allow this action.
- `403 You do not have access to this college application.` â†’ college access is missing or changed since the page loaded; ask an Organization Admin to restore college access, then reload.
- `404` â†’ the application is outside the caller's tenant/assignment scope or no longer available.
- `409 LETTER_REQUIRED` â†’ attach the letter before choosing that status.
- `409 PREFERENCE_LOCKED` â†’ the student must contact Admission; Org Admin can withdraw and replace the application.
- `409 COLLEGE_ACCESS_REQUIRED` â†’ grant the employee access to that college first.

## 7. Files involved
- `apps/api/src/modules/admissions/routes.ts`, `service.ts`, `route-support.ts`, `application-mutation-routes.ts`
- `apps/api/src/middleware/admission-role-boundary.ts`, `with-tenant.ts`
- `apps/api/src/modules/colleges/service.ts`, `apps/api/src/modules/employees/routes.ts`
- `apps/api/src/modules/student/service.ts`
- `apps/web/src/app/admission-portal/*`, `apps/web/src/features/admissions/AdmissionApplicationsTable.tsx`, `apps/web/src/features/admissions/ApplicationDrawer.tsx`, `apps/web/src/features/admissions/ExamInterviewForm.tsx`, `apps/web/src/app/admissions/exam-interview/page.tsx`, `apps/web/src/components/layout/AppShell.tsx`
- `apps/web/src/lib/crm-workspace.ts`, `workspace-navigation.ts`

## 8. Data / DB tables
Uses existing `Organization`, `User`, `RoleGrant`, `Student`, `Payment`, `College`, `CollegeApplication`, `EmployeeCollegeAccess`, `LookupValue`, `Notification`, and `AuditLog`. Adds `EmployeeCollegeAccessHistory`, `CollegeApplicationHistory`, and `CollegeApplicationAssignmentHistory`, plus `CollegeApplication.withdrawnAt`.

## 9. Security notes
History foreign keys use `ON DELETE RESTRICT`, so deleting an application/employee/college cannot cascade-delete its history. History rows are append-only to the app role (SELECT and INSERT grants only); all three tables enable and force tenant RLS. File access is through authenticated API endpoints with existing private storage handling; no public file URLs are returned. Student serialization omits `internalRemarks` and private file keys.

## 10. How to test
1. Apply migrations `20261217190000_admission_portal_history` and `20261217200000_admission_withdrawn_preferences` before deploying.
2. For the new role boundary, use two Admission users with broad grants, an Admin, and another staff role. Confirm Admission receives 403 on non-admission APIs, each employee sees only their assigned colleges/applications/files, and Admin/other roles retain prior behavior.
3. With one student having two colleges assigned to one employee and another student split across employees, confirm grouped rows, unique-student counts, per-college status isolation, shared document/ticket scope, and search/status/college filtering.
4. Confirm Apply is offered only at `READY_FOR_SUBMISSION`, requires user confirmation, and a second request is rejected. `admission-portal.integration.test.ts` covers step order by role, letter isolation, combined filters, and view-only documents. Verify exam, invitation, visa, admission letter, and flight actions for assigned applications.
5. Verify registration payment as Accounts; active Admission employees should receive an eligibility notification.
6. Grant college access as Org Admin, assign an eligible application, and confirm the employee sees it; reassign and confirm the former employee receives 404 / no longer sees it.
7. Update status and exam; attach a PDF before setting letter-received. Confirm student portal Updates show the college/message/date and do not show internal remarks.
5. Run API tests (276 passed, 1 skipped on Windows due to symlink restrictions), web routing/grouping tests (5 passed), API typecheck/build, changed-file web lint, and the web production build.

## 11. Change history
- 2026-12-17: Added the Admission portal, assignment and access history, payment-gated eligibility, safe student updates, private letter workflow, approved role grants, and regression tests.
- 2026-12-18: Routed Admission employee logins to the portal, grouped assigned applications per student, added per-application status actions, and covered login, grouping, assignment isolation, payment eligibility, and status auditing.
- 2026-12-22: Added invitation, visa, and student flight-ticket workflows, tenant-scoped portal file access, idempotent lookup provisioning, and status/file notifications.
- 2026-12-31: Added the Exam / Interview page, radio buttons for exam type and mode, View Details on Applications, and exams at `APPLIED`. Migration `20261231220000_exam_interview_options` adds the options.
- 2026-12-31: Statuses, exam types and exam modes come from Settings > Dropdowns.
- 2026-12-31: The visa has an entry date instead of a typed validity, and shows the days left of its 90 days. `PATCH .../visa` takes `receivedOn` (not in the future; today when left out for a visa that was just received) and no longer `validityDays`. The date of the invitation is now labelled May Enter From. See [Batches](batches.md).
- 2026-12-28: Added the Batch heading for officers with batch permissions, an entry date on the invitation, and a validity in days on the visa.
- 2026-12-30: Added the Admission Cell pages to the portal for officers with `admission-cell:read`. See [Admission Cell](admission-cell.md).
- 2026-12-28: Shared unassigned applications between eligible officers, showed contact details and officer names, and moved to readable addresses. Tests: `shared-applications.integration.test.ts`.
- 2027-01-01: Added the tab Additional Details for custom fields, and its route for Admission staff.
- 2027-01-01: The form's own fields can be renamed, and three of them hidden. Migration `20270101140000_built_in_field_settings`.
- 2027-01-01: The columns of `/admissions/applications` and `/admissions/exam-interview` can be chosen on Settings > Layouts. `GET .../applications` takes `view` and `layout`, and the rows stay the same. The portal's own lists do not change. See [Layouts](layouts.md).
