# Changelog

## 2026-12-30
- INTERNAL workspaces only: leads with the new Not Sure status are now listed by the In Follow-up filter of the Lead Report, matching its card, and have their own count in the employee dashboard. No migration.

## 2026-12-29
- INTERNAL workspaces only: added Cancelled Students to the Consultancy pages. It lists every student cancelled after registration with cancel date, reason, cancelled by, total fee, amount paid, concession and dues at cancellation, three cards, and the same filters, sorting, column choice and export as the other lists. The statement and receipts of a cancelled student still open. Needs "Consultancy: Cancelled Students". New `GET /api/organization/consultancy/cancelled`, `/cancelled/summary` and `/export/cancelled`. No migration.
- INTERNAL workspaces only: the Organization Admin can now cancel a student who has paid. The popup shows the amount paid and asks to confirm. Payments stay on record, nothing is refunded, and no more fees can be collected. Everyone else is still refused. `POST /api/organization/students/:studentId/cancel-registration` accepts the optional `confirmPaid`. No migration.
- INTERNAL workspaces only: added the Consultancy Fee Statement, opened with the calendar button on Fees Receivable or Last Statement View on Cons Fee. It shows the student's details and photo, every payment, reversal, concession and fee change with Dr, Cr and Balance, and the totals. Registration payments are included, and online ones show "Razorpay" and their payment ID. Received payments have a printable receipt. Needs "Consultancy: View Statement and Receipt". New `GET /api/organization/consultancy/students/:studentId/statement`. No migration.
- INTERNAL workspaces only: a wrong consultancy payment or concession can be reversed once, with a reason. The entry stays, a reversal line is added, the amount is due again, and the UTR can be used again. Also needs "Consultancy: Reverse Entry". New `POST /api/organization/consultancy/students/:studentId/entries/:entryId/reversal`. No migration.
- INTERNAL workspaces only: files of a consultancy payment can now be up to 200 KB each instead of 2 MB, checked in the form and the API. Files already uploaded still open, and no other upload limit changed.
- INTERNAL workspaces only: added the Cons Fee screen and Manage Ledgers, both opened from Consultancy Fees Receivable. Cons Fee shows the student and fee details and records a received payment with date, amount, mode, ledger, UTR, up to 5 private files and narration, and can give the rest as a concession. Each payment gets a receipt number from `CF-000001`. Refused: amounts above the dues, future dates, used UTRs, inactive ledgers, and payments while a registration proof or online link is open. Ledgers can be added, edited, deactivated and activated, never deleted. Needs "Consultancy: Fees Receivable" with Collect Fee, Give Concession or Manage Ledgers. Seven new routes under `/api/organization/consultancy`. No online payment collection and no new migration.
- INTERNAL workspaces only: Accounts can no longer approve a registration payment whose UTR is already on a consultancy payment. No migration.
- INTERNAL workspaces only: added Consultancy Fees Receivable. It lists active students whose total fee was added, with first payment date, colleges, total, paid, dues and status, three cards in students and rupees, and the same filters, sorting, column choice and export as the Student Consultancy List. Needs the "Consultancy: Fees Receivable" permission. The Cons Fee and Statement buttons are shown but not active yet. New `GET /api/organization/consultancy/receivables`, `/receivables/summary` and `/export/receivables`. No new migration.
- INTERNAL workspaces only: added the Student Consultancy List under the new sidebar heading "Accounts – Consultancy", also in the Accounts portal. It shows every registered student with filters, search, four cards, sorting, pages, column choice, and Excel, CSV and PDF export. Staff can add or change the total consultancy fee, which includes the registration fee, and write remarks. Only the Organization Admin has access by default. Counsellors see only their own students, and Admission staff are refused. Eight new routes under `/api/organization/consultancy`. See [Consultancy fees](docs/features/consultancy.md).
- Migration `20261229210000_consultancy` adds five tables, one `Student` index and the admin's permissions. No existing row changes. Apply it before deploying the code.
- INTERNAL workspaces only: a due lead reminder now also goes to the employee the lead is assigned to, not only to the person who added it. If they are the same person, it is sent once. It shows in the bell and as a toast that stays until closed, also for someone who signs in after its time. Closing it marks it as read. Reminders are now sent within about 15 seconds instead of a minute. No migration.
- INTERNAL workspaces only: Add Employee replaces Invite Employee. The form takes name, email, phone, department, branch, password, designation, superior and permissions, and the account is active at once. A welcome email has the login page, email and password; if it cannot be sent, the account stays and Resend login details sends it again. Nobody can give more access than they have. New `POST /api/organization/employees` and `POST /api/organization/employees/:employeeId/login-details`; `POST /api/auth/invite` is refused in INTERNAL. Invitations already sent still work. No migration.
- INTERNAL workspaces only: employees can no longer change their own password. Forgot Password emails them to ask their Organization Admin, and reset links already sent stop working. Reset Password in Employee Management also activates someone who was only invited. The Organization Admin has a Change Password button on the Security page. SAAS and students are unchanged. No migration.
- INTERNAL workspaces only: in the Employees list, the Module column is gone and the password has two small icons, show and Reset Password. Edit Employee can set the superior.
- Fixed: for an employee with a custom role, the Access popup showed and saved the permissions of the wrong role.
- Fixed: the employee permissions popup could show another employee's permissions while loading or after a failed load, in INTERNAL and SAAS workspaces.
- INTERNAL workspaces only: Org Hub & Roles > Employees is now Employee Management, with search, User Type and Status filters, employee IDs, designation, branches, passwords, an active switch, Edit, Reset Password, Delete and a read-only dashboard. It needs organization-wide `users:manage`. Nobody can deactivate, delete or reset themselves, an Organization Admin, or someone with more access. Existing staff are numbered from 1, and new employees start at 370. Eight new routes under `/api/organization/employees`.
- INTERNAL workspaces only: the Organization Admin can view an employee's password, and every view is logged. Passwords set before this must be reset first. Needs the new `EMPLOYEE_PASSWORD_KEY`; without it, passwords cannot be viewed and everything else works.
- INTERNAL workspaces only: inviting a deactivated employee again is refused. Use the status switch.
- Migration `20261229200000_employee_management` adds employee numbers, designation and the deleted date to `User`, and two tables. Apply it before deploying the code.
- The Add Lead form now saves an Area / City that matches no branch area, in INTERNAL and SAAS workspaces. CSV import and website or ad leads are unchanged. No migration.
- Fixed: a branch team could not be saved when it already had a deactivated employee or one with another role. Only newly added people are checked now. No migration.
- Fixed: changing the Pincode or Area / City of a lead was refused, in INTERNAL and SAAS workspaces. Both can now be added, changed and cleared, and the lead details show the area. The branch and counsellor do not change. CSV import is unchanged. No migration.
- INTERNAL workspaces only: added Add Reminder to the Lead Report and the lead details, with date, time and an optional note. Past dates and times are refused in the form and the API, using India time. The reminder shows on the lead, and the person who added it is notified through the bell within about a minute of its time. Needs `leads:update`. New `POST /api/crm/leads/:id/reminders`.
- Migration `20261229180000_lead_reminders` adds the `LeadReminder` table. No existing row changes. Apply it before deploying the code.
- Fixed: a lead that is already Lost could not be edited, in INTERNAL and SAAS workspaces. Correcting its lost reason keeps the original date and still needs `leads:mark-lost`. No migration.
- Fixed: marking a lead as Lost and the call result Lead Decline were refused for everyone, in INTERNAL and SAAS workspaces. They now work for users with `leads:mark-lost`; others are still refused. No migration.
- INTERNAL workspaces only: added the Lead Report with filters, search, sorting, pages and five cards (Total Leads, In Follow-up, Un-Touched, Registration Done, Cancel) that follow the filters. Copy, CSV (Page), Print, Export All (Excel) and Export All (CSV) need `leads:export`. Opening it needs `leads:read` and `reports:read`, and counsellors see only their own leads. New `GET /api/crm/leads/report`, `/report/options` and `/report/export`. No migration.
- INTERNAL students now go straight to their Dashboard after signing in. The forced password change and the 72-hour limit on passwords set by a counsellor are gone, so students whose password had expired can sign in with it again. Change Password on the Dashboard is optional and asks for the current, new and confirmed password. Lead details no longer show "Temporary password expired", and the login email and WhatsApp text no longer say a new password is required. SAAS and staff rules are unchanged. No migration.
- INTERNAL workspaces only: the CSV import page is now Upload Leads, with Select File, Import, Download Excel Format (an empty CSV) and read-only tables of lead sources, branches and states. Import opens the same mapping, preview and confirm steps. No API, import rule or database change, so the known problem of every row being refused remains. SAAS keeps its page.
- Batch Assign List and Batch Final List: the first line of every cell in a row is now at the same height, with father's name, phone, dates and View file below it. Batch names stay on one line. Layout only; no API or database change.
- Removed the date, branch and source filters from the Lead Dashboard, which now always counts all leads the user can see. The Leads page keeps its filters. No API or database change.
- Leads by Status on the Lead Dashboard is now a coloured column chart instead of progress bars. Leads by Source is now a ring chart with the total in the middle. Clicking a column, slice or source name still opens those leads. No API or database change.

