# Documents (two-level verification of soft copies)
**Status:** Built, not live yet | **Last updated:** 2026-12-31 | **Owner area:** Admissions

## 1. What it does
Every document a student uploads is checked twice: first in Verification 1, then in Verification 2. The pages are under the sidebar heading "Documents", section "Verifying Document (Soft Copy)". Accounts users have the same links in their portal, and Admission staff have the same pages in theirs under `/admission-portal/documents/...`.

| Page | Address | Shows |
|---|---|---|
| Document Verification 1 and 2 | `/documents/verification/1`, `/2` | One row per student. Starts with Pending, the longest waiting first |
| View All | `/documents/verification/1/students/<student ID>`, `/2/...` | One student's documents in that level, one row each, with Preview, Approve and Reject |
| Verification 1 and 2 Report | `/documents/reports/verification/1`, `/2` | The same students and statuses, starting with All, with export |
| Document-wise Report | `/documents/reports/documents` | For each document type, the number of students in each status. A number opens its students |
| Student-wise Report | `/documents/reports/students` | Every active student with each document and the overall status |
| File Verify | `/documents/students/<student ID>` | One student's details, documents, history, and the decisions this person may make |

All lists and reports filter by course, batch, document type, status, date range, student and branch. The three kinds of report export to Excel, CSV and PDF. Dates are the upload day in Verification 1 and 2, and the registration day in the other lists.

Paper documents have their own sidebar heading, "Documents Hard Copy", see [Hard Copy](hard-copies.md). Visa / Apostille is not built. It waits for the owner's screenshots.

## 2. The flow
| Status | Meaning | Student can upload |
|---|---|---|
| Not Uploaded | No file yet | Yes |
| Pending V1 | Waiting in Verification 1 | No |
| Rejected at V1 | Rejected in Verification 1, with a reason | Yes (Re-upload) |
| Pending V2 | Approved in Verification 1, waiting in Verification 2 | No |
| Rejected at V2 | Rejected in Verification 2, with a reason | Yes (Re-upload) |
| Verified | Approved twice | No |

- The order is the same for required, optional and other documents. The server refuses a decision of Verification 2 on anything that is not Pending V2.
- Each document moves on its own, without waiting for the student's other documents.
- A re-uploaded file always starts again in Verification 1. The old file, its decisions and its reasons stay in the history.
- Admission letters uploaded by staff are not verified and are not shown here.

Overall status, from the required documents only:
- **Document Verification Done:** all are Verified.
- **Second Verification Not Done:** at least one is pending or rejected in Verification 2.
- **First Verification Not Done:** everything else, such as a missing document.

### Students in Verification 1 and 2
Each student has one row, worked out from all their current documents in that level. A re-uploaded file replaces the old one in the same row. "3 of 8 reviewed" counts uploaded documents, not the required ones. Verification 2 counts only documents that passed Verification 1.

| Status | When |
|---|---|
| Pending | No document is reviewed yet |
| Approved | All are approved. In Verification 2, every required document must also have passed Verification 1 |
| Rejected | All are rejected |
| Partially Updated | Any other mix |
| Awaiting Verification 1 | Verification 2 only: all are approved there, but a required document is missing, or pending or rejected in Verification 1. The row shows how many are approved |

The buttons above the list count students, and one student can be under several:
- **Pending, Rejected:** at least one such document. **Approved, Awaiting Verification 1:** students with that status. **All:** every student once.
- A button, a document type and the dates must fit the same document. Pending with Passport shows only students whose passport is pending, and Approved with Passport those whose passport is approved. The status and the numbers still cover all documents.
- Without a document type, Approved and Awaiting Verification 1 need only one document within the dates.

Uploaded is the oldest upload that is waiting. When nothing waits it is the newest upload, and the student comes after those who wait. Who decided, when and why is on View All (under Columns) and in File Verify, not in the lists or exports.

## 3. Document types
The required types are listed only in `packages/shared/src/document-steps.ts`: 10th Marksheet, 12th Marksheet, Aadhaar Front, Aadhaar Back, Passport Size Photo, Passport Front, Passport Back, Photo for Passport. After a change, rebuild and restart both apps.

The **HIV Report** is optional and restricted. Without `documents:view-hiv` a person sees no trace of it: not the file, status, reason, history, counts, export or alerts, here or on the Students and Admission screens. Verifying one, or uploading one for a student, needs the permission too. Two people can therefore see a different status for the same student. Its remarks are left out of the audit log. Students always see their own.

## 4. Who can use it
INTERNAL workspaces only. Permissions decide who gets in, not the name of the role. The Organization Admin has all of them and can give any single one to any employee in Org Hub.

| Permission | Allows |
|---|---|
| `documents:verify-1` | Verification 1: see its documents, open the files and history, approve and reject. Works on its own |
| `documents:verify-2` | The same for Verification 2. Alone, it shows only documents that passed Verification 1. Awaiting Verification 1 tells them that something is missing or waiting there, but not what |
| `documents:read` | The reports and File Verify, without decisions. View All needs the permission of its level |
| `documents:export` | Export, together with `documents:read` |
| `documents:view-hiv` | HIV Reports, inside the pages the person can already open |
| `documents:manage` | Only the upload for a student, `POST /api/crm/leads/students/document`. It no longer verifies |

One person may hold both verifications and decide both levels of the same document.

| Person | Students they see |
|---|---|
| Organization Admin | All |
| Counsellor, or anyone whose permission covers only their own records | Those whose lead is assigned to them |
| Everybody else, Admission staff too | Those of the branches they manage or are linked to. Without a branch the list is empty |

