# Admission Agents and Agent Students

**Status:** 🚧 In progress | **Last updated:** 2026-12-26 | **Owner area:** Admission

## 1. What it does

Stores organization-scoped, non-login Agent reference records and supports direct Student intake for Agent Students. Agent Student creation adds no payment; it starts when the student submits proof. College Applications remain payment-verified gated.

## 2. Who can use it

- Active `ADMISSION` users and the Organization Admin can list Agents.
- `CRM_ORGANIZATION_ADMIN` and `ADMISSION` users granted `agents:manage` can create, edit, activate, or deactivate Agent master records.
- The Organization Admin (by role) and `ADMISSION` users granted `agents:manage` manage all Agent Students: add, CSV import, reassign, update status, and resolve duplicates. An admin must choose an active Admission employee as assignee when adding or importing.
- `ADMISSION` users without `agents:manage` see only students assigned to them and their own import batches and duplicate reviews. They can import to themselves, update status for their own students, and resolve a review only when every pending match on that row is a student already assigned to them. Other reviews stay pending for an admin or manager. They cannot add or reassign. An admin grants `agents:manage` in Organization Hub → Employees → Permissions.
- Staff open `/agents/students`; Admission accounts open the same screen at `/admission-portal/agent-students`.
- Agents have no CRM User account, role, password, or portal.
- All Admission users and Organization Admin can list Agent Students. `agents:manage` holders and Org Admin see the organization list; other Admission employees see only their assigned rows.

## 3. Endpoints

| Method | Path | Auth | Permission / scope | Purpose |
|---|---|---|---|---|
| GET | `/api/organization/admissions/agents` | Tenant session | Admission or Organization Admin role | Search/filter/paginate; includes linked student counts |
| GET | `/api/organization/admissions/agents/reference-data` | Tenant session | Admission or Organization Admin role | Form options, Admission assignees (only yourself without `agents:manage`), and `studentStatuses`: active values of the category bound to `student.status`, empty until bound |
| POST | `/api/organization/admissions/agents` | Tenant session + CSRF | Organization Admin or Admission with `agents:manage` | Create Agent master record |
| PATCH | `/api/organization/admissions/agents/:agentId` | Tenant session + CSRF | Organization Admin or Admission with `agents:manage` | Edit Agent master record |
| PATCH | `/api/organization/admissions/agents/:agentId/status` | Tenant session + CSRF | Organization Admin or Admission with `agents:manage` | Soft activate/deactivate |
| POST | `/api/organization/admissions/agent-students` | Tenant session + CSRF | Organization Admin or Admission with `agents:manage` | Create Student; no payment is created |
| GET | `/api/organization/admissions/agent-students` | Tenant session | Admission or Organization Admin; assignee-scoped | Paginated Agent Student list, optionally filtered by Agent |
| GET | `/api/organization/admissions/agent-students/:studentId` | Tenant session | Admission or Organization Admin; assignee-scoped | Agent Student detail |
| GET | `/api/organization/admissions/agents/:agentId/students` | Tenant session | Admission or Organization Admin; assignee-scoped | Agent-specific paginated student list |
| GET | `/api/organization/admissions/agent-students/assignees` | Tenant session | Organization Admin; blocked for Admission accounts, which use `reference-data` | Active Admission assignees |
| PATCH | `/api/organization/admissions/agent-students/:studentId` | Tenant session + CSRF | Organization Admin, assigned Admission employee, or `agents:manage` | Update `Student.statusId` through the existing `student.status` lookup binding and separate Agent admission remarks; verified registration payment required |
| POST | `/api/organization/admissions/agent-students/:studentId/reassign` | Tenant session + CSRF | Organization Admin or Admission with `agents:manage` | Reassign to active same-organization Admission employee |
| POST | `/api/organization/admissions/agent-students/import` | Tenant session + CSRF | Organization Admin (assignee required) or Admission employee; only `agents:manage` holders may choose someone else | Import CSV; unmatched rows use transactional Agent Student creation, matched rows enter manual review |
| GET | `/api/organization/admissions/agent-students/import/batches` | Tenant session | Admission or Organization Admin | Paginated import history; non-managers see their uploads |
| GET | `/api/organization/admissions/agent-students/import/batches/:batchId` | Tenant session | Admission or Organization Admin | Batch summary and row outcomes, scoped to uploader for non-managers |
| GET | `/api/organization/admissions/agent-students/duplicate-review` | Tenant session | Admission or Organization Admin | Pending match list; non-managers see their uploads |
| POST | `/api/organization/admissions/agent-students/duplicate-review/:reviewId/attach` | Tenant session + CSRF | Organization Admin, Admission uploader, or `agents:manage` | Recheck and attach an existing Student without overwriting identity fields; an uploader without `agents:manage` gets 403 unless the matched Student is already assigned to them |
| POST | `/api/organization/admissions/agent-students/duplicate-review/:reviewId/reject` | Tenant session + CSRF | Same as attach | Reject the matched CSV row without creating a Student |

