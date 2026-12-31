# Lead Management
**Status:** In progress | **Last updated:** 2026-12-30 | **Owner area:** leads

### Lead Dashboard and call responses (2026-12-28)
- The Lead Manager's home page (`/`) reads `GET /api/crm/leads/dashboard` (`reports:read`, record scope applied; filters: dates up to 366 days, branch, source, campaign). It is separate from `/stats`, which is unchanged and still counts days in UTC.
- The dashboard screen has no filters (removed 2026-12-29) and calls the API without any; the API still accepts them, and the Leads page keeps its own.
- The dashboard has no Overdue, Registration Done or Registration Cancelled cards (removed 2026-12-30); the API still returns those counts and the Leads page still filters by them. The Follow Ups card shows the total of `GET /api/crm/follow-ups` and opens `/follow-ups` on its All tab.
- Leads by Status is a column chart (`StatusChart`) with one fixed colour per status; a new status needs a colour in `STATUS_COLORS`.
- Leads by Source is a ring chart (`SourceChart`) with fixed colours in `SOURCE_COLORS`; leads without a source are grey and have no link.
- `leadViewWhere` in `service.ts` defines every list. The dashboard counts and `GET /api/crm/leads?view=` both use it, so numbers and lists match. All counts are leads, not follow-ups, except the Follow Ups card.

| View | Rule |
|---|---|
| `UNTOUCHED` | Status NEW, no call result, no note |
| `NOT_PICKED` | Open lead whose latest call result is Switch Off, Not Reachable, Not Answering or Incoming Not Available |
| `INTERESTED` / `NOT_SURE` | Status QUALIFIED / NOT_SURE |
| `NOT_INTERESTED` | Status LOST or INVALID |
| `REMINDER_TODAY` | Pending follow-up later today, India time |
| `OVERDUE` | Open lead with a past PENDING or MISSED follow-up and no later pending one |
| `REGISTERED` / `CANCELLED` | Active student registration / only cancelled registrations |
| `REFERRAL` | Source REFERRAL. Who referred the lead is not stored |

- Registering a student does not change the lead's status, so use `REGISTERED`, not CONVERTED, for registrations.
- Completing a follow-up with `CALL_PICKUP` accepts `leadResponse`: `INTERESTED` sets QUALIFIED, `NOT_SURE` sets NOT_SURE, `NOT_INTERESTED` sets LOST (needs `lostReason` and `leads:mark-lost`), `CALL_LATER` sets FOLLOW_UP (needs `nextScheduledAt`). The web forms require a response; the API leaves it optional for older clients. An unanswered call keeps QUALIFIED and NOT_SURE.
- Only PENDING follow-ups can be completed. A MISSED one must be rescheduled first.

### Flexible CSV import (2026-12-28)
This applies to the import page (`/import/analyze` and `/import/drafts/*`) and replaces the older required-column rules below for it. The single-step `POST /api/crm/leads/import` still requires Phone, Lead Source and Branch.
- Name, Phone and Source (`LEAD_IMPORT_MANDATORY_FIELDS`) are required in every row and cannot be turned off. An Internal user with `lookups:manage` may add more `requiredFields` through the API.
- Phone must be a ten-digit Indian mobile number starting with 6 to 9, optionally prefixed by 0 or +91. Email may be blank, but an invalid one fails its row. One message lists every missing, phone and email problem in the row.
- The page checks all rows right after the upload when the three columns are matched by name. Preview returns the first 50 failed rows as `errorRows`.
- Preview and confirm return 400 `MAPPING_REQUIRED` when a required field is not mapped.
- A value that matches nothing, such as an unknown source, state or branch, still fails its row.
- The lead's source category is taken from the source code when it is one of `LEAD_SOURCE_VALUES`, otherwise `OTHER`.
- Rows that end early are filled with blanks, and fully blank rows are dropped. Rows with extra cells are still refused.
- Default lead sources come from `apps/api/src/modules/leads/source-seed.ts`, run when an organization is created. There is no screen to manage them.