## 2026-12-28
- Fixed Employee Permissions for employees with a custom role: the screen showed the hidden built-in role's permissions, so a permission given by the custom role looked off and could not be removed there. The Lead Manager role no longer includes the security permissions. No migration.
- Removed the lead search box from the top bar for every user, because the Leads page already has one.
- New organizations now get a Lead Manager role that admins can pick when inviting an employee. `npm run seed:lead-manager-role:local --workspace=apps/api` adds it to existing organizations in local `crm_dev`; hosted organizations need it added in Org Hub & Roles. No migration.
- Added a Lead Dashboard (`GET /api/crm/leads/dashboard`, `reports:read`) with counts for untouched, not picked, interested, not sure, not interested, today's reminders, overdue, registered, cancelled and referral leads, charts by status and source, and a counsellor table. Each number opens the matching list: `GET /api/crm/leads` and the export accept `view`, `dateFrom` and `dateTo`, and the Leads page has list, source, branch, counsellor and date filters. Only users whose custom role code is `lead_manager` see it, as their home page.
- Completing a picked-up call now asks for the lead's response: Interested (Qualified), Not sure (new status), Not interested (Lost, reason required) or Call later (date required). An unanswered call no longer resets a Qualified or Not Sure lead. Needs migration `20261228120000_lead_response_not_sure`.
- The lead panel shows all contact, student and lead details, assignment history and call results. Fixed State and Area appearing blank, and missed follow-ups having no Reschedule button. The Follow-ups page has Today, Overdue and Upcoming tabs; overdue now includes missed follow-ups and days follow India time.
- The Leads page now shows the range and total, lets users choose 10, 20, 50 or 100 rows per page, clears the selection when the page changes, and never stays on an empty last page. This moves the pagination from the removed dashboard page to the current one.
- Fixed CSV lead import, which could not create any lead: workspaces had no Lead Source records, every row was refused because of the area and pincode fields, and the preview ignored the column mapping. New organizations now get seven default lead sources; `npm run seed:lead-sources:local --workspace=apps/api` adds them to existing organizations in local `crm_dev` only, so hosted organizations without sources still need them.
- CSV import requires Name, Phone and Source for every lead. Branch and all other cells and columns may be blank, and short or empty rows no longer break the file. Rows are checked straight after the upload: the phone must be an Indian mobile number starting with 6 to 9, and an invalid email now fails its row instead of being dropped. A file without the three required columns is refused before import. Imported leads now show their source in the leads list, and Internal staff without `lookups:manage` can save a mapping. The page has a Sample CSV, row errors in the preview, and result counts in the job history. No migration.
- Fixed the CRM admin created by `prisma/seed.ts` being refused at sign-in with a server error, because its password was treated as an expired temporary one. Run the seed again to repair an existing admin.
- `/platform/login` now redirects to the Platform Admin sign-in at `/platform` instead of showing a 404. No migration, route or setting change.
- INTERNAL workspaces only: added the Batch module with Batch Dashboard, Batch Apply, Batch Assign List and Batch Final List. Batches have a number, college, date, fly status and Who Manage. Lists have search, filters, sorting, pages, column choice, and Excel, CSV and PDF export. A student moves to the Final List when the invitation and visa are received and the flight ticket is booked, and moves back when that changes. The same pages appear in the Admission portal. See [Batches](docs/features/batches.md).
- Batch access: only Organization Admins have it by default. They allow View, Create, Edit, Delete, Add Students, Remove Students, Batch Apply and Export for each employee on the Batch Dashboard, and every change is in the history. The migration removes `batches:read` from the other built-in roles of INTERNAL workspaces.
- The invitation now has an entry date and the visa a validity in days. A student can join only a batch of a college they applied to, also in the application drawer.
- `GET /api/organization/batches` now returns pages, and creating a batch needs a Batch No and a college. Destination and capacity are optional.
- Migration `20261229120000_batch_module` adds the batch, entry date and visa validity columns and the admin's permissions. No row is deleted. Apply it before deploying the code. New API packages: `write-excel-file` and `pdfkit`; run `npm install`.
- INTERNAL workspaces only: added Clash Leads. Adding a lead whose phone or email already exists is still blocked, and now each attempt is counted with who, when, source, matched field and the details entered. The first attempt marks the lead Hot. New Clash Leads page and Clash History tab, showing the lead ID, who created it, the assigned counsellor, who tried to add it, matched field, source, date and time, and total attempts. Old leads without a stored creator show "Not recorded". New Hot and Clash badges, and CSV counts for added, clashed and failed. New permission "Clash Leads: View" (`leads:clash-view`), given to the Organization Admin; others see only "This lead already exists". New `GET /api/crm/leads/clashes` and `GET /api/crm/leads/:id/clashes`. SaaS workspaces are unchanged.
- Migration `20261228120000_clash_leads` adds the `LeadClashAttempt` table, two `Lead` columns, two `LeadImportJob` columns and the admin's permission. Nothing is removed. Apply it before deploying the code.
- Email and phone now show in every application detail view. When a student has an email only on their login account, that one is shown. Applications without a status show "Created" instead of a dash.
- After a payment is verified, a college with one Admission officer assigns that officer. With several, all of them are notified and can see and update the application until an Admin assigns one; then only that officer and Admins can. The Officer column shows their names. Existing assignments are unchanged. This replaces choosing the officer with the fewest applications.
- The student tracker, Current Status and progress now follow seven steps: Fees, Application, Exam / Interview, Invitation, Visa, Batch, Flight Ticket. Application is complete once it was sent to the college.
- Organization Admins can create batches and assign, change or remove a student's batch in the application drawer. New `GET` and `POST /api/organization/batches` and `PUT /api/organization/students/:studentId/batch`. See [Batches](docs/features/batches.md).
- Students have an Updates page with filters and an unread count. New `GET /api/student/me/updates` and `POST /api/student/me/updates/seen`. Payment remarks from Accounts are now sent to the student only when a payment is rejected.
- Lead activity shows employee names instead of IDs, for old entries too.
- Application addresses use a readable name, such as `/admissions/applications/test-student-tokyo-high`, and college filters use the college name. Old links redirect. Access is still checked on every request.
- Invitation and password reset links now open a clean address. The API checks the link and keeps it in a 30-minute HttpOnly cookie. Emails already sent still work, and links still work once.
- Migration `20261228100000_application_slug_and_updates_seen` adds `CollegeApplication.slug`, filled for existing applications, and `Student.updatesSeenAt`. Both are optional columns. Apply it before deploying the code.

