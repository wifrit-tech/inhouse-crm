# Consultancy fees
**Status:** Built, not live yet | **Last updated:** 2027-01-01 | **Owner area:** Accounts Department

## 1. What it does
Tracks the consultancy fee of every student whose registration fee is complete. The pages are under the sidebar heading "Accounts – Consultancy". Accounts users have the same links in their portal.

| Page | Address | Status |
|---|---|---|
| Student Consultancy List | `/consultancy/students` | Built |
| Consultancy Fees Receivable, with Manage Ledgers | `/consultancy/receivables` | Built |
| Cons Fee (Fee Collection) | `/consultancy/receivables/collect/<student ID>` | Built |
| Statement, with receipt and reversal | `/consultancy/receivables/statement/<student ID>` | Built |
| Student Receipts | `/consultancy/receipts` | Built |
| Refunds | `/consultancy/refunds` | Built |
| Cancelled Students | `/consultancy/cancelled` | Built |

The Student Consultancy List shows students whose registration fee is complete, including cancelled ones. Students who already had a total fee or a consultancy payment stay listed. It has filters with Apply and Reset, search, four cards, sorting, pages, column choice, and Excel, CSV and PDF export. Staff add or change the total fee and write remarks from it.

Fees Receivable shows active students whose total fee was added, with what they paid and still owe. It has the same filters, tools and table, with Paid or Dues as its status. The info icon beside a name opens the student and fee details. The calendar button opens the Statement.

Cons Fee opens the Fee Collection screen of one student. It shows the photo, names, admission number (the Student ID), country, colleges and fee totals, and records money that was already received: date and time, amount, mode, ledger (the account it came into), who took the payment, a narration, up to 5 files, and the details of the mode. The CRM also saves who made the entry. "Rest Amount Concession" writes off whatever is still due after the payment. After saving, it shows the receipt number, the new dues and the files. It does not collect online payments. "Last Statement View" opens the Statement in a new tab, so nothing typed is lost.

The Statement shows the student's details and photo, every line of the fee history, and the totals. Money received is in Dr, reversals are in Cr, and Balance is the money received so far, including the registration fee. Print opens the receipt of a received payment. Reverse corrects a wrong payment or concession.

Cancelled Students lists everyone cancelled after registration, the latest first: cancel date, reason, cancelled by, total fee, amount paid, concession and dues at cancellation. It has the same filters, tools and table, with "Paid Something" or "Nothing Paid" as its status. The calendar button opens the Statement. Students are cancelled and restored on the Students page.

Student Receipts lists every receipt that a student sent for money paid without the payment gateway, also the old Remaining Fee receipts, pending ones first. Check opens the file beside the student's totals and other payments, to verify or reject it.

Refunds lists active students who paid more than the ₹20,000 registration fee, with the extra amount, what is due now and what will be due after a refund. The Organization Admin decides: Refund or Keep/Adjust. Accounts then records it. It is also in the Accounts portal menu.

Manage Ledgers is a popup on Fees Receivable. The Admin, or someone with its permission, adds, edits, deactivates and activates ledgers there.

## 2. Who can use it
INTERNAL workspaces only. An Organization Admin always has full access. Nobody else has any until an Admin ticks the permissions in the employee's Access popup.

| Permission | Allows |
|---|---|
| `consultancy:students` | Opens the Student Consultancy List |
| `consultancy:receivables` | Opens Fees Receivable |
| `consultancy:edit-fee` | Add or change the total fee |
| `consultancy:remarks` | Read and write remarks |
| `consultancy:export` | Export, on all three lists |
| `consultancy:collect` | Open the Cons Fee screen and add payments |
| `consultancy:concession` | Also give the rest as a concession there |
| `consultancy:manage-ledgers` | Manage Ledgers |
| `consultancy:statement` | Open the Statement, print receipts and open the files of a payment |
| `consultancy:reverse` | Also reverse a payment or concession there |
| `consultancy:cancelled` | Opens Cancelled Students. With `consultancy:statement` also the Statement, receipts and files of cancelled students, but of no active student |
| `consultancy:verify-receipts` | Opens Student Receipts, and verifies or rejects there. `payments:verify` (Accounts) allows the same |
| `payments:write` | Opens Refunds, and records there what the Organization Admin decided. Accounts has it |

