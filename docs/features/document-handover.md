# Document Handover
**Status:** Built, not live yet | **Last updated:** 2027-01-02 | **Owner area:** CRM

## 1. What it does
Gives the original paper documents back to a student. The student and one parent sign on the screen, and both signatures are on a receipt that can be downloaded as a PDF. This is the only way to return a document: the [Hard Copy](hard-copies.md) page can only remove a mark that was made by mistake.

The page is under the sidebar heading "CRM" at `/document-handover`. Accounts users have the same link in their portal. Admission staff have the page at `/admission-portal/document-handover`.

| Tab | Shows |
|---|---|
| Documents With Us | Students with at least one document in the office, cancelled registrations too, with the received date, the number of documents, the rack and the button Give |
| Handover History | Every handover with its receipt number, documents, parent, employee and the button Receipt |

**Give** opens the student with the documents that are with us. When all of them are ticked, the button Signature appears. It opens the boxes for the student and for the father or mother. Unticking one document removes the button and both signatures.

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
| GET | `/` | Students with documents: `search`, `branchIds`, `rackIds`, `sort`, `order`, `page`, `pageSize` |
| GET | `/history` | Handovers: `search` (also the receipt number), `branchIds`, `from`, `to`, `page`, `pageSize` |
| GET | `/reference-data` | Branches and racks for the filters |
| GET | `/students/:studentId` | One student and the documents that are with us |
| POST | `/students/:studentId` | Save. A form with `requestId`, `receiptIds`, `parentName`, `parentRelation`, and the PNG files `studentSignature` and `parentSignature` |
| GET | `/:handoverId/receipt` | The signed receipt as a PDF |

## 4. Business rules & edge cases
- All documents that are with us are given back together. `receiptIds` must name exactly those, so nobody signs for a list that has changed.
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
- Afterwards the student is in Not Received on the Hard Copy page, with "Handed over on" and the date. Documents that come again start a new round, and the earlier handover stays in the history.
- The audit log has `hard_copy.handed_over` with the receipt number and the documents, without the parent's name.

## 5. Error cases
| Code | When | What to do |
|---|---|---|
| `SIGNATURE_REQUIRED`, `SIGNATURE_EMPTY`, `INVALID_SIGNATURE` | A signature is missing, too small or not readable | Clear it and sign again |
| `DOCUMENTS_CHANGED` | A document was received or removed in the meantime | Check the list and sign again |
| `ALREADY_HANDED_OVER` | Nothing is with us any more | See the Handover History |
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
1. Receive two documents of a student in Hard Copy, then open CRM > Document Handover and choose Give.
2. Tick one document: there is no Signature button. Tick both, press Signature and sign. Untick one: the signatures are gone.
3. Sign again with a finger on a phone, a stylus on a tablet and a mouse. Turn the phone while signing: the signature stays.
4. Submit and download the receipt. This also checks the hash against the real Cloudinary file.
5. Give a counsellor only "Document Handover: View": they see their own students and no Give button.

On a phone the page must be opened over HTTPS. Over plain HTTP with an IP address the browser refuses functions this form needs.
