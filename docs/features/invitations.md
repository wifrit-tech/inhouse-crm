# Invitations
**Status:** In progress | **Last updated:** 2026-12-31 | **Owner area:** Admissions

## 1. What it does
Records the invitation of every student whose exam is completed. Overview (`/invitations/overview`) shows totals, colleges with the most pending, students waiting longest and recent activity. Its links open Apply for Invitation (`/invitations/apply`) with the filter set. Work is done there:

1. **Pending:** the exam is Passed, Completed or Not required. Failed students are not listed.
2. **Request Sent:** the admin asked the college, and marks one or many students.
3. **Received:** the college sent the letters. Upload Invitations takes many files at once and matches each to a student by the student ID or name in the file name. The admin checks the match and saves. View does the same for one student.

The CRM does not send the request to the college and does not read the college's mail or WhatsApp.

## 2. Who can use it
The Organization Admin of an INTERNAL workspace only.

## 3. Endpoints
All paths start with `/api/organization/invitations`. POST and PUT need CSRF.

| Method | Path | Purpose |
|---|---|---|
| GET | `/`, `/summary` | List with `search`, `status`, `collegeId`; everything on the Overview |
| POST | `/status` | `{ applicationIds, from, to, dates? }` for up to 100 students |
| PUT | `/:applicationId/dates` | Correct `{ entryDate, expiryDate }` of a received invitation |
| POST | `/:applicationId/file` | Upload the letter with `entryDate` and `expiryDate`, and mark Received |

The letter opens through the existing `GET /api/organization/admissions/applications/:applicationId/invitation/file`.

## 4. Business rules
- Entry date and expiry date are both required to mark an invitation Received, with or without a letter, and the expiry date must be later. The application drawer does not ask for the expiry date. Migration `20261231160000_invitation_expiry_date` adds the column `invitationExpiryDate`.
- No new table. The page uses `invitationStatusId`, `invitationFileKey`, `invitationExpiryDate` and `invitationEntryDate` of `CollegeApplication`, so the application, travel batches and student portal agree. Request Sent is the code `APPLIED`; `UNDER_PROCESSING` and `ON_HOLD` are also shown as Request Sent, and `REJECTED` as Pending with a note.
- Unlike the application drawer, this page does not need the status `ADMISSION_LETTER_RECEIVED`.
- A status change is all or nothing, and is refused when a student changed since the list was loaded.
- Leaving Received deletes the letter and both dates, so that a letter saved for the wrong student disappears from their portal. A new file replaces the earlier one.
- A file that fits nobody, or more than one student, is left for the admin to choose. Students who already have a letter are not offered in the bulk upload.
- One file is one student's letter. A single PDF with many letters must be split first.
- The student and counsellor are notified. Audit actions: `invitation.status_changed`, `invitation.dates_changed`.

## 5. Files and tests
- API: `apps/api/src/modules/invitations/*`, `apps/api/src/config/swagger-invitations.ts`
- Web: `apps/web/src/features/invitations/*`, `apps/web/src/app/invitations`
- Test: `invitations.integration.test.ts`