- Every action also needs the page permission.
- Permissions do not decide who may cancel a paid student: only the Organization Admin can. See section 4.
- The Organization Admin opens Student Receipts but cannot decide there, as in [Payment verification](payment-verification.md).
- In Refunds only the Organization Admin decides, and the Organization Admin cannot record. The API checks both.
- Counsellors see and change only students whose lead is assigned to them. So does anyone whose permission does not cover the whole organization. Other students are reported as not found.
- Admission staff are always refused, even when the permissions are ticked for them.

## 3. Endpoints
All paths start with `/api/organization/consultancy`. The `/receivables`, `/export/receivables`, `/ledgers`, `/payment-form`, `/entries` and `/payments` paths need `consultancy:receivables`. The `/cancelled` and `/export/cancelled` paths need `consultancy:cancelled`. The `/receipts` paths need `consultancy:verify-receipts` or `payments:verify`. The `/refunds` paths need `payments:write`. The statement, photo and payment file open with either of these two. `/reference-data` needs any page permission, and all others need `consultancy:students`. `module-access.integration.test.ts` has the full table and checks it.

| Method | Path | Permission besides the page | CSRF | Purpose |
|---|---|---|---|---|
| GET | `/students` | | No | List with filters, sorting and pages |
| GET | `/students/summary` | | No | The four cards, for the same filters |
| GET | `/reference-data` | | No | Filter options |
| GET | `/receivables` | | No | Fees Receivable, with filters, sorting and pages |
| GET | `/receivables/summary` | | No | Its three cards, for the same filters |
| GET | `/cancelled` | | No | Cancelled Students, with filters, sorting and pages |
| GET | `/cancelled/summary` | | No | Its three cards, for the same filters |
| GET | `/receipts` | | No | Student Receipts, with `status`, `search` and pages |
| GET | `/receipts/summary` | | No | Number and amount of pending, verified and rejected receipts |
| GET | `/receipts/:paymentId` | | No | One receipt with the student's totals and other payments |
| GET | `/receipts/:paymentId/file` | | No | The file of the receipt |
| PATCH | `/receipts/:paymentId` | Not the Organization Admin | Yes | `decision`: `VERIFIED` (with `amountPaid`, `utr`, `moneyArrived`), `REJECTED` (with `reason`) or `RECORDED` |
| GET | `/refunds` | | No | Refunds, with `status`, `search` and pages |
| GET | `/refunds/summary` | | No | Number and amount in each status |
| GET | `/refunds/students/:studentId` | | No | One student's extra amount, payments and decisions |
| GET | `/refunds/students/:studentId/payments/:paymentId/file` | | No | Proof of a registration payment |
| PUT | `/refunds/students/:studentId/decision` | Organization Admin only | Yes | `decision` (`REFUND` or `KEEP`), `remark`, `amount`, `currentDecisionId`, `confirmed` |
| POST | `/refunds/:refundId/paid` | Not the Organization Admin | Yes | Multipart: `amount`, `paidOn`, `utr`, `note`, `file` |
| POST | `/refunds/:refundId/kept` | Not the Organization Admin | Yes | `note` |
| GET | `/refunds/:refundId/file` | | No | Proof of a refund |
| GET | `/export/students`, `/export/receivables`, `/export/cancelled` | Export | No | File with all matching rows, up to 5000 |
| GET | `/students/:studentId/fee` | Edit Fee | No | Total, registration fee, received, concession and dues |
| PUT | `/students/:studentId/fee` | Edit Fee | Yes | Add or change the total fee |
| GET | `/students/:studentId/remarks` | Remarks | No | Latest 100 remarks |
| POST | `/students/:studentId/remarks` | Remarks | Yes | Add a remark |
| GET | `/ledgers` | Manage Ledgers | No | Every ledger with its number of payments |
| POST | `/ledgers` | Manage Ledgers | Yes | Add a ledger |
| PATCH | `/ledgers/:ledgerId` | Manage Ledgers | Yes | Edit, deactivate or activate a ledger |
| GET | `/students/:studentId/payment-form` | Collect Fee | No | Everything the Cons Fee screen shows |
| GET | `/students/:studentId/photo` | Collect Fee, or View Statement and Receipt | No | The student's photo |
| PATCH | `/students/:studentId/payments/:entryId/cheque` | Collect Fee | Yes | Mark a pending cheque as cleared or bounced |
| POST | `/students/:studentId/payments` | Collect Fee, and Give Concession for a concession | Yes | Save a payment (multipart form) |
| GET | `/students/:studentId/payments/:entryId/files/:index` | View Statement and Receipt | No | A file of a payment |
| GET | `/students/:studentId/statement` | View Statement and Receipt | No | Student details, totals and every line with its balance |
| POST | `/students/:studentId/entries/:entryId/reversal` | View Statement and Receipt, and Reverse Entry | Yes | Reverse a payment or concession, with a reason |

