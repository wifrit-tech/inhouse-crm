# In-app notifications
**Status:** In progress | **Last updated:** 2026-12-31 | **Owner area:** Shared workspace

## 1. What it does
Staff can open a notification bell to see their latest notifications and unread count, and mark an unread notification as read. The list and count refresh on page change and as described in [Live refresh](live-refresh.md).

## 2. Who can use it
Any staff account can access only notifications addressed to their user ID in the organization from their session. Student sessions are refused by the API, so the student portal has no bell.

## 3. Endpoints
| Method | Path | Auth | CSRF | Purpose |
|---|---|---|---|---|
| GET | `/api/notifications` | Tenant session | No | List latest 50 own notifications and unread count |
| PATCH | `/api/notifications/:notificationId/read` | Tenant session | Yes | Mark one own unread notification as read |

## 4. Request / Response examples
`GET` returns `{ notifications, unreadCount }`. Marking read takes no body and returns `{ id, read: true }`.

## 5. Business rules & edge cases
- Both list and update queries include the authenticated organization and user.
- Mark-as-read only updates rows where `readAt` is null; unavailable or other-user IDs return 404.
- One shared bell is used by the staff, Accounts and Admission screens. Selecting a notification marks it as read; it does not open a page. Some stored `link` values point to old paths and are not used.
- When a student signs in, including after MFA, the assigned counsellor is notified at most once per student every 30 minutes. A failed alert never blocks the login.

- A lead reminder (`lead.reminder`, INTERNAL only) is sent once to the person who added it and once to the active employee the lead is assigned to when it falls due. The same person gets it only once. It is sent within about 15 seconds of its time, and the bell shows it at its next refresh, up to 15 seconds later. The message holds the lead's name and the note.
- Unread lead reminders also show as a toast at the top right, up to three with a count of the rest. A toast stays until it is closed, and closing it marks the reminder as read. Someone who signs in after the time still sees it. Toasts come from the latest 50 notifications.

- Document verification (INTERNAL only): `documents.waiting_1` and `documents.waiting_2` tell everyone who can verify that level and reaches the student, except the person who caused it. There is one unread alert per student and level. `documents.rejected` tells the assigned counsellor. None of them reaches somebody who may not know about an HIV Report. Students see decisions in Updates.

- Visa alerts (`student.visa_alert`, INTERNAL only) go out 30, 40 and 45 days after the visa entry date to the student, the active assigned counsellor, the active Organization Admins, and the Admission staff who can open the student's applications. The API checks when it starts and every hour, so they arrive in the first hour after midnight in India. Each is sent once per entry date. After a stop only the latest one that is due is sent, with the real number of days. Nobody is alerted about a student who has flown or is cancelled. A new entry date starts the alerts again.
- `student.luggage_added` goes to the same people when luggage is added. Students see both in Updates.

- Refunds (INTERNAL only): `refund.decision_needed` tells the Organization Admins when a payment goes above the registration fee. `refund.decided` tells Accounts. `refund.paid` and `refund.kept` go to the student, the counsellor, Accounts and the Organization Admins. No message contains a remark, note or UTR.

## 6. Error cases
| Code | Meaning | What to do |
|---|---|---|
| `NOTIFICATION_NOT_FOUND` | Notification is absent, already read, or outside the caller's scope | Refresh notifications |

## 7. Files involved
- `apps/api/src/modules/notifications/routes.ts`
- `apps/api/src/modules/notifications/service.ts`
- `apps/web/src/components/layout/NotificationBell.tsx`
- `apps/api/src/modules/auth/service.ts` (student login alert)
- `apps/api/src/modules/leads/reminder-service.ts`, `reminder-worker.ts` (lead reminders)
- `apps/api/src/modules/admissions/visa-alerts.ts`, `visa-alert-worker.ts` (visa alerts), `apps/api/src/modules/batches/luggage.ts`

## 8. Data / DB tables
Uses existing `Notification`. The last visa alert sent is kept in `CollegeApplication.visaAlertDay`.

## 9. Security notes
Organization and user IDs come from the authenticated session. Messages contain no contact details or payment references, except what someone writes in a reminder note, which the assigned employee can also read on the lead.

## 10. How to test
Run `npm test --workspace=apps/api` after the test database guard passes. Verify own-only notification listing and update scoping. In browser, check the bell and unread count on the staff, Accounts and Admission screens, mark a notification as read, and verify the count decreases.

## 11. Change history
- 2026-12-31: Added the refund notifications.
- 2026-12-31: Added the visa and luggage alerts.
- 2026-12-31: Added the document verification alerts.
- 2026-12-29: Lead reminders also go to the assigned employee and show as a toast.
- 2026-12-29: Added `lead.reminder`.
- 2026-12-28: Added `admission.application_available` for eligible officers and `student.batch_updated`. Students still have no bell; their Updates page shows a fixed list of types.
- 2026-12-22: Added tenant/user-scoped notification APIs and shared bell UI.
- 2026-12-27: The bell now refreshes every 15 seconds through the shared hook.
- 2026-12-26: Added the bell to the Accounts and Admission portals, 30-second refresh and student login alerts. Corrected this page: students have no notification access.