## 2026-12-27
- Lists, drawers, dashboards and the notification bell now refresh on their own: after your action, when you return to the tab, and every 15 seconds while the tab is visible. Hidden tabs send nothing, requests do not overlap, and open forms, filters and scroll are kept. Form Update, Org Hub, Security, Integrations and Platform Admin are unchanged. No API or database change.
- Accounts and the Organization Admin can open View Details on an online payment to see the student, amount, time, method, bank reference, Razorpay IDs, status and who created the link. New `GET /api/organization/payments/:paymentId/online-details`. Payment proofs now show whole, with zoom for images and Open in new tab. No migration.
- After paying a Razorpay link, students now return to the student portal in the same tab. It shows "Confirming payment" and then the result. New `POST /api/student/me/payment-link/check` checks only the student's own latest link and asks Razorpay, never the address the browser returns with. Links created before this change do not return. No migration.
- Payment proofs, admission letters, invitation, visa and flight ticket files are now stored privately in Cloudinary, like student documents. Nothing new is saved on the API server. Files saved there earlier still open. Admission letters uploaded from the Students page must now be a PDF, JPG, PNG, DOC or DOCX file, and a student's own payment proof opens in the browser instead of downloading. New command `npm run migrate:local-files --workspace=apps/api` moves older files: it is a dry run by default and never deletes local files. No schema change.
- New passwords now need at least 6 characters instead of 12, everywhere one is set, reset or given as temporary. The other character rules, sign-in limits and existing passwords are unchanged. The rule is now one shared file used by the API and web app. The Reset Password page no longer shows the token; it reads it from the emailed link and explains when the link is missing, expired or already used. The Accept Invite page now does the same. The web app now lists the internal `@crm/shared` package. No migration.
- Branches now have Phone, Address, Opening Date and Branch Type, with one form for adding and editing. The Branches table shows the Branch ID and has search, State and Status filters, pages, and Deactivate and Activate buttons. `GET /api/organization/branches` now returns pages instead of a plain list. Also fixed: clearing a branch field was ignored, and renaming a branch to a title already in use caused a server error. Needs migration `20261227120000_branch_opening_date_type`, which also adds the "Counsellor" branch type to existing organizations.
- Added three database commands. `npm run db:setup` creates the local database from migrations and adds demo data with test logins. `npm run db:pull` backs up the local database and replaces it with a copy of Neon. `npm run db:verify` compares the two. The first two only change a database on localhost, and Neon is only read. New settings in `.env.example`: `MIGRATION_DATABASE_URL`, `LOCAL_ADMIN_DATABASE_URL`, `NEON_ADMIN_DATABASE_URL`, `DEMO_USER_PASSWORD`, and the `SMTP_*` values the API already required. Database dumps are now ignored by Git. No application code, schema or migration change.
- Fixed `npm run build` failing after a fresh install: the web app's `react-dom` in `package-lock.json` is now 19.3.1, the same as `react`. Replaced all rows in `sample-leads-import.csv` with made-up data; the columns are unchanged.

