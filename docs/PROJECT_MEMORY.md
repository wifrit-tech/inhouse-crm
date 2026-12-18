# Project Memory

**Updated:** 2026-12-18

## Stack and layout
- Multi-tenant CRM: Express API in `apps/api`, Next.js app in `apps/web`, shared Zod schemas in `packages/shared`, PostgreSQL with Prisma in `prisma/schema.prisma`.
- API routes and services live in `apps/api/src/modules`; API tests are colocated as `*.test.ts`.
- Workspace commands: `npm run build`, `npm run lint`, and `npm test --workspace=apps/api`.

## Admission portal
- Admission Agent master and Agent Student intake live under `/admission/associate-agent-students`; Agents are tenant-scoped, non-login reference data. Org Admin and Admission `agents:manage` holders can create/edit/deactivate Agent masters; master audit events record actor role. Agent Students are direct Student records using the shared registration/payment helper, with snapshots, pending registration payments and assignee-scoped backend visibility. `agents:manage` holders see all; other Admission employees see assigned rows; Org Admin is view-only for Agent Students and related actions. Status updates reuse `Student.statusId` plus `agentAdmissionRemarks`; reassignment uses AuditLog (no separate history model). CSV imports reuse Lead multipart parsing and normalizers; matches are manually reviewed, and import/review personal data is org-scoped. Migration `20261219140000_agent_student_csv_review` adds tenant-RLS batch, row, and review records. API build currently has the existing `@crm/shared` NodeNext export errors; Node 26 test startup reports `uv_os_get_passwd` ENOMEM.
- Separate Next.js portal routes live under `apps/web/src/app/admission`; portal API is mounted at `/api/organization/admissions` and uses existing organization, user, roles, permissions, student, college, payment, lookup, and notification models.
- `apps/web/src/components/portal-shell.tsx` provides the reusable sidebar/content frame for separate staff portals, including the planned Accounts portal.
- Login routes Admission employees (including MFA and existing sessions) to `/admission`; the home groups only backend-returned, assigned applications per student. Student status actions target an application ID. Web unit checks for auth routing/grouping live in `apps/web/src/lib`.
- Admission employees have `applications:read SELF`, `applications:manage SELF`, and `colleges:read SELF`; Org Admin retains organization-wide management; Accounts has the approved `payments:write ALL` verification permission. Admission queries require a verified registration payment, current assignment, and employee college access. Org Admin owns college access and application assignment/reassignment.
- Admission role grants for `applications:read` and `colleges:read` are repaired for existing Internal CRM organizations by migrations `20261218100000_admission_self_scope_grants` and `20261218110000_admission_self_scope_missing_grants`. Admission college assignment is capped at four per employee with serialized transactional count/write; the Admin assignee endpoint returns active Admission employees and access counts only.
- Application preference reconciliation preserves matching records, blocks student edits after processing begins, and Org Admin withdraws then replaces without deleting the old application. History relations use `ON DELETE RESTRICT`; app role history grants are SELECT/INSERT only. Migration-created history tables force tenant RLS.
- Student Updates are selected from student-facing history messages only; serializers omit internal remarks. Letters and documents use authenticated private previews. Student eligibility, exam changes, and received letters create in-app notifications for the specified recipients.
- Migrations: `20261217190000_admission_portal_history` (additive history/backfill/RLS) and `20261217200000_admission_withdrawn_preferences` (withdrawal marker and active-preference unique indexes). Apply migrations before deploying API code.

## API security and tenant data
- `apps/api/src/index.ts` applies security headers, CORS/origin validation, JSON parsing, cookies, then CSRF validation before mounting routes.
- Lead and integration data access uses `tenantTransaction(organizationId, ...)` from `apps/api/src/lib/prisma.ts`; organization scope is applied through PostgreSQL RLS.
- CRM lead routes are registered in the leads routers and guarded by route-registry tests; update the expected registry list when adding an explicitly requested route.
- Webhooks mount under `/api/webhooks`; CSRF exemptions are exact method/path checks and retain origin validation.
- MFA status and changes require `security:mfa`; session listing and revocation require `security:sessions`. Login verification remains available independently of those settings permissions.
- Tenant pages and navigation use the effective grant map returned by `/api/auth/me`; APIs authorize against current tenant grants on each request. Missing custom-role grants do not inherit built-in-role grants.
- Custom roles remain separate from the built-in user role. Login, `/api/auth/me`, and employee directory responses include custom role identity for display; `/api/auth/me` and API permission middleware use active custom-role grants.
- Built-in role grants seed with a tenant-scoped bulk insert and skip existing `(organizationId, role, permission)` rows, preserving customized scopes. Seeding runs during platform organization creation and the explicitly invoked Prisma seed command.
- Platform organization administration supports provisioning and `ACTIVE`/`SUSPENDED` status changes only; organization delete and restore endpoints are not exposed.
- CSV imports are PostgreSQL-backed background jobs processed by the API process (`startLeadImportWorker`); no Redis queue is configured. Job details expose counters and row errors.
- Internal CRM built-in COUNSELLOR lead queries are restricted to `assignedToId = session user` across list/search, detail, stats, follow-ups, export, and student registration. SaaS scopes and other Internal CRM roles retain existing visibility behavior.
- Manual assignment validates active COUNSELLOR targets and retains transactional `LeadAssignment` history. `/api/crm/leads/assignable-counsellors` returns targets within the caller's `leads:assign` scope.
- Lead detail uses `GET /api/crm/leads/:id`; Internal CRM student registration derives email/name from the lead and requires only the active COUNSELLOR role plus assignment to the caller. Admins and other roles are denied. Lead detail includes the safe registration ID for existing students.
- Lead detail result-bearing CALL submissions reuse `POST /api/crm/leads/:id/follow-ups`: the API completes one pending CALL or records a completed CALL entry, cancels extra pending CALLs, then creates one next CALL transactionally. All call outcomes can schedule the next date; LEAD_DECLINE still requires `leads:mark-lost`. Calls without results and non-call follow-ups keep their existing schedule path; the Follow-ups page is unchanged.
- `/api/auth/set-password` requires a valid authenticated session. In INTERNAL workspaces only the assigned COUNSELLOR may set/deliver the student password; email delivery can be requested in that same call and is successful only when SMTP accepts the student email. First login forces a new password, and temporary passwords expire after 72 hours. `POST /api/auth/change-password` uses the authenticated student's own account; portal APIs remain blocked until the change succeeds. Staff login behavior is unchanged. New student `registrationId` values are short unique `REG-XXXXXXXX` values; existing values remain untouched.
- Internal counsellor lead creation and import auto-assign to the creator with assignment history; INTERNAL round-robin targets counsellors only. SaaS assignment behavior is unchanged.

