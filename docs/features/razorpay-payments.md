# Razorpay payment links
**Status:** Closed for new links | **Last updated:** 2027-01-02 | **Owner area:** Counsellors, Accounts and Admission

> Since 2026-12-30 no new links are created. Students pay inside the portal; see [Registration payment](registration-payment.md). Links that are still open can be paid, checked and cancelled as described here, and old payments stay. `POST /api/organization/students/:studentId/payment-links` answers 410 `PAYMENT_LINKS_CLOSED`.

## 1. What it does
The assigned counsellor creates a Razorpay Payment Link for a student's registration fee, for any amount from ₹1. When Razorpay confirms the payment, the registration is completed, the student's applications go to Admission, and the counsellor, Accounts and Admission are notified. Accounts does not review online payments.

## 2. Who can use it
Only the counsellor assigned to the student, with effective `students:write`, in an INTERNAL workspace. Organization administrators can see the link but cannot create, check or cancel it. Students see their own active link in the student portal. Agent Students have no assigned counsellor, so they cannot get links.

## 3. Endpoints
| Method | Path | Auth | CSRF | Purpose |
|---|---|---|---|---|
| POST | `/api/organization/students/:studentId/payment-links` | Assigned counsellor, `students:write` | Yes | Closed, answers 410 |
| POST | `/api/organization/students/:studentId/payment-links/:linkId/cancel` | Same | Yes | Cancel an active link |
| POST | `/api/organization/students/:studentId/payment-links/:linkId/check` | Same | Yes | Ask Razorpay for the current status |
| POST | `/api/student/me/payment-link/check` | Student session, INTERNAL workspace | Yes | Check the student's own latest link after they return from Razorpay |
| POST | `/api/webhooks/razorpay` | Razorpay signature | Exempt (exact path) | Receive link events |

`GET /api/organization/students/:id` also returns `paymentLink` and `registrationPaid`. `GET /api/student/me` also returns the active `paymentLink`.

## 4. Request / Response examples
Create takes `{ "amount": 15000 }`. The three staff routes return `{ id, stage, amount, status, shortUrl, expiresAt, createdAt }`. `shortUrl` is null unless the link is `ACTIVE`. The student check returns the same shape and reads nothing from the request. It allows 12 checks a minute per student.

## 5. Business rules & edge cases
- The amount is chosen per student. `Student.registrationFee` and `remainingFee` are not read. Razorpay's own maximum for the account applies.
- Partial payments are off. Links expire after 7 days. Razorpay receives the student's name, but no phone or email, and sends no messages.
- One open link (`CREATING` or `ACTIVE`) is allowed per student and stage, enforced by a partial unique index.
- A link is refused if the registration is cancelled or paid, or a proof is waiting for review. While a link is open, registration proof upload and registration cancellation are refused.
- `syncPaymentLink` is the only code that settles a link. The webhook, Check status, the returning student, cancel and the 10-minute background check all call it. It reads the link from Razorpay, so webhook contents are never trusted for amounts.
- Under a per-student lock it checks the link ID, currency, amount, amount paid and status. One transaction then saves the payment, audit entries, handoff and notifications. Repeated events change nothing.
- The Razorpay payment ID is stored as the payment's `utr`, so the verified-UTR unique index also blocks duplicates.
- A mismatch, or money on a closed link or cancelled registration, sets the link to `REVIEW`, creates no payment and alerts Accounts. Any refund is made in the Razorpay dashboard.
- Money on an open link counts also when the registration fee was paid meanwhile. The part above ₹20,000 then waits in [Refunds](consultancy.md).
- Pay online opens in the same tab. After paying, Razorpay sends the student to `FRONTEND_URL/student-portal?payment=return`. The portal shows "Confirming payment" and checks up to 4 times in about 16 seconds. After that the webhook or background check confirms it. The result Razorpay adds to the address is ignored.
- Links created before 2026-12-27 have no return address. Someone who pays without being signed in reaches the login page; the payment is still confirmed.
- `payment.authorized`, `payment.captured`, `payment.failed` and `order.paid` belong to payments inside the portal. Every other event is acknowledged and ignored.
- A registration is complete only when the whole ₹20,000 is verified, also when the money came through a link.
- Accounts and the Organization Admin read the method and bank reference through `GET /api/organization/payments/:paymentId/online-details`. Students have their own route with fewer fields; see [Student portal](student-portal.md).
- If a student pays before choosing a college, the handoff runs when they save their choice.

