# Documents (verifying soft copies)
**Status:** Built, not live yet | **Last updated:** 2026-12-30 | **Owner area:** Admissions

## 1. What it does
Staff check the documents that students upload. The pages are under the sidebar heading "Documents", section "Verifying Document (Soft Copy)". Accounts users have the same links in their portal, and Admission staff have the same pages in theirs under `/admission-portal/documents/...`.

| Page | Address | Shows |
|---|---|---|
| Verifying Step 1 | `/documents/steps/step-1` | Every active student, with the documents of Step 1 |
| Verifying Step 2 | `/documents/steps/step-2` | Students whose Step 1 is completely verified, with the documents of Step 2 |
| All Student List | `/documents/students` | Every active student, with the documents of both steps |
| File Verify | `/documents/students/<student ID>` | One student's details and documents, with View, Download and Verify |
| Reports (Step Wise) | `/documents/reports/steps` | Students, Completed, Partial and Not Uploaded in each step, by branch or counsellor |
| Reports (Documents Wise) | `/documents/reports/documents` | Uploaded, Verified, Rejected and Not Uploaded for each document type |

The lists have branch and status filters, search, sorting, pages, column choice, and Excel, CSV and PDF export. Date is the registration date. File Verify opens in the same tab. Its Back button returns to the list with the same search, filters, sorting and page. After a page refresh or from a pasted link, Back opens the step's list, or All Student List, without filters.

Reports (Step Wise) has a card with a Completed / Partial / Not Uploaded bar and a table for each step. Reports (Documents Wise) has totals of the documents in the steps, and a table for each step and for the other documents. Check Pending means uploaded, but neither verified nor rejected yet.

Hard Copy and Visa / Apostille are not built. They wait for the owner's screenshots.

## 2. Who can use it
INTERNAL workspaces only. The permission decides who gets in, not the name of the role, so custom roles work too. Without `documents:read` the whole menu is hidden and the API refuses every route.

| Permission | Allows |
|---|---|
| `documents:read` | The menu, lists, reports, student page, View and Download |
| `documents:manage` | Verify and Reject |
| `documents:export` | Export. Only the Organization Admin has it at first |

`documents:manage` is an older permission. It **also lets the person upload a student document** through `POST /api/crm/leads/students/document`. Keep this in mind when giving it for verification.

| Person | Students they see |
|---|---|
| Organization Admin | All |
| Counsellor, or anyone whose permission covers only their own records | Those whose lead is assigned to them |
| Everybody else, Admission staff too | Those of the branches they manage or are linked to. Without a branch the list is empty |

## 3. Endpoints
All are under `/api/organization/documents`. A PATCH needs CSRF.

| Method | Path | Also needs | Purpose |
|---|---|---|---|
| GET | `/reference-data` | | Branches for the filter |
| GET | `/students` | | List: `step`, `search`, `branchIds`, `status`, `sort`, `order`, `page`, `pageSize` |
| GET | `/export/students` | `documents:export` | The same list as a file: `format`, `columns`. Up to 5,000 rows |
| GET | `/reports/steps` | | `branchIds`, `groupBy=branch` or `counsellor` |
| GET | `/reports/documents` | | `branchIds` |
| GET | `/students/:studentId` | | Student details and documents, without any storage address |
| GET | `/students/:studentId/files/:documentId` | | The file. `?download=1` downloads it |
| PATCH | `/students/:studentId/files/:documentId/review` | `documents:manage` | `{ "decision": "VERIFIED" }` or `{ "decision": "REJECTED", "remarks": "Not clear" }` |

## 4. Changing the steps
The steps are defined only in `packages/shared/src/document-steps.ts`. Move a type by moving its code, or add a step by adding an entry. The sidebar, lists, reports and API follow. Rebuild and restart both apps afterwards.

- Step 1: 10th Marksheet, 12th Marksheet, Aadhaar Front, Aadhaar Back, Passport Size Photo
- Step 2: Passport Front, Passport Back, Photo for Passport, HIV Report

## 5. Business rules & edge cases
- The newest file of a type counts. If a student uploads a new version after Step 1 was verified, the new file is unverified, so the student leaves Step 2 until it is checked.
- Only types that are switched on in the workspace count. Types in no step, such as the NEET Score Card, are shown on the student page under Other Documents and are not counted. Translations are not counted either.
- Counsellors' `VERIFIED` and Admission's `APPROVED` both count as verified.
- Completed: every document is verified. Partial: at least one file is uploaded. Not Uploaded: no file.
- The student portal does not mark the 12th Marksheet and the Passport Size Photo as required, but both are part of Step 1. A student without them never reaches Step 2.
- A rejection needs a reason, which the student sees in the portal. Remarks written while verifying are for staff only.
- The older review screens of counsellors and Admission staff are unchanged and save the same status, so the last decision counts.
- Only the newest file can be reviewed. If a newer one arrived meanwhile, the API answers 409.
- Every review writes a `document.reviewed` audit log entry in the same transaction.
- Cancelled students are not in the lists, reports or student page.
- Admission letters uploaded by staff are not shown here, so the rules of the Admission portal about them stay as they are.
- Files, the photo too, are loaded only when somebody presses View, Download or Show photo. DOC and DOCX can only be downloaded.

## 6. Error cases
| Code | Message | What to do |
|---|---|---|
| `FORBIDDEN` | You do not have permission to do this. | Ask the Organization Admin for the permission. |
| `NOT_FOUND` | This student or document was not found. | Refresh. The student may be cancelled or outside the person's branches. |
| `VALIDATION_ERROR` | Choose Verify or Reject. A rejection needs a reason. | Write the reason. |
| `DOCUMENT_REPLACED` | A newer file was uploaded for this document. | Refresh and check the new file. |
| `CONFIGURATION_ERROR` | Document statuses are not set up. | Switch on the VERIFIED and REJECTED statuses in the lookups. |

## 7. Speed
Measured on 2026-12-30 on a developer's computer with 5,000 made-up students and about 76,000 files, for a page of 20 rows (median): Step 1 and All Student List 70 ms, search 120 ms, Step 2 and the Completed and Partial filters 550 to 600 ms, Not Uploaded 400 ms, Reports 0.5 s (Step Wise) and 1.1 s (Documents Wise). No new index was needed.

## 8. Files involved
- `packages/shared/src/document-steps.ts`
- `apps/api/src/modules/documents/`, `apps/api/src/config/swagger-documents.ts`
- `apps/api/src/middleware/admission-role-boundary.ts` (a new route must be added there for Admission staff)
- `apps/web/src/features/documents/`, `apps/web/src/app/documents/`, `apps/web/src/app/admission-portal/documents/`
- `prisma/migrations/20261230120000_documents_export_permission/` (one role permission for the admin; no table changes)

## 9. How to test
Run `documents.integration.test.ts` as described in `CLAUDE.md`. By hand: sign in as the admin, open Verifying Step 1, press File Verify, verify all five documents, and check that the student appears in Step 2.
