# Student documents
**Status:** In progress | **Last updated:** 2026-12-31 | **Owner area:** Student portal

## 1. What it does
Every uploaded student file is stored in Cloudinary as a private `authenticated` asset in development and production: student documents, payment proofs, admission letters, invitation and visa files, and flight tickets. Nothing new is saved on the API server's disk. Files saved there earlier still open until they are moved with the migration command below. Student portal documents have a 10 MB maximum, payment proofs 2 MB, and staff uploads 5 MB.

Files made on demand (registration letter PDF, lead export and import report CSVs) and uploaded CSVs are not stored anywhere.

## 2. Who can use it
The authenticated student can upload and view their own documents. Student staff access is limited to an organization administrator, the counsellor assigned to that student, or a Lead Manager with `students:read` (`students:write` to review or upload an admission letter). Every request is scoped to the authenticated organization.

In INTERNAL workspaces, staff with `documents:read` also reach these files through the Documents module, limited to their own students or branches. See [Documents](documents.md). `documents:manage` opens both the upload in the table below and Verify in that module.

## 3. Endpoints
| Method | Path | Auth | CSRF | Purpose |
|---|---|---|---|---|
| POST | `/api/student/me/documents` | Student session | Yes | Upload a document (10 MB max) |
| POST | `/api/organization/students/:studentId/documents` | Organization admin | Yes | Upload a document for a student: `file` and `docTypeId` (10 MB max) |
| GET | `/api/student/me/documents/:id/file` | Student session | No | Preview own image or PDF inline |
| GET | `/api/organization/students/:studentId/documents/:documentId/file` | Staff session | No | Preview a document within staff scope; `?download=1` downloads it, also DOC and DOCX |
| POST | `/api/crm/leads/students/document` | Staff session with `documents:manage` | Yes | Validate a same-student local source key, then save the student document to Cloudinary |

## 4. Request / Response examples
Upload multipart form data with a `file` field (and existing document fields). The student route uses Multer memory storage and streams the validated in-memory bytes to Cloudinary; it does not write a student upload to the local upload directory. A supported upload returns the existing success envelope. A file over 10 MB returns HTTP 413; a signature that does not match its supported extension returns HTTP 415. `POST /api/crm/leads/students/document` retains its `fileKey` request contract; the backend accepts only a safe local file under that organization and student's documents directory, validates it, and stores the resulting document privately in Cloudinary.

