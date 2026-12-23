# In-app notifications
**Status:** In progress | **Last updated:** 2026-12-22 | **Owner area:** Shared workspace

## 1. What it does
The authenticated user can open a notification bell to see their latest notifications and unread count, and mark an unread notification as read. The count refreshes on page load and every 60 seconds.

## 2. Who can use it
Any authenticated staff or student account can access only notifications addressed to their user ID in the organization from their session.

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
- The bell is available in staff dashboard, staff portal shell, and student portal. It refreshes immediately and every 60 seconds.
- Notification links are local paths and open the corresponding portal/record route, which performs its usual permission checks.

## 6. Error cases
| Code | Meaning | What to do |
|---|---|---|
| `NOTIFICATION_NOT_FOUND` | Notification is absent, already read, or outside the caller's scope | Refresh notifications |

## 7. Files involved
- `apps/api/src/modules/notifications/routes.ts`
- `apps/api/src/modules/notifications/service.ts`
- `apps/web/src/components/notification-bell.tsx`
- `apps/web/src/lib/crm-workspace.ts`

## 8. Data / DB tables
Uses existing `Notification`; no migration required.

## 9. Security notes
Organization and user IDs come from the authenticated session. Links are same-origin relative paths; destination APIs and pages enforce their existing permissions.

## 10. How to test
Run `npm test --workspace=apps/api` after the test database guard passes. Verify own-only notification listing and update scoping. In browser, check the bell and unread count on dashboard and student portal, mark a notification as read, and verify the count decreases.

## 11. Change history
- 2026-12-22: Added tenant/user-scoped notification APIs and shared bell UI.