### CSV import format (2026-12-12)
CSV accepts current template and legacy field headers in any order, normalizes names case-insensitively, and rejects unknown or duplicate field mappings. Phone, Lead Source, and Branch headers and values are required; State is optional and resolves through the existing State relation when supplied, or from an unambiguous Branch. Source, state, and branch cells accept current tenant IDs or names. Active reference rules, branch/state consistency, tenant scoping, and caller branch access continue to apply. Invalid supplied values fail only their row with a field-level error. Error CSV preserves row values and neutralizes formula cells. The 5 MB / 5000-row limits, duplicate modes, and partial success remain unchanged. The lead's separate category field remains the existing `LeadSourceKind` enum and is set to `OTHER` when importing a dynamic source record.

### CSV typed fields (2026-12-14)
CSV headers are matched case-insensitively after stripping spaces, dots, and slashes; aliases map Phone Number, Lead Source, Full Name, and Alternative No. to their existing lead fields. `status` is optional and defaults to `NEW` for new leads. State continues to resolve against the existing State table and is optional when the selected Branch identifies one active State. Invalid supplied typed values fail only their row. DOB is stored as a database date; NEET score is an integer from 0 to 720; H.S. score is a decimal from 0 to 100 with two decimal places; pass year is 1900 through the current year. In duplicate UPDATE mode, only empty non-attribution fields are filled; populated fields remain unchanged. Existing Lead Source category values remain unchanged.

### CSV source attribution (2026-12-17)
Both legacy and dynamic imports resolve active Lead Source records only within the authenticated organization, matching case-insensitively in ID, code, then name order. Missing or ambiguous sources produce row-specific errors with the received value and a bounded allowed-values list. Duplicate UPDATE may fill empty non-attribution fields only; it never changes source, campaign/referral details (including YouTuber), assigned counsellor, or status. New leads still store the resolved LeadSource record and submitted campaign. No schema or migration change.

## 1. What it does
Provides tenant-scoped lead creation, filtering and reporting, assignment, status changes, a timeline, scheduled follow-ups, and asynchronous CSV imports. Internal CRM counsellors only see leads assigned to their user ID across list, detail, search, statistics, follow-ups, and CSV export; SaaS and other roles keep their existing record-scope behavior. Only the assigned counsellor in an Internal CRM workspace can register a lead (no separate `students:write` grant is needed), and already registered leads cannot be registered again. The detail screen loads by lead ID and shows a retryable error state, assignment history, calls/follow-ups, and eligible student registration. Passwords are entered or generated in the browser and are never returned by the API. CSV uploads run as background jobs; the dashboard polls job status, shows created/updated/skipped/failed counts and row reasons, and displays a zero-created job with row failures as an error. Real import is the default; dry run is an explicit option.

### Call result rescheduling (2026-12-17)
The lead detail Call form can record one of the existing call outcomes and requires a future next-call time. In the existing `POST /api/crm/leads/:id/follow-ups` endpoint, result-bearing calls complete the earliest pending CALL and cancel any extra pending CALL entries for that lead; when none is pending, the request records a completed CALL entry. Both paths create exactly one pending CALL at the submitted time in the same tenant transaction. `LEAD_DECLINE` retains its `leads:mark-lost` permission requirement. Calls without a result and Email, WhatsApp, Meeting, and Second Call scheduling retain the existing scheduling behavior. The Follow-ups page is unchanged.

### Clash Leads (2026-12-28, INTERNAL workspaces only)
When someone tries to add a lead whose phone or email already exists, no second lead is created and the existing one keeps its details. In an INTERNAL workspace the attempt is also recorded:
- The lead's `clashCount` goes up by one, `lastClashAt` is set, and the first attempt sets `priority` to `HIGH` (shown as "Hot"; `URGENT` stays). If the phone matches one lead and the email another, both get the attempt.
- `LeadClashAttempt` keeps who, when, the channel (`MANUAL`, `CSV_IMPORT`, `META`, `GOOGLE`, `WHATSAPP`, `WEBSITE`), the matched field and the details entered. Integrations have no user, so the screen shows the channel name. Rows cannot be changed or removed by the API.
- Not counted: rows repeated inside one CSV, the same file uploaded again (compared by SHA-256), trial runs, webhooks sent twice, and editing a lead's phone or email into one already in use.
- The message is "This lead already exists". `existingLeadId` is sent only to users with `leads:clash-view` who can already open that lead.
- The CSV result adds `clashed`, which is part of `skipped`. The rest of `skipped` is repeats inside the file. A row with an invalid reference counts as failed.
- If recording fails, the duplicate is still blocked and only an error code is logged.
- The page and the Clash History tab show the lead ID, who created the lead, the assigned counsellor, who tried to add it, matched field, source, date and time, and total attempts. The page shows the latest attempt, or the latest one matching the filters. A lead created by an integration shows the integration, because `createdById` then holds only the connection's default owner. Old leads without a stored creator show "Not recorded".