## 5. Business rules & edge cases
- Exact student-upload allowlist: PDF (`.pdf`), JPEG (`.jpg`), PNG (`.png`), legacy Microsoft Word (`.doc`), and Office Open XML Word (`.docx`). Server checks file signatures and extension agreement; browser checks only improve feedback.
- Student document size limit is 10 MB (10,485,760 bytes). Payment proofs are limited to 2 MB, and staff uploads (admission letters, invitation, visa and ticket files) to 5 MB. All staff uploads use the same allowlist and signature check.
- App previews are available only for PDF, JPG, and PNG. DOC/DOCX display “This document cannot be previewed in the app.” No conversion or external viewer is used.
- Preview response MIME type comes from the verified file signature and includes `Content-Disposition: inline`, `X-Content-Type-Options: nosniff`, and `Cache-Control: private, no-store`.
- A student can upload a new version of any document type at any stage, including after approval. The new version starts as `UPLOADED`; earlier versions and files are kept.
- The Organization Admin of an INTERNAL workspace can upload every active document type for a student from the Students page, with the rules of the student portal. It is saved as a new `UPLOADED` version that the student sees in the portal, and is written to the audit log. Admission letters keep their own upload, and a cancelled registration is refused. Counsellors and Lead Managers cannot use it.
- Under the document list on the Students page, the admin can build a ZIP of the newest version of each document. The browser fetches the files one by one through the staff file route and builds the ZIP itself, so the server stores nothing. Files that cannot be opened are left out and named in a message.
- The API makes every file over 200 KB smaller before it goes to Cloudinary, whatever screen it came from (`compress-file.ts`, with `sharp` and `pdf-lib`). JPG and PNG are limited to 2400 pixels a side and saved at quality 80; photos inside a PDF are treated the same way, and its text is not touched. DOC, DOCX, digitally signed PDFs, protected PDFs and files that do not get smaller are stored as they came. `sizeBytes` is the stored size. The original of a compressed file is not kept.
- Legacy files are not rewritten or removed. Preview serving does not apply the new upload size limit, so existing files over 10 MB remain available.
- New student-uploaded documents use the API-only `CLOUDINARY_CLOUD_NAME`, `CLOUDINARY_API_KEY`, `CLOUDINARY_API_SECRET`, and `CLOUDINARY_FOLDER` settings. The API validates this configuration before listening and fails startup with a clear message if it is missing or invalid. Use separate Cloudinary credentials and a separate folder prefix per deployment (for example `crm/dev` and `crm/prod`); there is never a local-storage fallback. Do not configure these values in the web app. `.env.example` already contains placeholders for all four settings.
- Cloudinary assets use `type: authenticated`; JPG/PNG use resource type `image`, and PDF/DOC/DOCX use `raw`. Generated public IDs include the configured folder, organization, student, and document IDs; they never include the original filename. The database records provider, Cloudinary public ID, resource type, format, size, and checksum, or the local file key for legacy/local records. A database constraint ensures each provider has its required location fields.
- Preview requires an authenticated student or authorized same-organization staff member. Counsellors must be assigned to the student; organization admins can access students in their organization. Every preview request checks this before reading a local file or contacting Cloudinary.
- Cloudinary preview URLs are signed for about five minutes and fetched only by the API with a timeout; the signed URL is not returned to the browser. The API verifies the file signature and serves only images/PDF inline with `X-Content-Type-Options: nosniff` and `Cache-Control: private, no-store`. DOC/DOCX show the in-app unsupported message; no conversion or third-party viewer is used.
- File columns that hold one text value (`Payment.proofFileKey`, `PaymentProof.storageKey`, `CollegeApplication.letterFileKey`/`invitationFileKey`/`visaFileKey`, `Student.ticketFileKey`/`photoFileKey`) store new files as `cloudinary:<image|raw>:<format>:<public ID>`. Any other value is an older local path. Staff admission letters keep this value in `StudentDocument.fileKey` as well as the Cloudinary columns, because an application finds its letter by that value.
- Uploads run outside database transactions. The request is checked before the upload and again when saving; if saving fails, the new Cloudinary file is removed.
- Existing local student files remain in place and are served from the database-recorded file key until they are moved. The migration never deletes a local file. Production local-file persistence could not be verified; retain persistent storage and backups for those legacy files. `.env` and `.env.*` remain ignored, and `**/uploads/` is ignored.
- The lead-import `fileKey` must be a relative key under `student/{organizationId}/{studentId}/documents/`. The backend rejects traversal, absolute paths, symlink escapes, cross-organization keys, unsupported signatures, and files over 10 MB.
- If a database write fails after a successful Cloudinary upload, the API attempts to destroy that asset. If cleanup fails, it logs only the public ID. Replaced documents remain as historical document records/assets under the existing version behavior; there is no document deletion endpoint in this change.

## 6. Error cases
| Code | Message | What to do |
|---|---|---|
| `FILE_TOO_LARGE` | Please reduce the file to 10 MB or less and upload it again. | Compress or resize the document and retry. |
| `INVALID_FILE_TYPE` | Upload a PDF, JPG, PNG, DOC, or DOCX file whose contents match its file type. | Select a supported, unmodified file. |
| `STORAGE_UPLOAD_FAILED` | The document could not be stored. Please try again. | Retry later or contact support if the problem continues. |
| `NOT_FOUND` | File not found. | Confirm that the document belongs to this student and that the account has access. |
| `STORAGE_NOT_CONFIGURED` | Student document storage is not configured. | Configure the four Cloudinary environment variables on the API server. |
| `INVALID_FILE_KEY` | The uploaded file does not belong to this student or could not be safely read. | Upload the source file into the current student's document directory and retry. |

## 7. Files involved
- `apps/api/src/modules/student/upload.ts`
- `apps/api/src/modules/student/cloudinary-storage.ts`
- `apps/api/src/modules/student/stored-file.ts` (stores, opens and removes one file)
- `apps/api/src/modules/student/local-file-migration.ts` and `migrate-local-files.ts` (moves older local files)
- `apps/api/src/modules/admissions/application-mutation-routes.ts`
- `apps/api/src/modules/payments/routes.ts`
- `apps/api/src/index.ts`
- `apps/api/src/modules/student/service.ts`
- `apps/api/src/modules/student/routes.ts`
- `apps/api/src/modules/student/staff-routes.ts`
- `apps/api/src/modules/student/student-access.ts`
- `apps/web/src/components/student-document-preview.tsx`
- Student and staff portal pages under `apps/web/src/app/`