## Lead CSV import
- `apps/api/src/modules/leads/import-csv.ts` parses UTF-8 CSV with BOM, enforces 5 MB / 5000 rows, normalizes headers and aliases, warns on unknown columns, and formula-sanitizes exports.
- `import-service.ts` loads source/state/branch references once per import job, resolves tenant IDs as opaque strings or normalized names without per-row master queries, enforces active/unique/consistent references and branch access, clears invalid optional values with row warnings, and processes invalid required rows independently. CSV headers must match the web template. Import jobs keep dry-run, duplicate modes, row limits, partial-success behavior, and row-level errors.
- Added optional student/contact columns to Lead; apply migration `20261211100000_lead_csv_fields` before deploying the API.
- Legacy and dynamic imports share authenticated-organization Lead Source resolution by active record ID, code, then name (case-insensitive); errors include the received value and a bounded allowed source list. Duplicate UPDATE fills empty fields only and does not change source, campaign/referral details, assignee, or status. New lead creation keeps the resolved source and campaign. No schema change.

## Integrations
- `ingestExternalLead` in `apps/api/src/modules/integrations/ingestion.ts` validates, tenant-scopes, deduplicates and creates/matches leads. It derives `ExternalLeadReference.externalLeadId` using `buildExternalLeadKey` (`v1:` account-scoped SHA-256 key).
- `IntegrationConnection` stores platform, provider account ID, active state, encrypted secret/access token, and owner/assignment defaults. Credentials are encrypted with helpers in `credentials.ts` and decrypted through `lib/mfa.ts`.
- Platforms `META`, `GOOGLE`, `WHATSAPP`, and `WEBSITE` are supported; WEBSITE and GOOGLE map to `ADS` leads.
- Meta webhook and worker are in `meta-webhook.ts`, `meta-webhook-worker.ts`, and `routes.ts`. The Google Lead Form webhook lives in `google-leads.ts`, resolves forms under tenant context, validates keys using SHA-256 digests and timing-safe comparison, then calls the shared ingestion function.
- The integration seed CLI accepts `GOOGLE`, uses `--externalAccountId` for the form ID and `--secret` for the key, and persists only encrypted credentials.
- YouTube lead form ads use the existing Google Lead Form webhook and `GOOGLE` connection; configure the YouTube form ID as `--externalAccountId`. The current payload does not distinguish YouTube from other Google lead forms, so existing campaign mapping remains unchanged.

## Runtime configuration and verification
- Database selection uses `LOCAL_DATABASE_URL` when `NODE_ENV` is not `production`, and `NEON_DATABASE_URL` when it is `production`; API runtime and Prisma CLI apply the same selection. Keep production credentials in the deployment environment and use local PostgreSQL credentials in `.env`.
- Database, auth, email, MFA, API port, and Meta worker settings are parsed by `apps/api/src/lib/tokens.ts`.
- Google course question mapping uses `GOOGLE_COURSE_FIELD_KEYS`; local simulator configuration uses `GOOGLE_LEADS_FORM_ID` and `GOOGLE_LEADS_KEY`.
- Google webhook body size is capped at 32 KB and rate limited. Test events are tagged with `GOOGLE_TEST` in campaign data.
- The generic WEBSITE webhook is `POST /api/webhooks/website-leads`, authenticates `X-Webhook-Key` against the active site connection, and uses shared tenant-scoped ingestion with 32 KB/300-per-minute limits.