## 2026-12-26
- Registering a student from a lead now opens a Student Login Details popup, where the assigned counsellor types a temporary password and sends it by email, WhatsApp or copy. Until the student sets their own password, the counsellor or an Organization Admin can view or resend the same one, and every access is audited. The saved copy is encrypted with the existing `MFA_ENCRYPTION_KEY` and deleted when the student changes or resets their password. `POST /api/auth/set-password` gained an optional `share` field, now applies the full password rules (12 characters, not 6), and has its own limit of 60 requests per 15 minutes per user. A student who uses Forgot password is no longer treated as having a temporary password. A registered lead shows its Registration ID instead of Register Student. Needs migration `20261226200000_student_temporary_password`; no new route or setting.
- Added Razorpay payment links for the registration fee. The assigned counsellor creates, checks or cancels a link for any amount from ₹1; a confirmed payment completes registration, hands the application to Admission and notifies the counsellor, Accounts and Admission. New webhook `POST /api/webhooks/razorpay` and a 10-minute background check. Payment proofs now need a UTR and payment date, and reused UTRs are refused. Students who pay before choosing a college reach Admission when they choose. Counsellors are told when their student signs in, and one notification bell now covers the staff, Accounts and Admission screens. Needs the three `RAZORPAY_*` settings in `apps/api/.env`, the new `razorpay` package, and migration `20261226180000_razorpay_payment_links`.
- The sidebar, dashboard cards and page access now follow permissions for every role, not only Counsellor, and a restricted URL shows Access Denied. SAAS workspaces no longer show Students or Payments, which the API refuses there. Admissions, Agents, Integrations and Platform Admin show only for the Organization Admin, and the staff link to Student Portal is gone. The dashboard no longer requests numbers the user cannot see. Also fixed: Admission accounts could not see their MFA and session settings after the button change below. No API, permission or database change.
- Buttons on Leads, Follow-ups, Students, Org Hub and Security now appear only when the API would accept the action, for every role. In Internal workspaces, Register Student and Set Student Password appear only for the counsellor a lead is assigned to, so admins no longer see them. Without `branches:manage`, the branch Team and Areas dialogs are hidden too. No API, permission or database change.
- Fixed pages reloading every time a message appeared or disappeared; a failing list used to repeat its request many times a second. Screens that relied on this now refresh themselves: every save in the application drawer, editing a lead from its open drawer, and a refused payment or duplicate decision. The application drawer also stays on its current tab after a save. No API or database change.
- Org Admins and Admission employees with `agents:manage` can now add, CSV import, reassign, update status, and resolve duplicates for Agent Students. Admission accounts get an Agent Students page in their portal; without `agents:manage` they work only on their own students and uploads, can resolve only duplicates of students already assigned to them (the rest stay pending for an admin or manager), and do not see the matched record's contact details. The status list now uses the category bound to `student.status`; an admin must set up that category and binding first. No migration or role grant change.
- Counsellors now see only the sidebar items, dashboard cards and Org Hub tabs their permissions allow, and a restricted URL shows Access Denied. The staff Students API now requires `students:read` for counsellors to view and `students:write` to change; they still reach only assigned students. Counsellors without these grants lose Students, so run the read-only `list-counsellor-access` report and grant access before deploying. Other roles are unchanged. No migration or role grant change.
- Payments are now created only when a student submits proof with an amount of at least ₹0.01, checked by the API. Registering a lead or adding an agent student (form or CSV) no longer creates an empty ₹0 payment. Older empty rows are kept but hidden from Accounts lists, counts and the student portal, and are reused when that student submits proof. No migration.
- Fixed users being signed out when their 15-minute access session expired. Parallel requests and browser tabs now share or take turns with session refresh, each request is retried once, and only a confirmed invalid session opens the login page. Network errors, 429, and 500 keep the session. Organization and Platform Admin refresh have their own limit of 300 per 15 minutes; sign-in limits are unchanged. No migration.
- Added an Accounts portal at `/accounts-portal` with Dashboard and Payments, and sent Accounts users there after login. The payment review modal is now a shared component. Payment list, counts and proof preview also accept `payments:verify`, and the list returns `submittedAt`. Student Fee Profiles shows as Coming soon. No migration or role grant change.
- Improved the Admission portal: per-college cards with their own View, college and status filters that match the same application, a single-college detail page, separate Invitation and Visa tabs, and Back links that keep filters and page. Step order no longer applies to the `ADMISSION` role; other roles are unchanged. Letters from other colleges are hidden from Admission staff. Students can re-upload documents at any stage and earlier versions are kept. No migration.
- Added an Admission-only portal with unique-student grouping, per-college actions, and assigned-only API scope. A centralized ADMISSION-role boundary blocks unrelated modules without changing grants; no migration.
- Added a separate student portal with dashboard, profile update, document upload/preview, downloads, receipt upload, and Help Desk pages. Mobile is editable while login email remains read-only. Extended the existing student response with document sizes and active batch data; no database migration.
- Added direct integration coverage that a student session receives 403 from a staff student API.

