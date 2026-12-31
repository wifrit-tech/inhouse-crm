# Registration payment
**Status:** Built, not live yet | **Last updated:** 2026-12-31 | **Owner area:** Student portal and Accounts

## 1. What it does
After saving the registration form, a student pays the registration fee of ₹20,000 in the Payment section of the student portal, in one or more parts. Each part goes into Razorpay or into a bank or UPI account that Accounts has set up. The section shows what is paid, pending and remaining. Registration is complete when the full ₹20,000 is verified.

If a payment fails, the student can choose "Dobara try karein" (same account) or "Doosra account". An account that failed is not offered again as another account for that payment.

## 2. Who can use it
INTERNAL workspaces only.
- Students pay for themselves.
- Users with `payments:write` (Accounts by default) use two pages in the Accounts portal: Payment Attempts and Receiving Accounts.
- Users with `payments:verify` check bank and UPI payments, as in [Payment verification](payment-verification.md).
- Counsellors see paid, pending and remaining in the student details.

## 3. Endpoints
| Method | Path | Auth | CSRF | Purpose |
|---|---|---|---|---|
| GET | `/api/student/me/registration-payment` | Student session | No | Fee, attempts and bank details |
| POST | `/api/student/me/registration-payment` | Student session | Yes | Start a payment |
| POST | `.../:attemptId/retry` | Student session | Yes | `SAME` or `OTHER` account |
| POST | `.../:attemptId/fail` | Student session | Yes | Report a failure |
| POST | `.../:attemptId/check` | Student session | Yes | Read the result from Razorpay |
| POST | `.../:attemptId/proof` | Student session | Yes | UTR, date and receipt of a transfer |
| GET | `.../:attemptId/qr` | Student session | No | QR code of an open payment |
| GET | `/api/organization/payments/attempts` | `payments:write` | No | Every attempt, with filters and totals |
| GET, POST | `/api/organization/payments/accounts` | `payments:write` | POST | List and add accounts |
| PUT | `/api/organization/payments/accounts/order` | `payments:write` | Yes | Order of the accounts |
| PATCH | `/api/organization/payments/accounts/:accountId` | `payments:write` | Yes | Change, switch on or off |
| GET, PUT | `/api/organization/payments/accounts/:accountId/qr` | `payments:write` | PUT | QR code |

The student POST routes allow 12 requests a minute each student, and return the whole payment state. The webhook is `POST /api/webhooks/razorpay`; see [Razorpay](razorpay-payments.md).

## 4. Business rules
- `REGISTRATION_FEE` is ₹20,000. Money verified earlier counts. Paid plus pending can never be above it: the amount is checked on the server while the student is locked.
- Each account has a daily limit, counted by day in India. Open, waiting and verified payments of that day count. The accounts are locked while one is chosen, so two students cannot exceed the limit together.
- The first account in the order that is on and has room is used. Razorpay is off until Accounts sets a limit and switches it on.
- One payment can be open at a time. An older open payment link blocks new payments until it is paid or cancelled.

| Status | Meaning | Counts in the limits |
|---|---|---|
| `STARTED` | Being paid. Razorpay closes after 30 minutes, bank after 60 | Yes |
| `PROCESSING` | The bank has not confirmed yet. This is not a failure | Yes |
| `SUBMITTED` | The UTR and receipt wait for Accounts | Yes |
| `PAID` | Verified by Razorpay or Accounts | Yes |
| `FAILED` | Failed, reported by the student, or rejected by Accounts | No |
| `CLOSED` | Not finished in time | No |
| `REVIEW` | Money came that cannot be counted, for example a wrong amount or a cancelled registration. Accounts is alerted | Only in the account's daily limit |

- Online payments: the browser's result is never trusted. The webhook, the check route and the background check all read the order from Razorpay. The same event twice counts once.
- The bank has 12 minutes to confirm. Razorpay itself returns money that is confirmed later.
- Bank and UPI payments count only after Accounts verifies them. When Accounts rejects one, the student sees the reason. If money was deducted for a payment that was closed or reported as failed, the student can still send its UTR.
- `Student.registrationCompletedAt` marks a complete registration. The migration sets it for everyone who already had a verified registration payment, so they keep every step they had, also those who paid less than ₹20,000.
- Money paid without this section is sent as a receipt from the [Payments page](student-portal.md). It has no receiving account, so it does not count in an account's daily limit, but it does count in the student's ₹20,000. Pending Remaining Fee receipts from before 2026-12-31 count there too.
- Online money that arrives late, after the fee was paid another way, is recorded as received. The part above ₹20,000 waits in [Refunds](consultancy.md), and the Organization Admin is told.
- `paid` in `readRegistrationFee` is after refunds. `refunded` and `unsettled` (extra money without a finished decision) come from `StudentRefund`.

## 5. Error cases
| Code | Meaning |
|---|---|
| `FORM_NOT_SAVED` | The registration form is not saved |
| `PAYMENT_IN_PROGRESS`, `PAYMENT_PROCESSING` | Another payment is open, or the bank has not confirmed |
| `ABOVE_REGISTRATION_FEE` | More than what remains |
| `ACCOUNT_LIMIT_REACHED` | No account has room for this amount today |
| `NO_OTHER_ACCOUNT`, `PAYMENTS_UNAVAILABLE` | No other account, or none is switched on |
| `UTR_ALREADY_USED` | The UTR was sent before, also for a consultancy payment |

## 6. Files involved
- `apps/api/src/modules/payments/`: `registration-fee.ts` (the fee and its totals), `receiving-accounts.ts`, `attempt-service.ts`, `attempt-proof.ts`, `attempt-list.ts`, `razorpay-orders.ts`, `link-worker.ts`
- `apps/web/src/features/payments/registration/`: `RegistrationPayment.tsx` (student), `BankPayment.tsx`, `checkout.ts` (Razorpay's window), `PaymentAttempts.tsx`, `ReceivingAccounts.tsx`, `AccountModal.tsx`
- `apps/web/src/app/accounts-portal/attempts`, `apps/web/src/app/accounts-portal/accounts`
- `apps/api/src/config/swagger-payments.ts`

## 7. Data
Migration `20261230180000_registration_payment_accounts` adds `PaymentReceivingAccount` and `PaymentAttempt` with forced RLS, and `Student.registrationCompletedAt`. On 2026-12-30 it was applied to local `crm_permissions_test` and `crm_dev`, not to the live database. Apply it there before deploying the code.

## 8. How to test
1. As Accounts, open Receiving Accounts. Set a daily limit for Razorpay and switch it on. Add a bank account with a QR code and set the order.
2. As a student, save the registration form. The Payment section opens. Pay ₹5,000 with a Razorpay test method.
3. Let a test payment fail. Try both buttons.
4. Pay into the bank account, send a UTR and a receipt, reject it as Accounts, and send it again.
5. Try an amount above what remains, and a payment above the daily limit.
6. As Accounts, check that Payment Attempts lists all of them.

API tests: `payment-attempts.integration.test.ts` covers failure, retry, both limits with simultaneous payments, and a repeated webhook.

## 9. Change history
- 2026-12-31: Late online money above the fee is recorded instead of only flagged.
- 2026-12-31: Pending Remaining Fee receipts count in the student's limit, and the fee has `excess`.
- 2026-12-30: Added.