## 6. Error cases
| Code | Meaning | What to do |
|---|---|---|
| `PAYMENT_LINK_ACTIVE` | A link is already open | Use it, or cancel it first |
| `PAYMENT_PROOF_UNDER_REVIEW` | A proof is waiting for Accounts | Ask Accounts to review it |
| `REGISTRATION_ALREADY_PAID` | The fee is verified | Nothing to do |
| `PAYMENT_LINK_REJECTED` | Razorpay refused the request | Read the message, for example an amount above the account maximum |
| `PAYMENT_SERVICE_UNAVAILABLE` | Razorpay did not answer | Try again in a minute |
| `ONLINE_PAYMENTS_UNAVAILABLE` | Razorpay settings are missing | Add the settings and restart the API |

## 7. Files involved
- `apps/api/src/modules/payments/`: `link-service.ts`, `razorpay-client.ts`, `razorpay-webhook.ts`, `link-worker.ts`, `service.ts`
- `apps/api/src/modules/student/`: `routes.ts`, `staff-routes.ts`, `service.ts`, `registration-cancellation.ts`
- `apps/api/src/modules/integrations/routes.ts`, `apps/api/src/lib/tokens.ts`, `apps/api/src/index.ts`
- `apps/web/src/features/payments/PaymentLinkPanel.tsx`, `OnlinePaymentStatus.tsx`, `apps/web/src/app/students/page.tsx`, `apps/web/src/app/student-portal/page.tsx`

## 8. Data / DB tables
Migration `20261226180000_razorpay_payment_links` adds `PaymentLink` with forced RLS. It changes no existing rows. Online payments are normal `Payment` rows with an empty `proofFileKey`; they have no `PaymentVerification` row, because no employee made a decision.

## 9. Security notes
- Settings are `RAZORPAY_KEY_ID`, `RAZORPAY_KEY_SECRET` and `RAZORPAY_WEBHOOK_SECRET` in `apps/api/.env`. The API refuses to start if only some are set, or if a live key is used outside production.
- The webhook signature is checked against the raw body before anything is parsed. Logs contain codes and internal IDs only.

## 10. How to test
1. In Razorpay Test Mode, add `<public URL>/api/webhooks/razorpay` with `payment_link.paid`, `payment_link.expired`, `payment_link.cancelled`, `payment.authorized`, `payment.captured`, `payment.failed` and `order.paid`. Test Mode allows 30 links.
2. Use a link created before 2026-12-30, and pay it with a test method.
3. Confirm the student shows as paid, Accounts lists the payment as "Paid online", and the application is assigned.
4. Without a webhook, use Check Status or wait up to 10 minutes.
5. As the student, pay a new link with Pay online. Confirm the same tab returns to the portal, shows "Confirming payment" and then "Payment received". Open `/student-portal?payment=return` without paying and confirm no payment is recorded.

The local test login needs access to new tables: after applying this migration to `crm_permissions_test`, grant it on `PaymentLink`.

## 11. Change history
- 2027-01-02: Students can open the details of their own online payments.
- 2026-12-31: Money on an open link is recorded also when the fee is already paid.
- 2026-12-30: Closed the creation of links.
- 2026-12-27: Students return to the portal after paying, in the same tab, and the portal confirms the payment. No migration.
- 2026-12-26: Added payment links, webhook, status check and background check.