## College management
- `College` and `EmployeeCollegeAccess` are tenant-scoped Foundation models. College endpoints live under `/api/organization/colleges`, are INTERNAL-only, require organization-wide `colleges:read` or `colleges:manage`, and derive organizationId from the authenticated session.
- The Internal CRM college management screen is served at `/dashboard/colleges`; `/dashboard/internal-colleges` remains an alias to the same screen.
- College create/update/deactivate and employee assignment/removal write AuditLog in the same tenant transaction. Colleges can be deactivated but not hard deleted; composite foreign keys prevent cross-organization employee/college links.
- Country creation maps duplicate ISO-code constraints to HTTP 409. College dashboard list refreshes are independent from employee-directory loading; employee permission failures display in the assignment panel, and that panel supports Escape and close buttons.
- Built-in organization admins receive ALL college permissions when INTERNAL role grants are seeded; other built-in roles default to NONE and custom roles can be granted organization-wide access.

## Lookup values
- `LookupValue` CRUD is mounted at `/api/organization/lookups`; list requires `lookups:read`, mutations require `lookups:manage`, and category/code uniqueness, filters, tenant transaction audit logs, and organization scope use the existing schema.
- Lookup permissions are available in SAAS and INTERNAL workspaces. Built-in organization admins receive ALL; other built-in roles default to NONE when role seeding runs. Existing organizations require grant backfill if their role grants predate these permission codes.
- Field bindings map the fixed lookup-backed student, document, application, movement, and batch columns in `LOOKUP_FIELD_BINDINGS` to a free-text lookup category slug per organization. `FieldBinding` uses the existing tenant-scoped table/migration; no seeded categories or label/code comparisons are involved.
- `GET/PUT/DELETE /api/organization/lookups/field-bindings[/:fieldKey]` uses `lookups:read`/`lookups:manage`, derives organization scope from the session, and writes AuditLog in the same transaction. Changing a category reports `mismatchedCount` (rows in that field's existing table whose lookup ID belongs to another category) but never blocks the save.
- `assertLookupFieldValue` only validates a submitted lookup ID when the field is present and changed; it requires an active value with matching ID, organization, and bound category. Omitted or unchanged stored values, including inactive ones, are left untouched.

## Student documents
- New student-uploaded academic documents use private Cloudinary `authenticated` assets in development and production; the prior local-storage decision is superseded. Configure separate Cloudinary credentials per environment and distinct `CLOUDINARY_FOLDER` prefixes (for example `crm/dev` and `crm/prod`). No silent local fallback is allowed. Payment proofs and staff admission letters remain local and unchanged.
- `POST /api/student/me/documents` uses a student-only Multer `memoryStorage()` parser and streams its validated buffer to Cloudinary. API startup validates Cloudinary configuration before listening. The existing Busboy/disk-backed helpers remain for payment proofs, staff admission letters, and legacy local-file support.
- Student-uploaded documents have a 200 KiB maximum and the exact allowlist PDF, JPG, PNG, DOC, DOCX, validated server-side by signature and matching extension. Cloudinary metadata is stored on `StudentDocument`; legacy LOCAL rows continue to use `fileKey`. Migration `20261217120000_student_document_cloudinary` changes schema only; it does not move or delete existing files.
- Student and staff preview routes authorize same-tenant ownership or staff access (admin or assigned counsellor) before serving either local or Cloudinary data. PDF/JPG/PNG are signature-verified and sent inline with nosniff and private no-store headers; signed Cloudinary URLs are short-lived, API-fetched with a timeout, and never returned to clients. DOC/DOCX are not previewed. Existing larger local files remain available without rewriting.
- The legacy `POST /api/crm/leads/students/document` still takes a `fileKey`, but only accepts a source under `student/{organizationId}/{studentId}/documents/`, safely resolved beneath the configured upload root and validated for signature and size before uploading to Cloudinary. It rejects traversal, symlink escapes, and cross-organization paths.
- Legacy local student files remain on disk and continue to work. Production persistent-storage status is unverified; legacy local files require persistent storage and backups. The repository ignores `**/uploads/` and `.env`/`.env.*` (except `.env.example`).

## Student registration cancellation
- Staff Students access is INTERNAL-only: organization admins view the full tenant; counsellors are scoped to students whose lead is assigned to them. Cancellation uses the same scope; restoration is admin-only.
- Staff Students list supports backend name/phone/registration ID search and pagination, returns registration `Student.createdAt`, linked Lead course, and status; the UI formats registration date/time in IST. Detail and document preview recheck the current assignment, so reassignment transfers access. Student portal routing remains separate.
- `Student.cancelledAt`, `cancelledById`, and `cancelReason` use a composite same-organization User FK and all-or-none database check. Migration `20261217180000_student_registration_cancellation` was applied to local `crm_dev` on 2026-12-17; no database reset was used.
- A verified REGISTRATION payment blocks cancellation. Cancellation does not delete student, document, payment, or membership rows. Only an ACTIVE same-organization STUDENT account is disabled; restore consults the cancellation audit metadata before re-enabling it. Auth/session blocking and UI/re-registration guards remain staged for later approved steps.
- Do not log provider keys, tokens, lead contact data, or request bodies. Prefer status codes and hashed IDs.