## 4. Business rules
- A student has one status: Cancelled if the registration is cancelled, otherwise Added when a total fee exists, otherwise Pending. The last three cards therefore add up to Total Students.
- The registration fee is part of the total consultancy fee. Verified registration payments are read from `Payment` and never copied, so they cannot be counted twice. Dues = total fee − registration fee − consultancy fee received − concession.
- The total fee must be above zero and cannot be less than what is already received or given as concession. The fee of a cancelled registration cannot be changed.
- A double click saves once (`requestId`). If someone else changed the fee after the form was opened, the save is refused (`currentTotalFee`).
- Every fee change adds a line to `ConsultancyEntry` and an audit log entry. Remarks are audited without their text.
- There is no Scholarship or Student Type.
- Registration dates are filtered as whole days in India.

Fees Receivable:
- Paid = verified registration payments + consultancy fee received. A student is Paid when nothing is due, also when a concession covered the rest; the concession is then shown under Paid, and has its own column in exports.
- Dues are never shown below zero. If a registration payment is verified after everything was settled, Paid is simply higher than the total.
- First Payment Date is the earliest of the registration payment and the consultancy payments that were not reversed. A registration payment without a payment date uses the day it was entered.
- 1st and 2nd College are the student's active applications in order of preference.
- The cards follow every filter except Status. The rupees under Paid are the money received from all listed students, not only from those who paid in full.

Details per payment mode (`payment-input.ts`; a field of another mode is refused):

| Mode | Details | File |
|---|---|---|
| Cash | None besides the common ones | Optional |
| UPI | UTR | Screenshot required |
| Bank Transfer | UTR or reference, sender's name | Receipt required |
| Card | Card type, last 4 digits, approval number | Slip required |
| Cheque | Number, date, bank | Photo required |

- The modes and their names come from Settings > Dropdowns (`modes` in the reply of `/payment-form`). An added mode works like one of these five and needs the same details and file. The form sends the built-in `mode` and beside it `modeOption`, saved in `ConsultancyEntry.modeOptionId`. A switched-off mode, or one of another kind, is refused with `409 MODE_NOT_ACTIVE`. Old payments keep the name of theirs on the Statement (`modeName`), the receipt and the student's Payments page.
- A full card number or CVV is never saved. There is no field for them, and text that looks like a card number is refused.
- A cheque starts as Pending and lowers the dues only when someone with Collect Fee marks it Cleared on the Statement. Bounced changes no amount. Pending cheques are reserved: payment plus pending cheques cannot be above the dues.
- The same cheque (number and bank, or number for the same student) and the same card approval (number and last 4 digits) are refused, as is a used UTR. Reversing an entry, or a bounced cheque, frees them.
- A concession cannot be given together with a cheque. A student cannot be cancelled while a cheque is pending.
- The student, the counsellor and Accounts are notified when a payment is saved, a cheque is decided, or an entry is reversed.
- The total fee can be added only after the registration fee is complete. Existing fees can still be changed.
- Entries from before 2026-12-30 have no such details and stay valid. Old cheques count as cleared.

