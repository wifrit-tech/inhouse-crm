# Document Handover
**Status:** Built, not live yet | **Last updated:** 2027-01-02 | **Owner area:** CRM

## 1. What it does
Gives the original paper documents back to a student. The student and one parent sign on the screen, and both signatures are on a receipt that can be downloaded as a PDF. This is the only way to return a document: the [Hard Copy](hard-copies.md) page can only remove a mark that was made by mistake.

The pages are in the sidebar under "Documents Hard Copy" > "Document Handover", for staff, Accounts and Admission. Admission staff have them under `/admission-portal`.

| Page | Address | Shows |
|---|---|---|
| Give Documents | `/document-handover/give` | Ready To Give: students whose Passport and 12th Marksheet are with us, and cancelled students with any document. The Status filter also has "Incomplete, Documents With Us" |
| Handover History | `/document-handover/history` | Every handover with its receipt number, documents, parent, employee and the button Receipt |

The four cards count all students and handovers this person sees, without filters: Ready To Give, Incomplete, Handed Over Today and Handed Over This Month with the total. Each card opens the list it counts.

**Give** opens the student with the documents that are with us. When the Passport and the 12th Marksheet are ticked, the button Signature appears. Optional documents are ticked only when they are given back too. The button opens the boxes for the student and for the father or mother. Any change of the ticks clears both signatures.

If an optional document is with us and not ticked, Submit first asks and names it, with the buttons Go Back and Continue Without It. After saving, the student is Complete either way.

## 2. Who can use it
INTERNAL workspaces only. Access depends on permissions, never on the name of a role.

| To do this | Permissions |
|---|---|
| Open the page, download receipts | `leads:read` and `document-handovers:read` |
| Give documents back | The two above and `document-handovers:manage` |

At first only the Organization Admin has the two new permissions. The permissions of the Hard Copy page open nothing here. Everybody sees the students whose leads they see in the CRM, by the same rule as Hard Copy. When a lead moves to another counsellor, its history and receipts move too.

## 3. Endpoints
All are under `/api/organization/document-handovers`. No route changes or deletes a handover.

| Method | Path | Purpose |
|---|---|---|
| GET | `/` | Students with documents: `status` (`READY`, which is the default, or `INCOMPLETE`), `search`, `branchIds`, `rackIds`, `sort`, `order`, `page`, `pageSize` |
| GET | `/stats` | The numbers of the cards, and the days in India they were counted for |
| GET | `/history` | Handovers: `search` (also the receipt number), `branchIds`, `from`, `to`, `page`, `pageSize` |
| GET | `/reference-data` | Branches and racks for the filters |
| GET | `/students/:studentId` | One student and the documents that are with us |
| POST | `/students/:studentId` | Save. A form with `requestId`, `receiptIds`, `parentName`, `parentRelation`, and the PNG files `studentSignature` and `parentSignature` |
| GET | `/:handoverId/receipt` | The signed receipt as a PDF |

## 4. Business rules & edge cases
- Ready To Give follows the rule of Received on the Hard Copy pages. Cancelled students are in it with any document, because their documents have to go back.
- An active student with only optional documents or one mandatory document is under Incomplete. The documents go back in the same way, against both signatures, and the popup names the missing mandatory ones. What is not ticked can be given back later. This was the owner's choice on 2027-01-02, so that no document is without a way back.
- "Today" and "This Month" are days in India, counted like the From and To filters of the history.
- Every mandatory document that is with us must be given back. Optional ones are free (`canHandOver`, used by the popup and the API). When only optional ones are with us, one is enough. `receiptIds` may only name documents that are with us now.
- **Complete:** one handover gave back both the Passport and the 12th Marksheet, and neither came in again. The student is then in no list or card of Give Documents, whatever optional document is still with us, and a second handover is refused. This is the owner's choice of 2027-01-02. It is worked out from the papers (`HANDOVER_COMPLETE`), not stored.
- An optional document that stayed with us is not on the receipt. It stays on record in Hard Copy, and the audit log has it under `stillWithUs`. It can only go back in Document Handover if a mandatory document comes in again.
- Both signatures, the relation (Father or Mother) and the parent's name in English letters are needed. The API reads the pictures and refuses an empty box or a dot.
- Both people sign under "I have received the original documents listed above." The receipt prints the same sentence.
- The date is today in India and is set by the API.
- The handover, the returned marks and the audit log are saved in one transaction. A lock on the student lets only one of two employees save. The second one is told that the documents were already handed over.
- Sending the same form again returns the first handover.
- The signatures go to the student's private Cloudinary folder, like the other files of the student. They are removed again when nothing was saved. Their location is never sent to the browser.
- The database keeps a SHA-256 hash of each signature file. The receipt is refused when a stored file no longer matches it.
- `crm_app` may only add and read handovers. A rule of the database also keeps the returned marks of a handover from being changed, and refuses a returned mark without one.
- The names on a receipt are those of the day of the handover.
- The font of the PDF has only Western letters. A name in another script is printed as "(name in another script, see the CRM)". On 2027-01-02 no name in local `crm_dev` needed this; the live database was not checked.
- Afterwards the student is in Not Received on the Hard Copy page, with Complete, "Handed over on" and the date. A Passport or 12th Marksheet that comes in again starts a new round, and the earlier handover stays in the history.
- The audit log has `hard_copy.handed_over` with the receipt number, the documents and those that stayed with us, without the parent's name.