## 2026-12-24
- Unified admission application update authorization: existing `students:write` and `applications:manage` permissions can update assigned applications while preserving organization, assignment, college access, and RLS checks. Assignment management still requires `applications:manage ALL`. Split the admission route registrations into focused modules; no database migration or permission record changes.



## 2026-12-23
- Connected payment approval to transactional admission handoff and least-open-workload assignment, added assignment-manager visibility, shared document review, student-owned admission file downloads, document status lookup values through the existing idempotent helper, and a dry-run-first backfill. Neither seed nor backfill was run.
- Payment review decisions now require effective `payments:verify`, exclude organization administrators, expose `canDecide` to the payment UI, and keep `payments:write` out of the decision route. Placeholder payments are separated from pending results and counts.

- Completed Admission invitation, visa, and student-linked flight-ticket status/file workflows with private student portal access, lookup provisioning, assignment checks, audit events, and notifications.

## 2026-12-22
- Added a preflight guard to API test and test-only lookup seed commands. The guard rejects non-local or non-`crm_permissions_test` database URLs; normal Prisma seed and migration configuration remains unchanged. Added session-scoped notification list/read APIs and a shared notification bell for staff and student portals.
- Expanded employee permission overrides to ALLOW and DENY differences from role defaults. Role-matching permissions retain their existing SELF/TEAM/ALL scope without an override row; reset removes overrides. Response shapes match GET, employee-specific ALLOW uses organization-scoped ALL, and roles:manage remains admin-only.
- Added per-employee permission removal overrides, audit logging, and reset-to-role behavior. Added a transactional additive migration with effective-permission preservation checks. Verified seeded migration preservation and rollback on `crm_permissions_test`; main database migration remains unapplied.

