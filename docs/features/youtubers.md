# YouTuber Logins
**Status:** In progress | **Last updated:** 2026-12-30 | **Owner area:** youtubers

## 1. What it does
Staff create a login for a YouTuber with name, email, phone and state. The YouTuber gets an emailed link to create a password, as employees do, and then uses a separate dashboard.

## 2. Who can use it
INTERNAL workspaces only. Creating and managing needs `users:manage`. The dashboard is only for an active `YOUTUBER` login.

## 3. Endpoints
| Method | Path | Auth | CSRF | Purpose |
|---|---|---|---|---|
| GET | `/api/organization/youtubers` | `users:manage` | No | List; `page`, `limit`, `search` |
| GET | `/api/organization/youtubers/states` | `users:manage` | No | States for the form |
| POST | `/api/organization/youtubers` | `users:manage` | Yes | Create the login and email the link |
| POST | `/api/organization/youtubers/:youTuberId/resend-invite` | `users:manage` | Yes | New link; the old one stops working |
| PATCH | `/api/organization/youtubers/:youTuberId/status` | `users:manage` | Yes | `{ "active": boolean }` |
| GET | `/api/youtuber/me/dashboard` | YouTuber session | No | Own profile, counts and leads |
| GET | `/api/youtuber/me/students` | YouTuber session | No | Own students; `page`, `limit`, `search` (name, phone or email) |
| GET | `/api/youtuber/me/students/:leadId` | YouTuber session | No | One own student with activities |
| GET, PATCH | `/api/youtuber/me/profile` | YouTuber session | PATCH | Own name, email, phone and state |
| POST | `/api/youtuber/me/password` | YouTuber session | Yes | Change password |
| GET, PUT, DELETE | `/api/youtuber/me/photo` | YouTuber session | PUT, DELETE | Own photo; JPG or PNG, up to 2 MB |

## 4. Business rules
- All four fields are required. Phone is an Indian mobile number, saved as ten digits.
- An email that already has an account is refused. YouTuber names are unique in the organization.
- If the name matches a YouTuber who has no login yet, that record gets the login and keeps its leads.
- The link is valid for 7 days and uses the shared `/accept-invite` page. If the email cannot be sent, the login is still created; use Resend Invite.
- Deactivating ends open sessions. Activating returns the login to Active, or Invited when no password was created.
- The dashboard lists leads whose `youTuberId` is this YouTuber, set by the YouTuber column of the CSV import. It shows name, phone, state, status and date. The view button opens a read-only Overview and Activities for one student. Staff notes, call and lost reasons are never sent. Not Interested means Lost or Invalid. `/youtuber-portal` shows the counts and five newest leads; `/youtuber-portal/students` shows them all. The portal calls leads "students".
- Personal Settings: changing the email needs the current password, takes effect at once, and notifies the old address. Changing the password signs out other devices.
- The CSV import matches YouTubers by name, so after a rename staff must use the new name.

## 5. Security notes
Photos are private files, sent through the API and never as a link. Settings changes are limited to 20 per 15 minutes for each user.

`requireAuth` refuses a `YOUTUBER` session on every path except its portal and its own sign-in routes, even with permission overrides. The employee invitation and custom role assignment refuse YouTuber accounts. Changes are audited.

## 6. Data
Migration `20261229150000_youtuber_login` adds the `YOUTUBER` role and `YouTuber.userId` and `YouTuber.stateId`. Existing rows are unchanged. Migration `20261229160000_youtuber_photo` adds `YouTuber.photoFileKey`. Migration `20261229170000_youtube_lead_source` adds the `YOUTUBE` source, and `20261229180000_social_lead_sources` adds `INSTAGRAM` and `FACEBOOK`; existing organizations also need their `LeadSource` rows (`npm run seed:lead-sources:local --workspace=apps/api` for local `crm_dev`).

## 7. Files involved
- `apps/api/src/modules/youtubers/`, `apps/api/src/middleware/youtuber-role-boundary.ts`
- `apps/web/src/features/organization/YouTubersTab.tsx`, `apps/web/src/app/youtuber-portal/`

## 8. Tests
`schema.test.ts`, `youtuber-role-boundary.test.ts`, `youtubers.integration.test.ts` and `route-registry.test.ts`.

## 9. Not built yet
Lead upload by the YouTuber, and commission (the client's rules are pending).