SAAS workspaces keep the plain duplicate check: nothing is recorded, responses have no clash fields, the permission is not offered, and the clash routes return 403.

## 2. Who can use it
Authenticated tenant users need the endpoint permission below. SELF, TEAM, ALL, and NONE record scope applies. Internal CRM COUNSELLOR users are additionally restricted to their assigned leads, even when their permission scope includes ownership or team records. LOST updates also require `leads:mark-lost`; reopening a LOST lead requires ALL scope.

## 3. Endpoints
All state-changing routes require CSRF. Organization and actor identity come from the authenticated cookie session.

| Method | Path | Auth | CSRF | Purpose |
|---|---|---|---|---|
| POST | `/api/crm/leads` | Cookie + `leads:create` | Yes | Create a NEW lead with purpose. |
| GET | `/api/crm/leads` | Cookie + `leads:read` | No | List/filter leads; `?id=` returns zero or one item in the list envelope. |
| GET | `/api/crm/leads/:id` | Cookie + `leads:read` | No | Read one visible lead with counsellor, assignment history, and follow-ups. |
| GET | `/api/crm/leads/assignable-counsellors` | Cookie + `leads:assign` | No | List active counsellors within assignment scope. |
| GET | `/api/crm/leads/export` | Cookie + `leads:export` | No | Download scoped, formula-sanitized CSV; accepts list filters. |
| GET | `/api/crm/leads/dashboard` | Cookie + `reports:read` | No | Lead Dashboard counts. |
| GET | `/api/crm/leads/stats` | Cookie + `leads:read` | No | Summary, status, source, and counsellor statistics. |
| PATCH | `/api/crm/leads/:id` | Cookie + `leads:update`; LOST also `leads:mark-lost` | Yes | Update fields/status, including LOST with `lostReason`. |
| PATCH | `/api/crm/leads/bulk/assign` | Cookie + `leads:assign` | Yes | Assign or reassign up to 100 leads. |
| PATCH | `/api/crm/leads/bulk/status` | Cookie + `leads:update` | Yes | Update up to 100 leads; LOST is rejected. |
| POST | `/api/crm/leads/:id/follow-ups` | Cookie + `leads:update` | Yes | Schedule a typed follow-up. |
| PATCH | `/api/crm/leads/:id/follow-ups/:followUpId/complete` | Cookie + `leads:update` | Yes | Complete a follow-up and record its outcome. |
| PATCH | `/api/crm/leads/:id/follow-ups/:followUpId/cancel` | Cookie + `leads:update` | Yes | Cancel a pending or missed follow-up. |
| PATCH | `/api/crm/leads/:id/follow-ups/:followUpId/reschedule` | Cookie + `leads:update` | Yes | Move a pending or missed follow-up to a future time. |
| GET | `/api/crm/follow-ups` | Cookie + `leads:read` | No | List today, overdue, or upcoming follow-ups. |
| GET | `/api/crm/leads/:id/activities` | Cookie + `leads:read` | No | Read notes, calls, assignment, status, and lost timeline. |
| POST | `/api/crm/leads/import` | Cookie + `leads:import` and create grant | Yes | Queue CSV import. |
| POST | `/api/crm/leads/register-student` | Cookie + built-in COUNSELLOR role, lead assigned to the caller, INTERNAL workspace only | Yes | Register the lead using its stored name/email; returns student IDs, never a password. |
| GET | `/api/crm/leads/import/jobs` | Cookie + `leads:import` | No | List visible import jobs. |
| GET | `/api/crm/leads/clashes` | Cookie + `leads:clash-view` and `leads:read`, INTERNAL only | No | List leads with blocked attempts; filters: search, channel, matched field, dates. |
| GET | `/api/crm/leads/:id/clashes` | Cookie + `leads:clash-view` and `leads:read`, INTERNAL only | No | Blocked attempts for one visible lead, newest first. |
| GET | `/api/crm/leads/import/reference-data` | Cookie + `leads:import` | No | Download active tenant lead sources, states, and permitted branches. |
| GET | `/api/crm/leads/import/jobs/:jobId` | Cookie + `leads:import` | No | Read status and first 50 errors; `?format=csv` downloads all sanitized errors. |