Cons Fee:
- The payment, the concession, the receipt number, the totals and the audit entries are saved in one transaction while the student is locked (`lockStudentPayments`). Receipt numbers run from `CF-000001` without gaps.
- A payment must be above zero and not above the dues. The date and time cannot be in the future. Spaces are removed from it, and capitals do not matter when comparing.
- The form sends the dues it showed. If they changed meanwhile, for example because a second payment was saved at the same moment, the save is refused and the screen shows the new dues. A double click saves once (`requestId`).
- A UTR already used for a consultancy payment or a pending or verified registration payment is refused. Accounts cannot approve a registration payment with a UTR used here. Both sides take the lock in `utr.ts` first.
- No payment can be added when the registration is cancelled, no total fee was added, nothing is due, a registration payment is open or waiting for review, pending cheques cover the rest, or an older payment link is open. The screen says which.
- Files are PDF, JPG or PNG of up to 200 KB each (`MAX_FILE_BYTES` in `upload.ts`, and the form). Registration proofs keep their own 2 MB limit, and files saved before this limit still open. They are checked by content and stored privately in Cloudinary. They are sent only through the API after checking the permission and the student, and their storage location never leaves it. Files of a payment that was not saved are removed again.

Statement:
- Lines are sorted by payment date, then by the time they were entered. A reversal is dated today.
- Fee changes and concessions have their own lines. Their amount is under the name, not in Dr or Cr, and they do not change the Balance.
- Verified registration payments are read from `Payment` and shown as "Registration Fee". One paid online shows "Razorpay" and its payment ID. The others show the UTR, and no ledger because none was recorded. Trans No is the UTR or payment ID.
- The proof of a registration payment opens only for someone who also has `payments:read` or `payments:verify`.
- When more than the total was received, Dues is shown as "Excess Received".
- The receipt has no bank account number and no narration, because it goes to the student. The receipt of a reversed payment says that it is reversed.

Reversal:
- Only a payment or a concession can be reversed, once, with a reason that is shown on the statement. Total fee changes are corrected with Edit Fee. A registration payment cannot be reversed.
- The entry stays with its receipt number and files, a reversal line is added, and the amount is due again. The UTR can be used again. The receipt number cannot.
- A concession given together with a payment stays when that payment is reversed. The popup says so.
- A double click saves once (`requestId`). If two people reverse the same entry, the second is told that it is already reversed.
- Nothing can be reversed while the registration is cancelled. The audit log does not contain the reason.

Cancelled Students:
- A student counts as paid when a registration payment is verified or a consultancy payment was not reversed. Only the Organization Admin can cancel such a student, on the Students page, with a reason. The first attempt is refused with the amount paid (`CONFIRM_PAID_CANCELLATION`), and the popup asks to confirm it. Others may cancel only a student who has paid nothing.
- Cancelling changes no payment and refunds nothing. It closes the student's login and hides the student from Admissions and Batches, as before. The audit log records the amount paid, the concession and the dues.
- While cancelled, no payment, payment link, fee change or reversal is possible, so the amounts shown are those at cancellation. The one exception is a registration proof sent before the cancellation: if Accounts approves it afterwards, that money counts here and on the Statement too.
- The dues are empty when no total fee was added.
- After a restore, the student is back on Fees Receivable with the same amounts.

