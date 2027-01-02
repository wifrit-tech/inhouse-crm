# Hard Copy
**Status:** Built, not live yet | **Last updated:** 2027-01-02 | **Owner area:** CRM

## 1. What it does
Records which paper documents of a registered student are in the office, since when, in which rack, and who received them. The documents are Passport, 10th Marksheet, 12th Marksheet, Aadhaar Card and Passport Size Photo.

The page is under the sidebar heading "CRM" at `/hard-copies`. Accounts users have the same link in their portal. Admission staff have the page at `/admission-portal/hard-copies`.

| Tab | Shows |
|---|---|
| Not Received | Students with at least one document missing, with the count (such as 3/5) and the missing names |
| Received | Students whose five documents are all with us |
| Report | All active students, with the date and receiver of each document, totals for each document, and the export. Its Status filter also has "Cancelled, documents with us" |

Actions > Received opens the student: ID, name and father's name (read only), the date, the rack, the five documents and the history. People without the right to receive have View Details instead, and so has everybody for cancelled students.

Documents go back to the student only in [Document Handover](document-handover.md), against signatures.

## 2. Who can use it
INTERNAL workspaces only. Access depends on permissions, never on the name of a role.

| To do this | Permissions |
|---|---|
| Open the page | `leads:read` and `hard-copies:read` |
| Receive, change the rack, remove a mark made by mistake | The two above and `hard-copies:manage` |
| Export | The two above and `hard-copies:export` |

At first only the Organization Admin has the `hard-copies` permissions, and gives them to others in Org Hub. Accounts and Admission staff usually need `leads:read` as well. A permission given to one person in Org Hub covers the whole organization (scope `ALL`).

Each person sees the students whose leads they see in the CRM:

| Person | Students |
|---|---|
| Counsellor | Those whose lead is assigned to them |
| Manager of an active branch | Those whose lead is in their branches |
| Everybody else, by the scope of their permissions | `ALL`: everybody. `TEAM`: leads of their team. `SELF`: their own leads |

When the scopes of `leads:read` and the `hard-copies` permission differ, both must allow the student. Students of an admission agent have no lead. Only people with scope `ALL` see them, and managers of the student's branch.

## 3. Endpoints
All are under `/api/organization/hard-copies`.

| Method | Path | Purpose |
|---|---|---|
| GET | `/` | List: `status` (`NOT_RECEIVED`, `RECEIVED`, `CANCELLED`), `search`, `branchIds`, `collegeIds`, `rackIds`, `documents`, `from`, `to`, `sort`, `order`, `page`, `pageSize`. `meta.counts` has the number of students for each status |
| GET | `/summary` | Received and not received for each document, with the same filters |
| GET | `/reference-data` | Branches, colleges and racks for the filters |
| GET | `/export` | The report as `xlsx`, `csv` or `pdf`, with the same filters and `columns` |
| GET | `/students/:studentId` | One student: documents, what blocks them, racks, history |
| POST | `/students/:studentId/receive` | `receivedOn`, `rackCollegeId`, `documents`. Without documents it only moves the papers to another rack |
| POST | `/students/:studentId/remove` | `document`, `reason`. Only for a mark made by mistake |

## 4. Business rules & edge cases
- A document can be received only when its soft copy is verified in Verification 1 and 2. Passport and Aadhaar Card need the front and the back. The popup names what is missing, and the API checks it again. If one chosen document is not allowed, none is saved.
- The registration must be complete and not cancelled.
- The date cannot be in the future, by the day in India.
- Each college is a rack. The rack must be a college the student selected, and is empty only when the student has none. All papers of a student lie in one rack: choosing another rack moves them all.
- When the student changes the college, the papers keep their rack and the list shows "Does not match the selected college" until somebody moves them.
- A mark can only be removed when it was a mistake, with a reason. The student goes back to Not Received, and the old mark stays in the history with both names.
- After a handover the student is in Not Received with "Handed over on" and the date, until a document comes in again. The history also shows documents returned before 2027-01-02, which have no signatures.
- In Not Received, the document filter finds students who miss one of the chosen documents. In the other tabs it finds students who handed one in. The date filter looks at the received date of that same document.
- Cancelled students are in neither tab. While we still have their papers they are in the Report under "Cancelled, documents with us", and the papers can only be given back in Document Handover.
- The audit log has `hard_copy.received`, `hard_copy.rack_changed` and `hard_copy.removed`, without the reason.

## 5. Error cases
| Code | When | What to do |
|---|---|---|
| `FORBIDDEN` | A permission is missing | Ask the Organization Admin |
| `VALIDATION_ERROR` | Future date, no reason, nothing chosen | Correct the field |
| `RACK_NOT_ALLOWED` | The rack is not a selected college | Choose one from the list |
| `SOFT_COPY_NOT_VERIFIED` | A soft copy is missing, pending or rejected | Finish it in Documents first |
| `ALREADY_RECEIVED`, `NOT_RECEIVED` | Somebody else saved first | The popup shows the current state; try again |
| `REGISTRATION_NOT_DONE`, `REGISTRATION_CANCELLED` | The student cannot hand in documents | Check the registration |
| `NOT_FOUND` | The student is not one of yours | Ask for the lead to be assigned |

## 6. Files involved
- `apps/api/src/modules/hard-copies/`, `apps/api/src/config/swagger-hard-copies.ts`
- `apps/api/src/modules/leads/visibility.ts` (who sees which lead, shared with the CRM)
- `apps/api/src/middleware/admission-role-boundary.ts` (a new route must be added there)
- `packages/shared/src/hard-copies.ts` (documents, the soft copies they need, labels)
- `apps/web/src/features/hard-copies/`, `apps/web/src/app/hard-copies/`, `apps/web/src/app/admission-portal/hard-copies/`, `apps/web/src/lib/nav-access.ts`
- `prisma/hard-copies.prisma`, `prisma/migrations/20270102120000_hard_copies/`

## 7. How to test
Run `hard-copies.integration.test.ts` and `hard-copies-access.integration.test.ts` as described in `CLAUDE.md`.

The migration does not know the role `test`, which exists only for the tests. On 2027-01-02 it was applied to `crm_permissions_test`, and this was run there once as `crm_migrator`. It is the access of `crm_app` plus `DELETE`, which the tests need to clean up. Never run it on the live database.

```sql
GRANT SELECT, INSERT, DELETE ON TABLE "HardCopyReceipt" TO test;
GRANT UPDATE ("rackCollegeId", "removedAt", "removedById", "removal", "removeReason") ON TABLE "HardCopyReceipt" TO test;
```

By hand:
1. As the admin, open CRM > Hard Copy and choose Actions > Received for a student whose soft copies are verified. Mark four documents: the student stays in Not Received with 4/5. Mark the fifth: the student moves to Received.
2. Remove one as a mistake, with a reason: the student is back in Not Received, and the history shows who and when.
3. Open a student with a document in Pending V2: its box is locked and says why.
4. Give a counsellor "Hard Copy: View". They see only their own students, and no boxes they can change.