## 5. Endpoints
All are under `/api/organization/documents`. A PATCH needs CSRF. "Any" means `documents:read`, `documents:verify-1` or `documents:verify-2`.

| Method | Path | Needs | Purpose |
|---|---|---|---|
| GET | `/reference-data` | Any | Branches, courses, batches and types for the filters |
| GET | `/verification/1`, `/verification/2` | `verify-1`, `verify-2` | The students of a level, and the number of students for each button |
| GET | `/verification/1/students/:studentId`, `/verification/2/students/:studentId` | `verify-1`, `verify-2` | View All: one student's status and documents in the level |
| PATCH | `/verification/1/:documentId`, `/verification/2/:documentId` | `verify-1`, `verify-2` | `{ "decision": "APPROVED" }` or `{ "decision": "REJECTED", "remarks": "Not clear" }` |
| GET | `/reports/verification/1`, `/reports/verification/2` | `read` | The report of a level |
| GET | `/reports/documents` | `read` | Document-wise report |
| GET | `/students` | `read` | Student-wise report |
| GET | `/export/verification-1`, `/export/verification-2`, `/export/documents`, `/export/students` | `read` and `export` | The reports as a file: `format`, `columns`. Up to 5,000 rows |
| GET | `/students/:studentId` | Any | Details, documents and history, without any storage address |
| GET | `/students/:studentId/files/:documentId` | Any | The file. `?download=1` downloads it |

Filters: `search`, `branchIds`, `courses` (a JSON list, because a course name can contain a comma), `batchIds`, `typeIds`, `from`, `to`. The levels add `status` (PENDING, APPROVED, REJECTED, and AWAITING_V1 in Verification 2 only). The student lists add `overall` and `documentStatus`.

The review routes of the Students page and the Admission portal now answer 410, because one decision there would skip the second verification.

## 6. Notifications
| When | Who |
|---|---|
| A document waits for a level | Everyone who can verify that level and reaches the student, except the person who caused it. One unread alert per student and level |
| Rejected | The student, in Updates with level, reason and a Re-upload button. The assigned counsellor, in the bell |
| Approved in Verification 1, or verified | The student, in Updates |
| All required documents verified | The student, in Updates: "Document Verification Done" |

Notes written on an approval are for staff only.

## 7. Edge cases
- Two people deciding the same document, or two uploads at the same moment: the first counts, the other gets a 409.
- Only types that are switched on in the workspace count.
- Cancelled students are in no list or report.
- Every decision is written to `StudentDocumentEvent` and the audit log in one transaction. The app can add to the history but never change or delete it.
- DOC and DOCX can only be downloaded.

| Code | What to do |
|---|---|
| `DOCUMENT_LOCKED` (409, student) | The document is being checked or is verified. It can be uploaded again only if it is rejected |
| `FIRST_VERIFICATION_NEEDED` (409) | Approve it in Verification 1 first |
| `ALREADY_DECIDED` (409) | Refresh. Somebody else decided it |
| `DOCUMENT_REPLACED` (409) | Refresh and check the newer file |
| `DOCUMENT_REVIEW_MOVED` (410) | Use Verification 1 and 2 |

## 8. Data
Migration `20261231120000_two_level_document_verification` adds `StudentDocument.verification` and `replacedAt`, and the table `StudentDocumentEvent`. For INTERNAL workspaces it also:
- moves documents that were already approved to Pending V2, rejected ones to Rejected at V1, and all others to Pending V1
- gives the Organization Admin the three new permissions, and nobody else

Everyone who verified with `documents:manage` or on the older screens needs `documents:verify-1` or `documents:verify-2` afterwards. Apply the migration together with the code.

On a large database, run `ANALYZE "StudentDocument"; ANALYZE "StudentDocumentEvent";` right after the migration. Until PostgreSQL has fresh statistics, which it otherwise collects by itself within about a minute, the lists can take many seconds.

Speed of Verification 1 and 2, measured on 2026-12-31 on a developer's computer with 5,000 made-up students and about 48,000 files, for a page of 20 rows, five runs each: usually 0.15 to 0.7 s, at most 0.9 s. View All takes under 0.1 s. An export of all students takes about 1.3 s in Excel and 4.6 s in PDF (two runs).

The other reports, measured the same day with about 53,000 files, one run each: Student-wise 0.1 to 0.4 s, Document-wise 1.4 s.

## 9. Files involved
- `packages/shared/src/document-steps.ts`
- `apps/api/src/modules/documents/`, `apps/api/src/config/swagger-documents.ts`
- `apps/api/src/middleware/admission-role-boundary.ts` (a new route must be added there for Admission staff)
- `apps/api/src/modules/student/service.ts` and `updates.ts`, `apps/api/src/modules/leads/import-service.ts` (uploads and student messages)
- `apps/web/src/features/documents/`, `apps/web/src/app/documents/`, `apps/web/src/app/admission-portal/documents/`, `apps/web/src/app/student-portal/file-upload/`

## 10. How to test
Run `documents.integration.test.ts` as described in `CLAUDE.md`. By hand:
1. As a student, upload a document. File Upload shows Pending V1 and no upload button.
2. As the admin, open Document Verification 1 and approve it. It moves to Document Verification 2.
3. Reject it there with a reason. The student sees the reason in Updates and on File Upload, with a Re-upload button.
4. Upload again. The new file is back in Verification 1, and History on File Verify shows both versions.
5. Upload several documents for one student. Verification 1 shows one row, and View All has each document.
6. Give an employee only "Documents: Verification 1". They see that page and no reports or Verification 2.