Ledgers:
- Name and bank account together must be unique, ignoring capitals. Ledgers are never deleted.
- An inactive ledger cannot be chosen for a new payment and stays on old ones. Editing a ledger also changes what old payments show, and the popup says so.
- Changes are audited without the bank account.

Rules enforced by the database:
- Two active payments in one organization cannot have the same UTR, even when sent at the same moment. Reversing a payment sets `reversedAt`, which frees its UTR for the corrected entry.
- Entries are never deleted, and the app can change only `reversedAt` and the three cheque status columns. An entry can be reversed once.
- Every payment needs a mode, a ledger and the details of its mode. Two active entries cannot have the same cheque or card approval. A payment can have up to 5 files.

Rules that stay in force:
- No bank account is written in the code or a migration.
- Razorpay stays configured by environment settings only, and its payment flow is unchanged.

Student Receipts:
- Verifying a receipt makes it one verified registration payment. The student portal, the Statement and Fees Receivable all read that payment, so it counts once.
- A decision is final and is made once. A second click or a second person gets `PAYMENT_ALREADY_REVIEWED`. Who decided and when is kept and shown.
- A UTR that is already on another verified registration payment or an active consultancy payment is refused. A different received amount needs a remark.
- Above the ₹20,000 registration fee staff must tick "I checked the bank statement and this money arrived" and write a remark (`CONFIRM_ABOVE_FEE`), because the receipt may show money that is already counted. The tick is kept in the audit log.
- When Accounts already recorded the same UTR and amount for the student, the receipt can only be closed as already recorded, or rejected. Closing adds no money. Such a row stays `REMAINING` and `VERIFIED`, which no total reads.
- The receipt of a student with a cancelled registration can be rejected but not verified here.
- Accounts and everybody with the permission who may see the student are notified of each new receipt. If nobody but Accounts can check it, the Organization Admin is told.

Refunds:
- The extra amount is verified registration money above ₹20,000, less what was refunded or kept. It is calculated each time, so nobody adds a student to the list. Cancelled students are left out, because their fees are frozen.

| Status | Meaning |
|---|---|
| Pending decision | The Organization Admin has not decided |
| Approved for refund | Accounts must pay it and record it |
| Refunded | Recorded with date, amount, UTR, proof and note |
| Kept/Adjusted | The money stays in the full fee. "Accounts note pending" until Accounts adds its note |

- A decision needs a remark. For Refund the Admin first sees what is due now and after the refund, and confirms (`CONFIRM_REFUND`). The decision can be changed until Accounts records it, and the earlier one stays in the history.
- A decision moves no money, and the app never sends any. Accounts pays the refund and then records it. A recorded refund cannot be changed.
- A refund cannot be above the approved amount or the extra amount at that moment (`ABOVE_EXTRA_AMOUNT`). After a part refund the rest is Pending decision again.
- Extra money that arrives after a decision is shown separately and needs its own decision.
- The original payment is never changed. The refund is its own line on the Statement, in Cr, and is taken off the registration money everywhere, so the dues go up by the same amount. Keep/Adjust changes no total.
- The UTR of a refund cannot be the UTR of any payment or other refund, and cannot be used for a payment later.
- A double click saves once. If somebody else acted first, the popup reloads (`DECISION_CHANGED`, `EXTRA_CHANGED`, `ALREADY_RECORDED`).
- The student sees the status, and the date, UTR and proof of a refund. Remarks, notes and names are only for staff.

### Columns of the lists
Settings > Layouts sets which columns Student Consultancy List, Fees Receivable, Student Receipts, Refunds and Cancelled Students show for everybody, and in which order. The Columns menu of a page still works on top of it, for one person. The three exports leave out the columns that were hidden there. Custom fields are in no list and no export here. See [Layouts](layouts.md).