## 8. Data / DB tables
Uses `StudentDocument` with `LOCAL`/`CLOUDINARY` storage provider metadata. Apply migration `20261217120000_student_document_cloudinary` before running the updated API; it preserves existing rows as `LOCAL` and does not move or delete files.

### Moving older local files
Run this on each computer or server that has served the API, because each one holds its own files.

1. Dry run: `npm run migrate:local-files --workspace=apps/api`. It uploads and changes nothing. For each organization it lists how many files are ready, and the record IDs whose file is missing or cannot be used.
2. Back up the database and the `uploads` folder.
3. Move one organization: `npm run migrate:local-files --workspace=apps/api -- --apply --organization=<id> --confirm-organization=<same id>`. Each file is uploaded, read back and compared before its records change, and the old and new values are written to `AuditLog`. It is safe to repeat.
4. Open some moved files in the app. Local files are kept; delete them only after checking.

The command uses the database chosen by `NODE_ENV`, like the API. Code from before 2026-12-27 cannot open files stored in the new format.

## 9. Security notes
- File paths are read from the tenant-scoped `StudentDocument` record, checked to remain within the local storage root, and checked after resolving symlinks. No static upload directory route is mounted.
- Student preview queries require matching organization, student, and document IDs. Staff preview queries require matching organization and student; counsellors must be assigned to that student. Organization administrators can access students in their organization.
- Preview files are rechecked by signature before sending. Only PDF/JPG/PNG are served.
- `.env` and `.env.*` remain ignored; upload directories are ignored as well.

## 10. How to test
1. In development, configure development-only Cloudinary credentials and `CLOUDINARY_FOLDER=crm/dev`, then restart the API. Upload a JPG, PNG, and PDF each at or below 10 MB through `POST /api/student/me/documents`; confirm each DB record uses `CLOUDINARY` metadata with `fileKey` null and no new student document appears in the local upload directory. Open **View** and confirm image/PDF preview works with inline, nosniff, and no-store headers.
2. Upload a DOC and DOCX at or below 10 MB. Confirm the files are stored privately and **View** shows the unsupported preview message.
3. Upload a supported file over 10 MB. Confirm the UI/server asks to reduce it and the server returns 413 if client validation is bypassed. Rename an executable to `.pdf`; confirm rejection based on signature.
4. Repeat preview after five minutes and confirm a newly authorized API request still works while any previous signed download URL has expired. Verify another student, another tenant, and an unassigned counsellor are denied; the assigned counsellor and organization admin are allowed.
5. For `POST /api/crm/leads/students/document`, test a matching current-organization/student file key, `../` traversal, an absolute path, a symlink escape, another organization's key, a spoofed signature, and a file over 10 MB.
6. Confirm a pre-existing LOCAL image/PDF over 10 MB still previews. Upload a payment proof, admission letter, invitation, visa and ticket file; confirm each opens and nothing new appears in the local upload directory.
7. Before production deployment, configure production-only credentials and a separate folder such as `crm/prod`; verify upload, inline preview, expiry, and denied access with real Cloudinary credentials. No production files were inspected, moved, or deleted; persistent-disk status is unknown.

## 11. Change history
- 2026-12-31: Student documents can be up to 10 MB, and stored files are compressed. New API packages `sharp` and `pdf-lib`. The upload no longer runs inside a database transaction.
- 2026-12-31: Added a ZIP download of a student's documents, and `?download=1` on the staff file route.
- 2026-12-31: The Organization Admin can upload documents for a student. No schema change.
- 2026-12-27: Payment proofs, admission letters, invitation, visa and ticket files are now stored privately in Cloudinary instead of on the API server. Admission letters uploaded from the Students page are now checked by file type. Added a migration command with a dry run for older local files. No schema change.
- 2026-12-26: Removed the rule that a document could be replaced only after rejection.
- 2026-12-17: Superseded new student-document local storage with private Cloudinary storage, retaining LOCAL legacy serving and unchanged payment-proof/admission-letter storage. Added Cloudinary metadata and migration, tenant-scoped inline preview, and safe conversion of the legacy lead-import fileKey path.
