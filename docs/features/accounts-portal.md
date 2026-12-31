# Accounts portal
**Status:** In progress | **Last updated:** 2026-12-30 | **Owner area:** Accounts Department

## 1. What it does
Gives Accounts staff their own workspace at `/accounts-portal` with a Dashboard, a Payments & Verification Queue, Payment Attempts and Receiving Accounts. Student Fee Profiles is shown in the menu as "Coming soon" and has no page.

## 2. Who can use it
Users with the `ACCOUNTS` role in an `INTERNAL` workspace. Other roles are redirected to `/`; signed-out users go to `/login`. Login, including after MFA, opens the portal for Accounts users. Organization administrators keep the view-only `/payments` page.

## 3. Endpoints
Payment Attempts and Receiving Accounts need `payments:write` and are described in [Registration payment](registration-payment.md). The other pages use `/api/organization/payments`, `/api/organization/payments/:paymentId/proof` and `/api/organization/payments/:paymentId/verify`. See [Payment verification](payment-verification.md).

## 4. Business rules
- Both pages read one shared payment list (`PaymentsProvider`). Cards, tab counts and recent activity are calculated from it, and it reloads when a page opens, after each decision, and as described in [Live refresh](live-refresh.md).
- The list is not paginated, so counts and totals cover every registration payment in the organization.
- Online payments show View Details instead of a review button and count towards Total Amount Collected.
- The header has the shared notification bell.
- Rows with no submitted proof (pending, with a zero amount or no proof) are excluded.
- Total Amount Collected is the sum of verified received amounts. `REMAINING` stage payments are not returned by the API and are not included.
- Submitted shows `submittedAt`: the latest proof upload time, or the payment date, or the row creation date for older records.
- If payments cannot be loaded, the cards show a dash instead of zero.
- The sidebar shows the signed-in organization's name; it is not hardcoded.

## 5. Files involved
- `apps/web/src/app/accounts-portal/` (layout, shell, Dashboard, Payments)
- `apps/web/src/features/payments/PaymentsProvider.tsx`
- `apps/web/src/features/payments/VerifyPaymentModal.tsx` (shared with `/payments`)
- `apps/web/src/app/login/page.tsx`

## 6. Security notes
The page check is for navigation only; the API authorizes every request. No migration, role grant or RLS change.

## 7. How to test
Sign in as an Accounts user. Check that the cards match the tab counts, then approve one payment and reject another, and confirm the table, tabs and Dashboard change without a page refresh. Sign in as another role and confirm `/accounts-portal` redirects.

## 8. Not built yet
Student Fee Profiles (installments and due dates) needs new tables and a separately approved plan.

## 9. Change history
- 2026-12-30: Added Payment Attempts and Receiving Accounts.
- 2026-12-26: Added the portal with Dashboard and Payments.
- 2026-12-26: Added online payments and the notification bell.
- 2026-12-27: Added View Details, the proof viewer and live refresh.
- 2026-12-28: The sidebar links to the shared `/batches` pages when an Admin has granted batch permissions.
- 2026-12-29: The sidebar links to the [Consultancy](consultancy.md) pages when an Admin has granted consultancy permissions.