### Custom fields
The payment form also shows the fields of Settings > Custom Fields. They are saved with the payment and shown on the Statement, also after the field was deleted, and never on the printed receipt. Reversing a payment and changing a cheque status never depend on them. See [Custom fields](custom-fields.md).

The same page can rename the form's own fields and hide Fee Name and Rest Amount Concession. The Statement and the receipt keep the original names. While the concession is hidden nobody can give one (`409 CONCESSION_HIDDEN`), and earlier concessions stay.

## 5. Database
Migration `20261229210000_consultancy` adds `ConsultancyAccount`, `ConsultancyLedger`, `ConsultancyEntry`, `ConsultancyRemark` and `ConsultancyReceiptCounter`, an index on `Student` (organization and registration date), and the Organization Admin's permissions in INTERNAL workspaces. All five tables have forced RLS. No existing row changes.

Migration `20261230200000_consultancy_payment_details` adds the payment details and the cheque status to `ConsultancyEntry`. On 2026-12-30 it was applied to the same two local databases, not to the live one. It needs `20261230180000_registration_payment_accounts` first.

On 2026-12-29 the first one was applied to local `crm_permissions_test` (with grants for `test`) and local `crm_dev`. It is **not** on the live database. Apply it there before deploying the code. Without it, approving registration payments and cancelling registrations would fail too, because both now read these tables.

Migration `20261231150000_student_receipts_permission` gives the Organization Admin of INTERNAL workspaces `consultancy:verify-receipts`, to give it to employees. It changes no table and no existing grant. On 2026-12-31 it was applied to the same two local databases, not to the live one.

Migration `20261231210000_student_refunds` adds `StudentRefund` with forced RLS. It holds decisions, not the extra amount. The app may add rows and fill in the record, but not change a decision or delete a row. The database refuses a refund above the decided amount, two open decisions for a student and a repeated refund UTR. On 2026-12-31 it was applied to local `crm_permissions_test` (with grants for `test`) and `crm_dev`, not to the live one. It gives `crm_app` its access itself, so the live database needs no separate grant. Apply it before deploying the code, because every fee total reads this table.

## 6. Files involved
- Refunds: `consultancy/refunds.ts` and `refund-routes.ts`, `readSettledExtra` in `payments/registration-fee.ts` (what is refunded and kept), and in the web app `RefundsList.tsx`, `RefundCaseModal.tsx` and `refunds.ts`
- Student Receipts: `consultancy/student-receipts.ts` and `receipt-routes.ts`, `payments/receipt-notices.ts` (who is notified), `verifyPayment` in `payments/service.ts` (saves the decision), and in the web app `StudentReceiptsList.tsx`, `ReceiptReviewModal.tsx` and `receipts.ts`
- `apps/api/src/modules/consultancy/`: `access.ts` (who may do what), `filters.ts`, `student-list.ts`, `receivable-list.ts`, `cancelled-list.ts`, `fees.ts` (totals, fee changes, remarks), `payments.ts` (Cons Fee), `payment-input.ts` (details per mode), `cheques.ts`, `notices.ts` (notifications), `statement.ts`, `reversal.ts`, `ledgers.ts`, `utr.ts`, `upload.ts`, `photo.ts`, `export.ts`, `routes.ts`, `payment-routes.ts`
- `verifyPayment` in `payments/service.ts` (UTR check) and `student/registration-cancellation.ts` (who may cancel). The cancel popup is in `apps/web/src/app/students/page.tsx`
- `apps/api/src/config/swagger-consultancy.ts`
- `apps/web/src/features/consultancy/` and the pages in `apps/web/src/app/consultancy/`. The three lists share `useConsultancyList.ts`, `StudentFilters.tsx`, `StatusCards.tsx` and `columns.tsx`. The Cons Fee screen is `ConsFeeScreen.tsx` with `PaymentForm.tsx`, and `LedgersModal.tsx` is Manage Ledgers. The Statement is `StatementScreen.tsx` with `ReverseModal.tsx`, `ChequeModal.tsx` and `receipt.ts`
- `CONSULTANCY_PERMISSIONS` in `packages/shared/src/roles.ts`
- Shared with Batches: filter helpers in `batches/filters.ts`, `buildExport`, and `BatchTableToolbar`. Shared with the Lead Report: `printTable`, which prints the receipt