## 4. Request / Response examples
Create: `{ "name": "Aarav Sharma", "phone": "+919876543210", "source": "WEBSITE", "purpose": "COURSE_ENQUIRY" }`. Purpose is required; `OTHER` requires `purposeNote` (maximum 500 characters). Phone is ten Indian digits with an optional `+91` prefix and is stored normalized without the prefix.

List: `GET /api/crm/leads?id=clx9m2p8f0001abc123xyz456` returns `{ success, message, data: [lead], meta: { page, limit, total, totalPages } }`.

Schedule: `{ "type": "CALL", "scheduledAt": "2026-12-18T10:00:00.000Z" }`. To record a result and reschedule: `{ "type": "CALL", "callOutcome": "CALL_PICKUP", "scheduledAt": "2026-12-18T10:00:00.000Z", "notes": "Confirmed interest" }`. A result-bearing request requires a future `scheduledAt`; notes are accepted only for CALL_PICKUP. OTHER requires `outcomeReason`. EMAIL, WHATSAPP, and MEETING reject call outcomes.

Follow-up responses include `id`, `leadId`, `type`, `callOutcome`, `outcomeReason`, `notes`, `scheduledAt`, `status`, `isOverdue`, `employee`, `createdBy`, and `suggestMarkLost`.

Completion: `{ "callOutcome": "CALL_PICKUP", "notes": "Confirmed interest", "nextFollowUp": { "type": "EMAIL", "scheduledAt": "2026-12-12T10:00:00.000Z" } }`.

## 5. Business rules & edge cases
- Manual lead creation starts at NEW. Imported rows without purpose default to OTHER.
- Manual lead creation and editing support all lead sources: MANUAL, WEBSITE, ADS, WHATSAPP, META_ADS, REFERRAL, and OTHER.
- Lead creation without an explicit assignee selects the next active employee with a non-NONE `leads:read` grant using a tenant-scoped, transaction-locked round-robin cursor. A CALL follow-up is scheduled for that employee on the creation date in `Asia/Kolkata`; when no employee qualifies, the lead remains unassigned and active organization admins receive an in-app notification.
- Lead filters include purpose, status, source, campaign, branch, assignee, search, and pagination. Hidden `id` values return an empty list.
- Stats share date, branch, source, and campaign filters; date ranges are limited to 366 days.
- LOST requires a non-empty reason up to 500 characters, a second permission, and writes MARKED_LOST activity and audit data transactionally. Already LOST returns 409 `LEAD_ALREADY_LOST`.
- LOST and CONVERTED leads are closed for follow-up scheduling. A lead must be assigned. Only its assigned employee or a TEAM/ALL user may schedule; others receive a non-leaking 404.
- CALL_PICKUP moves NEW to CONTACTED. NUMBER_DOES_NOT_EXIST marks activity metadata `invalidNumber: true`. LEAD_DECLINE sets `suggestMarkLost: true` without changing status.
- Completion time is set by the server. `nextFollowUpAt` is recalculated from pending follow-ups in the same tenant transaction as follow-up, activity, and audit writes.
- Cancel accepts PENDING or MISSED, sets CANCELLED, leaves lead status unchanged, and records optional notes in activity metadata. Reschedule accepts PENDING or MISSED, requires a future date, sets PENDING, and records old/new dates in activity metadata. Both recalculate `nextFollowUpAt` and write activity/audit entries transactionally.
- Follow-up lifecycle supports PENDING -> COMPLETED/CANCELLED/MISSED and MISSED -> PENDING by reschedule or CANCELLED by cancellation.
- Detail call-result recording locks the tenant lead before finding pending CALL entries, completes one or creates a completed call entry, cancels extra pending CALL entries, and creates exactly one next CALL. Every existing call outcome, including NUMBER_DOES_NOT_EXIST and LEAD_DECLINE, can have a next date in this flow; LEAD_DECLINE still checks `leads:mark-lost`.
- CSV accepts current template and legacy header names, resolves current tenant source/state/branch IDs or names, validates optional typed fields per row, and keeps 5 MB/5000-row limits, one active job per organization, tenant scoping, and branch-level access checks.
- CSV upload returns `202 Accepted` with a job ID. Multipart requests bypass JSON parsing; the API worker runs inside the API process, claims queued jobs from PostgreSQL, records validation failures as failed rows and duplicates/out-of-scope rows as skipped, and exposes the first 50 row issues in job details plus a sanitized CSV download for all errors.
- CSV headers normalize BOM and punctuation, reject duplicate mapped fields, and report missing required header groups before queuing. Error CSV preserves submitted values and escapes formula-leading cells. Audit snapshots exclude parent name, DOB, and address.
- Moving a LOST lead to another status requires ALL scope. Bulk status never accepts LOST.