## 2026-12-18
- Added a pure effective-permission resolver foundation for department defaults, custom-role baselines, Mode B, grants, and explicit denies. Tenant and lead permission middleware now use the shared scope resolver without changing database storage or enabling employee overrides. Added resolver precedence tests and a route-registry assertion for shared-resolver middleware metadata.

## 2026-12-18
- Allowed Org Admin to create, edit, and activate/deactivate Agent master records while preserving Admission `agents:manage` access and all existing Agent Student mutation restrictions. Agent master AuditLog metadata now includes actor role. No schema change or migration.

## 2026-12-18
- Added Agent Student CSV upload, organization-scoped import history, row errors, and manual duplicate review/attach/reject endpoints and pages. Matched rows are never auto-created or overwritten; Lead-only matches remain pending for a future policy decision. Add migration `20261219140000_agent_student_csv_review` before deployment. Prisma validation and web build pass; API build and automated tests remain blocked by the existing shared-package export issue and Node test-runner environment failure, respectively.

## 2026-12-18
- Added direct Agent Student intake and paginated list/detail APIs. Student creation shares the Lead registration payment helper, snapshots Agent values, rejects possible phone/email duplicates, and remains gated from applications until registration payment verification. Apply migration `20261219120000_admission_agent_students`.
- Added assignee-scoped Agent Student visibility, verified-payment-gated status/remarks updates, manager-only reassignment, inactive-assignee flags, and assignment AuditLog events. Apply additive migration `20261219130000_agent_student_assignment_permissions`.
- Added the tenant-scoped Admission Agent master and Agent List with `agents:manage`, organization RLS, audit logging, and soft deactivation. Apply migration `20261219110000_admission_agents` before API deployment.

## 2026-12-18
- Fixed the colleges dashboard build by resolving shared TypeScript exports and matching the React DOM dependency to React.
- Repaired Admission read grants to `SELF` for existing Internal CRM organizations, including missing grants. Limited college assignment choices to active Admission employees, enforced a transaction-safe four-college cap, and displayed per-employee counts with disabled limit states. Kept `WITHDRAWN` restricted to the existing Admin-only, history-preserving withdraw-and-replace flow and added 403 responses for direct inaccessible college/application requests.

## 2026-12-18
- Routed Admission employee login/MFA and existing sessions to `/admission`, grouped backend-visible applications into one overview row per student, and added a per-application status action. Added routing, grouping, assignment-isolation, payment-eligibility, College A/B independence, and AuditLog tests.

## 2026-12-17
- Added the separate Admission portal, payment-gated student queue, private document and letter access, application status/exam updates, Org Admin assignment controls/history, student Updates, and in-app notifications. Added additive application/history schema migrations with tenant RLS and preserved processed preferences through withdraw-and-replace. Added admission and preference security tests.

