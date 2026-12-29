# In-app notifications
**Status:** In progress | **Last updated:** 2026-12-28 | **Owner area:** Shared workspace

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

## 6. Error cases
| Code | Meaning | What to do |
|---|---|---|
| `NOTIFICATION_NOT_FOUND` | Notification is absent, already read, or outside the caller's scope | Refresh notifications |

## 7. Files involved
- `apps/api/src/modules/notifications/routes.ts`
- `apps/api/src/modules/notifications/service.ts`
- `apps/web/src/components/layout/NotificationBell.tsx`
- `apps/api/src/modules/auth/service.ts` (student login alert)

## 8. Data / DB tables
Uses existing `Notification`; no migration required.

## 9. Security notes
Organization and user IDs come from the authenticated session. Messages contain no contact details or payment references.

## 10. How to test
Run `npm test --workspace=apps/api` after the test database guard passes. Verify own-only notification listing and update scoping. In browser, check the bell and unread count on the staff, Accounts and Admission screens, mark a notification as read, and verify the count decreases.

## 11. Change history
- 2026-12-28: Added `admission.application_available` for eligible officers and `student.batch_updated`. Students still have no bell; their Updates page shows a fixed list of types.
- 2026-12-22: Added tenant/user-scoped notification APIs and shared bell UI.
- 2026-12-27: The bell now refreshes every 15 seconds through the shared hook.
- 2026-12-26: Added the bell to the Accounts and Admission portals, 30-second refresh and student login alerts. Corrected this page: students have no notification access.