## 6. Error cases
| Code | Meaning | What to do |
|---|---|---|
| `VALIDATION_ERROR` | Request does not match the contract. | Correct the field named in `errors`. |
| `INVALID_FOLLOW_UP_DATE` | Scheduled time is invalid or not in the future. | Send a future ISO date-time. |
| `LEAD_NOT_ASSIGNED` | A follow-up needs an assignee. | Assign the lead first. |
| `LEAD_CLOSED` | Lead is closed, or caller lacks ALL scope to reopen LOST. | Use an open lead or an ALL-scope user. |
| `LEAD_ALREADY_LOST` | Lead is already LOST. | No further LOST update is needed. |
| `FOLLOW_UP_ALREADY_COMPLETED` | Follow-up is not pending. | Select a pending follow-up. |
| `FOLLOW_UP_NOT_FOUND` | Follow-up is not under this visible lead. | Check lead and follow-up IDs. |
| `IMPORT_ALREADY_RUNNING` | Organization already has an active import. | Check its existing job before retrying. |

## 7. Files involved
- `packages/shared/src/leads.ts`
- `apps/api/src/modules/leads/{auth,crm-routes,service,import-routes,import-csv,import-service,import-worker}.ts`
- `apps/api/src/config/swagger.ts`, `apps/api/src/index.ts`
- `prisma/schema.prisma` and migration `20261203100000_lead_purpose_typed_followups`
- Leads contract, follow-up, and import tests

## 8. Data / DB tables
Uses `Lead`, `LeadFollowUp`, `LeadActivity`, `LeadAssignment`, `LeadImportJob`, `LeadImportRow`, `LeadAssignmentCursor`, `Notification`, and `AuditLog` under authenticated organization context. Migration adds LeadPurpose, FollowUpType, and CallOutcome enums and fields; the lead assignment migration adds the RLS-protected round-robin cursor.

## 9. Security notes
- Organization and user IDs come only from the authenticated session.
- Lead and follow-up lookup scopes include organization and record scope; cross-tenant IDs do not reveal existence.
- LOST uses a second permission lookup. Follow-up employee is the lead's assignee; creator is the caller.
- Imports validate options before CSV parsing and rate-limit by organization/user.
- Round-robin cursor reads and updates are serialized per organization and remain inside the same transaction as lead creation.
- Manual assignment requires `leads:assign`; API validation accepts only active same-organization users whose built-in role is COUNSELLOR. Assignment changes append `LeadAssignment` history.
- Student registration derives identity fields from the lead and is refused outside INTERNAL workspaces. SaaS password setting keeps its existing assigned-user or `students:write` authorization. Lead list and detail never contain a password; the lead detail returns only `loginStatus` and `loginExpiresAt` for its student. Only the `share` action described below returns a temporary password.
- In INTERNAL workspaces, registration and password delivery require only the active built-in COUNSELLOR role and that the lead is assigned to the caller; `students:write` is not checked, and admins and other roles receive 403. The registration control displays existing registration IDs instead of hiding registered leads.
- Internal counsellor lead creation and import auto-assign to the creator and write assignment history. Round-robin Internal assignment selects active counsellors only; SaaS assignment selection is unchanged.
- Internal student password delivery uses authenticated `POST /api/auth/set-password`; only the assigned active counsellor can use it. `sendByEmail: true` hashes the password, preserves first-login password change, validates the student email, and returns success only when SMTP accepts the recipient. The email contains the portal link, Login ID, and temporary password; the response returns only the Login ID. Temporary passwords follow the same rules as other passwords (at least 6 characters with uppercase, lowercase, a number and a special character) and expire after 72 hours.
- The same route shares a saved temporary password without changing it: send `{ "leadId": "...", "share": "VIEW" | "COPY" | "WHATSAPP" | "EMAIL" }` and no `password`. Only the assigned counsellor or an Organization Admin may do this, in INTERNAL workspaces. Each access writes an `auth.student_password_accessed` audit entry with the channel, responses are `no-store`, and `EMAIL` does not return the password. With no active password (never saved, expired, or cancelled registration) it returns 409 `TEMPORARY_PASSWORD_UNAVAILABLE`.
- `StudentTemporaryPassword` holds the password encrypted with AES-256-GCM (`MFA_ENCRYPTION_KEY`), separate from the login hash and under tenant RLS. It is deleted when the student changes or resets their password. An expired row stays encrypted and unusable until a new password replaces it. Changing the key makes saved passwords unreadable, so counsellors must set new ones.
- `loginStatus` is `NOT_SET`, `TEMPORARY`, `EXPIRED`, `SET_BY_STUDENT` or `CANCELLED`. Temporary passwords set before 2026-12-26 were not saved and show as `NOT_SET`. WhatsApp opens a chat with the message ready; the counsellor must press Send.
- Student login responses flag forced password change. The student must complete authenticated `POST /api/auth/change-password` before `/api/student/*` returns portal data; staff login behavior is unchanged.
- New students receive a unique `REG-` plus eight-character uppercase alphanumeric `registrationId`; existing registration IDs are not changed. Email and WhatsApp delivery actions are available after registration, and Login ID displays the student email.