## 2026-12-17
- Applied the additive student registration cancellation migration to local `crm_dev` without resetting the database; return duplicate country ISO-code conflicts as HTTP 409 and improve college list refresh, employee-load error handling, and panel close behavior.

## 2026-12-17
- Routed Internal CRM staff Students navigation to the scoped registration list; added search, pagination, IST registration timestamps, lead course display, and staff detail/document view. List, detail, and document APIs enforce organization and current counsellor assignment scope; added endpoint tests for filtering and reassignment.

## 2026-12-17
- Added `/dashboard/colleges` as the primary route for the existing college management screen; retained `/dashboard/internal-colleges`.
- Routed the student portal's document upload through Multer memory storage into the existing authenticated Cloudinary upload stream; added a clear API startup check for Cloudinary configuration. Payment proofs, staff admission letters, and legacy local files remain unchanged.
- Added college management dashboard controls for create, edit, inactive listing, deactivation, and Admission employee assignments using existing endpoints. College create/update can accept an active Country ID and derive the stored country name; duplicate organization/name/city pairs are rejected case-insensitively. No schema or migration change.

## 2026-12-17
- Added Step 1 student registration cancellation/restoration: scoped staff actions, required reason, verified-payment block, same-transaction account handling, audit metadata, and schema migration awaiting approval before application.
- Moved new student-uploaded documents to private authenticated Cloudinary storage while retaining legacy LOCAL previews and unchanged payment-proof/admission-letter storage; added provider metadata, migration, signed inline previews, upload rollback cleanup, and safe handling for lead-import file keys.
- Kept student document uploads on local storage, enforced a 200 KiB student-upload limit with server-side signature checks, and added tenant- and assignment-scoped inline image/PDF previews. Existing files remain available; payment proof and admission-letter upload limits are unchanged.

## 2026-12-17
- Unified CSV Lead Source resolution across legacy and dynamic imports: active organization-scoped IDs, codes, or names match case-insensitively in that precedence order, with row errors that include the supplied value and bounded allowed sources. Duplicate UPDATE now fills empty fields only and preserves source, campaign/referral details, assignee, and status; new lead attribution remains saved. Added source resolver and attribution regression tests plus a clearly synthetic reproduction fixture; no schema change.

## 2026-12-17
- Added lead-detail call result recording with all existing outcomes, required next-call scheduling, and transactional deduplication of pending Calls. Email/WhatsApp scheduling and the Follow-ups page are unchanged; no database schema changes.

## 2026-12-16
- Fixed Internal CRM lead creation assignment errors by limiting round-robin targets to counsellors, auto-assigning counsellor-created/imported leads to the creator with history, removing the separate student permission from assigned-counsellor registration/password delivery, showing registered student IDs, and enforcing student first-login password change with 72-hour temporary password expiry.
- Fixed student password delivery authentication, restricted Internal CRM password setting to the assigned counsellor, added single-call SMTP email delivery and WhatsApp handoff, and generated short unique registration IDs for new students.
- Restricted Internal CRM student registration to the assigned counsellor with `students:write`; admins and other roles are denied, already registered leads cannot be registered again, and lead lists now include the assignee display name.
- Added scoped lead detail and counsellor-choice APIs, Internal CRM counsellor assignment-only visibility across lead queries and export, and formula-safe CSV lead export.
- Fixed the detail page's malformed ID search and endless loading; added retryable errors, assignment history, call/follow-up UI, and permission-gated student registration with browser-only temporary passwords.
- Restricted password setting to the assigned counsellor or an authorized student manager and kept password values out of API responses.
- Added regression coverage for Internal CRM versus SaaS counsellor visibility.

## 2026-12-15
- Added per-organization lookup field bindings for fixed lookup-backed columns, with session-derived tenant scope, category-change mismatch counts, conditional value validation, management API, settings UI, and route/service/validation tests using the existing schema.
- Added tenant-scoped lookup value listing, creation, editing, deactivation, read/manage permissions, transactional audit logging, and route/tenant coverage using the existing schema.
- Applied the Foundation college and employee-college-access migration locally, and added INTERNAL-only college APIs with tenant-derived organization scope, role permissions, transactional audit logs, employee assignment controls, deactivation-only lifecycle, and route/input/tenant tests.

## 2026-12-14
- Extended CSV lead import header aliases and row validation, tightened typed lead field storage, preserved DOB/gender on duplicate updates unless empty, and excluded parent name, DOB, and address from audit snapshots.
- Added Platform Admin workspace type display, create selection, and confirmed type changes using the existing platform endpoint.
- Added a tenant-authenticated module guard backed by the organization's database workspace type, with no route or schema changes.
- Filtered permission lists, role grants, user role assignments, seed grants, and request-time authorization by workspace module; existing CRM permission codes and SAAS scopes remain unchanged.