## 4. Request / Response examples

Agent create accepts `name`, `company`, `handledBy`, and optional `countryId` / `collegeId`. Agent Student intake requires first name, phone, date of birth, Branch, State, Agent, and an active Admission assignee. It stores source/country/College snapshots and rejects normalized phone/email matches against Students or Leads with a manual review response. The registration Payment is created when the student submits proof; application queries continue to require a `VERIFIED` registration payment. Agent list `studentCount` counts linked Students; `cancelledCount` remains zero pending Phase (f).

## 5. Business rules & edge cases

- College references must belong to the authenticated organization; Country must exist.
- Agents are deactivated, never hard-deleted. Deactivation does not affect existing Agent relationships.
- Create, edit, and actual status changes write AuditLog entries in the same transaction.
- Agent master AuditLog metadata includes the actor's role.
- Agent Student intake creates a direct Student with no Lead requirement and reuses the shared Student registration helper, which creates no payment. The response returns `studentId` and `registrationId`. Optional `Student.leadId` and the existing Lead registration path remain unchanged.
- Agent Student identity matches never link or overwrite existing rows. Branch must belong to the selected State and organization; Agent, College, and assignee references are organization-scoped.
- Agent assignment cancellation fields are nullable and unused in this phase. Existing Student registration cancellation fields, accounts, and payments are not changed.
- Admission employees without `agents:manage` receive only their assigned students; inaccessible student details return 404. Deactivated or role-changed assignees are flagged for managers and are never automatically replaced.
- Assignment and reassignment are written to AuditLog with old/new assignee IDs, actor and optional reason. A separate history table is not currently needed; add one if operational history needs dedicated query/report retention guarantees.
- Agent Student status updates reuse `Student.statusId` and its configured `student.status` lookup category. Agent remarks use the separate nullable `agentAdmissionRemarks` field. The status endpoint requires a verified registration payment and an uncancelled Student; it cannot modify payment or registration-cancellation data.
- `student.status` is a field key, not a lookup category; category names cannot contain a dot. To fill the status list, an admin adds values under a category such as `student_status` in Organization Hub → Lookups, then binds `student.status` to it. Until then no status can be chosen and the form says so.
- Duplicate reviews shown to Admission staff without `agents:manage` contain only the matched record's ID, name, and registration ID, never its phone or email. Each review carries `canResolve`; when false the screen shows it as view-only.
- CSV import reuses Lead CSV multipart parsing and shared phone/email normalizers. Identity matching is tenant-scoped and serialized with transaction advisory locks; every match is held for review. Attach rechecks references and identity, updates Agent assignment/snapshots only, and refuses a Student with a different active Agent. Lead-only matches remain pending for an explicit policy decision and cannot create Students.
- Import batch/row/review records retain raw CSV personal data under tenant RLS. The API limits raw values to same-organization Admission/Org Admin access, and non-manager Admission access is further limited to the user's own uploads.

## 6. Error cases

