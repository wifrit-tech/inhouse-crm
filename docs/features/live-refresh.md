# Live refresh
**Status:** In progress | **Last updated:** 2026-12-28 | **Owner area:** Web app

## 1. What it does
Open screens show changes made by other people without a page refresh. One shared hook, `useLiveData`, loads a screen's data again after the user's own action, when they return to the tab, and every 15 seconds while the tab is visible.

## 2. Where it is used
Student portal (Dashboard, Updates and its sidebar count, File Upload, Downloads), Accounts portal, Payments, Leads and the lead drawer, Follow-ups, Lead import jobs, Students and the student drawer, Admissions, Admission portal, Agents, Agent Students, the main dashboard and the notification bell.

Not used on Form Update, Org Hub, Security, Integrations and Platform Admin. They are forms or settings that rarely change.

## 3. Rules
- A hidden tab sends nothing. Returning to it refreshes once.
- A timed refresh is skipped while a request is still running. After an action, the screen waits for the running request and then reads again.
- Replies that arrive after a filter change, a newer request or closing the screen are ignored.
- Timed refreshes show no spinner or error message and never fill in form fields. The application drawer updates its displayed data but keeps what is being typed.
- Timed refreshes read only the CRM database. Razorpay is asked only by a user action, the return from payment, the webhook or the background check. A test in `payment-links.integration.test.ts` checks this.
- Server-sent events are not needed: 15 seconds is fast enough for every current screen.

## 4. Adding a screen
Pass a `useCallback` loader to `useLiveData(load, enabled)`. Check `run.isCurrent()` before saving a reply. Show the spinner only for `run.kind === "load"`, and skip messages and form fields for `"background"`. Call the returned function after a save.

## 5. Files involved
- `apps/web/src/lib/useLiveData.ts`

## 6. How to test
1. Open the same list in two browsers. Change a record in one; the other shows it within 15 seconds.
2. In the Network tab, switch to another tab for a minute: no requests are sent. Return: one refresh is sent.
3. Set the network to Slow 3G: requests for one list never overlap.
4. Type in the application drawer or a form and wait 20 seconds: the text, filters and scroll position stay.

The web app has no test script, so these are manual checks.

## 7. Change history
- 2026-12-27: Added the hook and connected the screens above. No API or database change.