## 2026-12-12
- Added environment-based database selection for local development PostgreSQL and production Neon across API runtime and Prisma CLI.
- Fixed lead CSV import to resolve normalized tenant reference names or compatible UUIDs, added scoped reference data download, clearer validation/date errors, and a text-only template while preserving row limits, duplicates, and partial success.
- Aligned CSV parsing with exact template headers, removed UUID-only reference ID checks, and changed invalid optional field handling to clear the value and show a row warning.

## 2026-12-11
- Seed built-in role grants with one duplicate-skipping bulk insert, preserving existing tenant grant customizations.
- Limited platform organization status to `ACTIVE` and `SUSPENDED`, removed organization delete/restore endpoints, and aligned the Prisma schema with the database enum.
- Updated lead CSV imports to required master IDs, optional field validation, aliases, phone/email deduplication, row-level errors, and expanded lead attributes; added sample template and tests.

## 2026-12-11
- Added all supported lead source options to manual lead creation and editing.

## 2026-12-10
- Applied the pending session-grant and lead-assignment-cursor migrations; added custom role identity to login/profile/employee responses and visible in-app custom role names.
- Fixed multipart CSV requests being parsed as JSON, counted row validation errors as failed, and made imports default to write mode with polling, visible row results, and an error state when no rows succeed.
- Added a responsive lead details popup with permission-aware editing, inline updates, validation, save feedback, and unsaved-change confirmation.
- Added tenant-serialized, permission-aware round-robin assignment for newly created leads, same-day CALL follow-ups in Asia/Kolkata, and in-app admin alerts when no eligible employee exists.
- Applied tenant permissions to dashboard navigation, page access, employee directory, report statistics, MFA, and session management; added session permission and kept role checks grant-based.
- Added the `security:mfa` role permission, gated MFA settings in the UI and API, and removed the requested sign-in/session cards from account security pages.
- Added single-flight silent access-token refresh with one retry per request, refresh-token rotation, and explicit handling for invalid refresh sessions.
- Secured CRM logout navigation and cached-page recovery with session checks, cross-tab logout signaling, route redirects, and no-store API responses.
- Added a key-authenticated WEBSITE lead webhook with tenant-scoped ingestion, deduplication, rate limiting, and setup documentation.
- Kept YouTube Lead Form handling on the existing Google webhook because its current payload has no YouTube discriminator.

## 2026-12-09
- Synchronized API project memory and documentation indexes with the current route areas; clarified that YouTube forms share the Google Leads integration.
- Documented that YouTube lead form ads use the existing Google Leads webhook and GOOGLE connection, with the form ID supplied as `--externalAccountId`.
- Added safe step and error-class diagnostics to the local Meta lead simulator.
- Added authenticated Google Ads Lead Form ingestion, a local simulator, and safe test campaign marking.

## 2026-12-05
- Added a non-production integration connection seed CLI with tenant context and encrypted optional credentials.
- Scoped external lead idempotency keys to platform, active provider account, and provider lead ID; added a pre-deploy guard for any legacy raw external lead IDs.
- Added draft tenant-scoped external lead ingestion, integration connections, and a rate-limited, token-protected non-production mock webhook. The database migration remains unapplied pending review.

## 2026-12-03
- Added transactional follow-up cancellation and rescheduling for pending/missed follow-ups.
- Consolidated Leads routes to 13 `/api/crm` endpoints and removed legacy `/api/leads` routes.
- Added lead purpose and typed follow-up outcomes, unified statistics, LOST authorization/status rules, and import hardening.
- Added migration `20261203100000_lead_purpose_typed_followups` and updated the Leads API contract documentation.

## 2026-12-02
- Backfilled `leads:import` and `leads:export` grants for existing organization administrators and sales managers so authorized import template requests no longer return 403.

## 2026-12-01
- Added a paginated, searchable organization employee directory for organization admins and sales managers.
- Added lead notes, activity timeline filters, and follow-up scheduling, completion, and scoped listing endpoints.
# 2026-12-02
- Added tenant-scoped asynchronous CSV lead imports with validation, duplicate handling, dry-run mode, job status, and row error downloads.

## 2026-12-21
- Added Organization Admin unassignment for admission applications, with an audit event and assignment history; the Assignments screen now saves the Unassigned option.
- Fixed shared package root exports for NodeNext module resolution and Next.js source bundling so shared TypeScript exports work in API and web builds.
- Changed API tests to run compiled output with Node's native test runner, avoiding the Node 26 Windows `tsx` startup failure.