## 7. Speed
Measured on 2026-12-29 with 10,000 made-up students in the local test database, without network or browser time. The list picks its page first and then loads details only for those rows; keep it that way.

Student Consultancy List:

| Request | Median | Slowest |
|---|---|---|
| First page | 104 ms | 415 ms |
| Last page | 106 ms | 109 ms |
| Sorted by college | 393 ms | 429 ms |
| Name search | 212 ms | 214 ms |
| Country, college and status together | 502 ms | 551 ms |
| Cards | 30 ms | 36 ms |

Fees Receivable, with 9,000 of those students listed and 30,000 payments:

| Request | Median | Slowest |
|---|---|---|
| First page | 192 ms | 650 ms |
| Last page | 199 ms | 202 ms |
| Status Dues | 332 ms | 365 ms |
| Sorted by 1st college | 461 ms | 470 ms |
| Name search | 251 ms | 274 ms |
| Country, college and status together | 457 ms | 512 ms |
| A counsellor's own students | 34 ms | 39 ms |
| Cards | 65 ms | 82 ms |

Cancelled Students, with 1,000 of those students cancelled:

| Request | Median | Slowest |
|---|---|---|
| First page | 115 ms | 123 ms |
| Last page | 118 ms | 127 ms |
| Sorted by country | 325 ms | 369 ms |
| Name search | 116 ms | 142 ms |
| Country, college and status together | 523 ms | 554 ms |
| Cards | 38 ms | 42 ms |

The other two lists were measured again with it: first pages 100 and 183 ms, and the slowest filter took 628 ms.

A Statement with 301 lines takes 49 ms (slowest 107 ms).

An Excel export of 4,000 to 5,000 rows takes about 1 second on both pages.

Right after thousands of fee rows are inserted at once, lists can take over 5 seconds until PostgreSQL refreshes its statistics, usually within a minute. Fees are added one at a time in normal use. After a bulk load, run `ANALYZE`.

## 8. How to test
API tests are `students`, `receivables`, `cancelled` (with the totals of all pages compared), `module-access` (every route with every permission), `ledgers`, `collect`, `upload`, `payment-details`, `statement` and `utr-constraint` (`.integration.test.ts`) in the module folder. All but the last share `consultancy-test-setup.ts`.

