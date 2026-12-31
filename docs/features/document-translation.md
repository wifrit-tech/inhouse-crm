# Document Translation
**Status:** In progress | **Last updated:** 2026-12-31 | **Owner area:** Admissions

## 1. What it does
Tracks which students' documents were sent to a translator and which translations came back. It is step 7 of the student journey, after payment and admission.

| Page | Address | Shows |
|---|---|---|
| Overview | `/translations/overview` | Totals, colleges with the most pending, work per translator, recent activity |
| Send to Translation | `/translations/send` | Totals, filters, export and the student list. Send on a pending student opens a form with translator and remarks; View sets Applied or Received for every student. For a pending student it also asks for the translator, and Received saves both steps |

## 2. Who can use it
The Organization Admin of an INTERNAL workspace only, whatever permissions others hold. Routes use the existing `applications:manage` permission plus an admin check, so no role grant changed. Students never see translation details and get no notification.

## 3. Endpoints
All paths start with `/api/organization/translations`. POST requests need CSRF.

| Method | Path | Purpose |
|---|---|---|
| GET | `/` | List with filters, sorting and pages |
| GET | `/summary` | Overview totals, colleges, translators, activity |
| GET | `/reference-data` | Names for the filters |
| GET | `/export` | Excel, CSV or PDF of every matching row (up to 5000) |
| POST | `/apply` | `{ applicationIds, translatorId, remarks? }`: send up to 100 students |
| POST | `/receive` | `{ applicationIds }`: mark up to 100 as received |
| GET | `/:applicationId` | Student, documents and history |
| POST | `/:applicationId/undo` | `{ from }`: undo the last step |

Documents open through the existing `/api/organization/admissions/applications/:id/documents/:documentId/file`.

## 4. Business rules
- One row per student, for their 1st college: the active application with the lowest preference.
- Eligible: registration not cancelled and the registration fee complete (`Student.registrationCompletedAt`). A student already sent stays on the list.
- Pending Apply has no `DocumentTranslation` row. Apply creates one (`APPLIED`), receiving sets `RECEIVED`. Undo goes back one step; undoing Applied deletes the row, and the audit log keeps the history.
- The page changes one student at a time. Only the API can send several at once or undo Applied back to Pending.
- A bulk action saves every selected student or none. A student changed by someone else gives `409`.
- If the 1st college is withdrawn, the student is pending again for the next college.
- Start and End Date use the date of the current status in India time; for pending students, the registration date.
- Translators are lookup values of the category `translator`. Add them in the translator dropdown of the Send form or View, by typing a new name; rename or deactivate them in Org Hub, Lookups.
- Self and Other come from the college type, set on the [Colleges](colleges.md) page.

## 5. Files involved
`apps/api/src/modules/translations/`, `apps/api/src/config/swagger-translations.ts`, `apps/web/src/features/translations/`, `apps/web/src/app/translations/`. Filters, export and list helpers are shared with `modules/batches` and `features/batches`.

## 6. Data
`DocumentTranslation` with forced RLS and same-organization foreign keys. Migration `20261231100000_document_translation`. Audit actions: `translation.applied`, `translation.received`, `translation.undone`.

## 7. How to test
`translations.test.ts` needs no database. `translations.integration.test.ts` needs the migration in `crm_permissions_test`, and covers wrong roles, another organization, races, undo, filters and export.

## 8. Change history
- 2026-12-31: Replaced the checkboxes and the Apply bar with a Send button per pending student and an Applied/Received switch in the View panel. No API change.
- 2026-12-31: Added.