Invalid fields or references return validation errors. Missing or cross-organization Agents are returned as not found. Users without mutation permission receive 403.

## 7. Files involved

`prisma/schema.prisma`, migrations `20261219110000_admission_agents`, `20261219120000_admission_agent_students`, `20261219130000_agent_student_assignment_permissions`, and `20261219140000_agent_student_csv_review`, `apps/api/src/modules/agents/`, `apps/api/src/modules/leads/import-service.ts`, `apps/api/src/modules/leads/import-csv.ts`, `apps/api/src/modules/leads/import-routes.ts`, and `apps/api/src/middleware/admission-role-boundary.ts`, and `apps/web/src/features/agents/AgentStudents.tsx`, used by `/agents/students` and `/admission-portal/agent-students`.

## 8. Data / DB tables

The `Agent` model references Organization, Country, and optionally a same-organization College. Student has nullable organization-aware Agent and Admission assignee links, source/country/College snapshots, assignment-cancellation metadata, and nullable `agentAdmissionRemarks`. `AgentStudentImportBatch`, `AgentStudentImportRow`, and `AgentStudentDuplicateReview` store import history, limited row outcomes, and manual identity decisions. Existing Student RLS is unchanged. Apply the additive migrations in order before deploying this API; migration `20261219140000_agent_student_csv_review` has not been applied here.

## 9. Security notes

All Agent and Agent Student reads/writes are tenant-scoped in Prisma and PostgreSQL RLS. `organizationId` comes only from authenticated tenant context. Org Admin and Admission `agents:manage` holders can mutate Agent master records; Admission employees without that permission cannot. Agent Student creation and reassignment require the Org Admin role or Admission with `agents:manage`; list/detail filters enforce assignee visibility in the backend. The Admission role API boundary opens only the endpoints the Agent Students page uses; the Agent list and changes, Agent Student detail, batch detail, and lookups stay blocked. Status update requires the Org Admin, assignee or manager, an active registration and verified registration payment. Duplicate checks return basic matching record details to authorized creators. Assignment, reassignment, status changes and Student creation are audit-logged transactionally.

## 10. How to test

`student-access.integration.test.ts` covers Admin, Admission with and without `agents:manage`, other roles, and another organization, through the Admission boundary. Older notes from 2026-12-18 follow.

`npx prisma validate` and `npm run build --workspace=apps/web` pass. API build remains blocked by the existing `@crm/shared` NodeNext export issue. The API/web test commands could not start because Node 26 failed in tsx with `uv_os_get_passwd returned ENOMEM`. Run Agent import tests, route registry, and API suite in a working Node environment. Live database RLS/migration application, PostgreSQL concurrency, and browser flow were not verified.

## 11. Change history

- 2026-12-18: Added Agent master, tenant RLS migration, permission, endpoints, and Admission Agent List UI.
- 2026-12-18: Added direct Agent Student intake/list, tenant-aware nullable Student links and snapshots, duplicate rejection, and pending registration payment reuse.
- 2026-12-18: Added assignee-scoped visibility, status updates, manager-only reassignment, inactive-assignee flags, and assignment AuditLog events.
- 2026-12-18: Added tenant-scoped Agent Student CSV batches, rows, duplicate review, import/history APIs, and Admission import/review pages. Every identity match remains manual; Lead-only matches are not attached or converted. Verification is pending because of existing API/shared build and Node test-runner environment errors.
- 2026-12-18: Allowed Org Admin to create, edit, and change status for Agent master records; kept Agent Student and related mutations restricted. Agent master audits now record the actor role.
- 2026-12-26: Agent Student intake (form and CSV) no longer creates an empty registration payment; removed `paymentId` and `paymentStatus` from the create response.
- 2026-12-26: Org Admin can add, import, reassign, update status, and resolve duplicates. Opened the needed endpoints to Admission accounts, added the Admission portal page, fixed the empty status list, and limited duplicate reviews for staff without `agents:manage`. No migration or role grant change.