## 10. How to test
- Type check: `npm run lint --workspace=apps/api`; shared schema check: `npm run build --workspace=packages/shared`.
- Unit tests: `npm test --workspace=apps/api`; required environment variables are defined by `apps/api/src/lib/tokens.ts` (dummy values work for unit tests).
- Real RLS isolation test: `npm run test:tenant-db` requires local PostgreSQL and a database admin role; it creates and drops a temporary restricted role.
- Postman/curl: GET `/api/csrf`, POST `/api/auth/login` with `X-CSRF-Token`, retain cookies, and send cookies plus the header on every later state-changing request.

## 11. Change history
- 2026-12-28: Added Clash Leads for INTERNAL workspaces: blocked duplicates are counted and recorded, the lead becomes Hot, and users with `leads:clash-view` get a Clash Leads page and a Clash History tab. Needs migration `20261228120000_clash_leads`.
- 2026-12-28: The activity timeline shows employee names. `fromEmployeeName` and `toEmployeeName` are looked up when read, so older entries have them too. Other internal IDs are hidden in the drawer.
- 2026-12-26: Restored sending student login details after registration, with a resend option backed by an encrypted temporary password. Tests: `apps/api/src/modules/auth/student-login.integration.test.ts`.
- 2026-12-26: Corrected this document: Internal registration and password setting depend on the COUNSELLOR role and lead assignment, not on `students:write`. No code change.
- 2026-12-17: Added lead-detail call result recording with transactional call deduplication and required next-call scheduling; left the Follow-ups page and non-call scheduling unchanged.
- 2026-12-12: Required exact template CSV headers; accepted tenant reference names or IDs without UUID format assumptions; cleared invalid optional fields with row warnings and retained partial-success behavior.
- 2026-12-16: Added direct scoped lead detail, assignment-scoped counsellor choices, Internal CRM counsellor isolation, lead CSV export, retryable detail loading, and password-safe student registration actions.
- 2026-12-16: Made Internal CRM registration and password delivery available only to the assigned counsellor, surfaced existing Registration IDs, auto-assigned counsellor-created/imported leads with history, and enforced the student first-login password change and 72-hour temporary password expiry.
- 2026-12-11: Added all supported lead sources to the manual lead creation and editing forms.
- 2026-12-10: Added a responsive lead details popup with permission-aware editing, client-side validation, inline save feedback, list updates, and unsaved-change confirmation.
- 2026-12-10: Made CSV import the default action, added job polling and visible row results, and report completed jobs with no successful rows as errors.
- 2026-12-10: Fixed multipart uploads being parsed as JSON and classified invalid import rows as failed while preserving duplicate skips.
- 2026-12-10: Added permission-aware round-robin assignment and same-day follow-ups for new leads, with admin notification when no eligible assignee is available.
- 2026-12-03: Consolidated Leads API, added purpose and typed follow-ups, combined stats, hardened imports, and added migration.
- 2026-12-01: Added notes, activity timeline, and follow-up endpoints.