## 5. Error cases
| Code | When | What to do |
|---|---|---|
| `SIGNATURE_REQUIRED`, `SIGNATURE_EMPTY`, `INVALID_SIGNATURE` | A signature is missing, too small or not readable | Clear it and sign again |
| `DOCUMENTS_CHANGED` | A ticked document was removed in the meantime | Check the list and sign again |
| `MANDATORY_NOT_CHOSEN` | The Passport or 12th Marksheet is with us but not ticked | Tick it and sign again |
| `ALREADY_HANDED_OVER` | The handover is complete, or nothing is with us any more | See the Handover History |
| `STORAGE_UPLOAD_FAILED` | Cloudinary did not answer. Nothing was saved | Submit again |
| `SIGNATURE_UNAVAILABLE` | Cloudinary did not answer for the receipt | Try again in a minute |
| `SIGNATURE_CHANGED` | A stored signature is not the one that was signed | Tell the Organization Admin |
| `NOT_FOUND`, `FORBIDDEN` | Not one of your students, or a permission is missing | Ask the Organization Admin |

## 6. Files involved
- `apps/api/src/modules/document-handovers/`, `apps/api/src/config/swagger-document-handovers.ts`
- `apps/api/src/modules/hard-copies/receive.ts` (`takeMarksAway` and `lockStudent`, shared with Hard Copy)
- `apps/api/src/middleware/admission-role-boundary.ts` (a new route must be added there)
- `packages/shared/src/hard-copies.ts` (relations, the sentence, the rule for names)
- `apps/web/src/features/document-handover/`, `apps/web/src/app/document-handover/`, `apps/web/src/app/admission-portal/document-handover/`, `apps/web/src/lib/nav-access.ts`
- `prisma/document-handovers.prisma`, `prisma/migrations/20270102180000_document_handovers/`

## 7. How to test
Run the tests in `document-handovers/` as described in `CLAUDE.md`. They keep the files in memory and never reach Cloudinary.

The migration does not know the role `test`. This was run once on `crm_permissions_test` as `crm_migrator`. Never run it on the live database.

```sql
GRANT SELECT, INSERT, DELETE ON TABLE "DocumentHandover" TO test;
GRANT UPDATE ("handoverId") ON TABLE "HardCopyReceipt" TO test;
```

By hand:
1. Receive the Passport, the 12th Marksheet and Aadhaar of a student in Hard Copy, then open Documents Hard Copy > Give Documents. The student is under Ready To Give. Choose Give.
2. Tick the Passport: there is no Signature button. Tick the 12th Marksheet too, press Signature and sign. Tick Aadhaar: the signatures are gone. Untick it.
3. Sign again with a finger on a phone, a stylus on a tablet and a mouse. Turn the phone while signing: the signature stays.
4. Submit: a message names Aadhaar. Continue, then download the receipt: it has two documents. The student is in neither list of Give Documents, and Hard Copy > Not Received shows Complete. This also checks the hash against the real Cloudinary file.
5. Give a counsellor only "Document Handover: View": they see their own students and no Give button.

On a phone the page must be opened over HTTPS. Over plain HTTP with an IP address the browser refuses functions this form needs.
