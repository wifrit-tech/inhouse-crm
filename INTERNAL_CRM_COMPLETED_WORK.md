# Internal CRM — Completed Work

**16 December 2026**

## Roles and permissions

- Added Counsellor, Accounts, Admission, Batch, and a separate Student role.
- Admins can set and save role permissions.

## Leads

- Added lead detail pages, counsellor assignment, and assignment history.
- Counsellors see leads assigned to them; leads they create are auto-assigned to them.
- Added calls and follow-ups without a call limit.

## Registration and login

- Added student registration for the assigned counsellor.
- Student login ID uses their email; each student has a short Registration ID.
- Added email and WhatsApp options for sending login details.
- First login requires a password change. Admin and staff login remain available.

## Student portal

- Added the student portal with profile, college preferences, documents, and a My Details form.
- Added country and college selection.

## Database and build

- Added student profile, document, and college fields.
- Added 13 document types and 3 document statuses.
- Migrations applied without resetting data.
- Build passed; 229 API tests passed.