By hand, as an Organization Admin:
1. Open Student Consultancy List. Check that the last three cards add up to the first, and that clicking a card filters the list.
2. Choose filters. Nothing changes until Apply Filter. Reset clears them.
3. Click Add Fee on a student with a verified registration payment. The registration fee is shown and lowers the dues. Try a total below it: it is refused.
4. Add a remark and check your name and the time.
5. Export with some columns hidden.
6. Tick only Consultancy: Student List for an Accounts employee: they see the list without Add Fee, remarks or Export. Do the same for a counsellor: they see only their own students.
7. Open Fees Receivable. A student appears there once their total fee is added, and leaves it when the registration is cancelled. Check that Paid plus any concession plus Dues equals Total Fees, and compare with the info icon.
8. Click the Paid and Dues cards, filter, sort by Dues and export.
9. On Fees Receivable, open Manage Ledgers. Add a ledger, edit it, deactivate it and activate it again.
10. Click Cons Fee on a student with dues. Save a payment with a file: a receipt number appears, the dues go down, and View file opens it.
11. Try an amount above the dues, a UTR used before, and a future date: each is refused.
12. Open the same student in two tabs and save a payment in both. The second is refused and shows the new dues.
13. Pay part and tick Rest Amount Concession: nothing is due any more, and the list shows Paid.
14. Give an Accounts employee Fees Receivable and Collect Fee only: the concession box is missing. As a counsellor, open the Cons Fee address of another counsellor's student: it is not found.
15. On Cons Fee, choose a file larger than 200 KB: "Each file must be 200 KB or smaller" is shown and the file is not added.
16. Open the Statement with the calendar button. Check that the last Balance equals the money received, and that Balance plus Concession plus Dues equals the total.
17. Click Print on a payment and check the receipt. Open its files with the eye buttons.
18. Reverse a payment. Without a reason it is refused. Afterwards the payment is marked as reversed, a line in Cr is added, and the amount is due again on Fees Receivable. Save a new payment with the same UTR: it is accepted.
19. Reverse a concession: the dues go up and the Balance stays.
20. Give an employee Fees Receivable and View Statement and Receipt only: there is no Reverse button. As a counsellor, open the Statement address of another counsellor's student: it is not found.
21. As a counsellor, try to cancel a student who has paid: it is refused. As the Organization Admin, open Students, choose the student, Cancel Registration, write a reason and confirm: the popup shows the amount paid and asks again.
22. Open Cancelled Students. Check the date, reason, name and amounts, and that Amount Paid plus Concession plus Dues equals the Total Fee. The student is gone from Fees Receivable, and Cons Fee on their address says that the registration is cancelled.
23. Open the Statement there and print a receipt. There is no Reverse button.
24. Give an employee Cancelled Students and View Statement and Receipt only: they open cancelled students, and not the statement address of an active one.
25. Restore the student on the Students page: they are back on Fees Receivable with the same amounts.
26. Save a payment in each mode. Leave out a detail or the file: it is refused.
27. Save a cheque: the dues stay. Mark it Cleared on the Statement: the dues go down. Do the same with Bounced: they stay.

28. As a student, send a receipt on the Payments page. As an employee with only Verify Student Receipts, open Student Receipts from the notification and verify it: the student sees Verified, and the amount is on the Statement and in Fees Receivable once. Reject another one with a reason: the student sees the reason and can send the amount again.
29. Verify a receipt that goes above ₹20,000: it is refused until the box is ticked and a remark is written.
30. Open Student Receipts as the Organization Admin: there are no decision buttons. As a counsellor with the permission: only own students are listed.
31. As the Organization Admin, open Refunds and choose a student with an extra amount. Choose Refund and write a remark: the popup shows what is due now and after the refund before it saves. As Accounts, record it with date, amount, UTR, proof and note. The Statement has a refund line, and Fees Receivable and the student's Payments page show the same dues.
32. Choose Keep/Adjust for another student: the dues stay. Accounts adds a note.
33. Try a refund above the extra amount, and the UTR of the original payment: both are refused.

## 9. Change history
- 2027-01-01: Columns of the five lists from Settings > Layouts. Migration `20270101180000_page_layouts`.
- 2027-01-01: Added custom fields to the payment form and the Statement. Migration `20270101100000_custom_fields`.
- 2027-01-01: The payment form's own fields can be renamed, and two of them hidden. Migration `20270101140000_built_in_field_settings`.
- 2026-12-31: Added payment modes from Settings > Dropdowns, and lists show the current name of a lead source. No migration.
- 2026-12-31: Added Refunds.
- 2026-12-31: Added Student Receipts and its permission.
- 2026-12-30: Added the details per payment mode, the cheque status and notifications. The list starts after the registration fee is complete.
- 2026-12-29: Added the tables, permissions and the Student Consultancy List.
- 2026-12-29: Added Fees Receivable. No migration.
- 2026-12-29: Added Manage Ledgers and the Cons Fee screen. No migration.
- 2026-12-29: Payment files are limited to 200 KB each. Added the Statement, receipts and reversal. No migration.
- 2026-12-29: Added Cancelled Students. The Organization Admin can cancel a student who has paid. No migration.
