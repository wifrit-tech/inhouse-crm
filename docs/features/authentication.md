# Authentication and account security
**Status:** In progress | **Last updated:** 2026-12-29 | **Owner area:** Authentication

## What it does
Provides organization sign-in, MFA challenges, MFA settings, password recovery, and session management.

## Who can use it
Signed-in organization users can use authentication and account flows. MFA status, setup, confirmation, and disable require `security:mfa`. Session listing and revocation require `security:sessions`. Admins can grant or remove these permissions in role settings. Login and MFA challenge verification do not require these settings permissions.

## Endpoints
See [Authentication API notes](../auth.md) for the endpoint list. MFA settings routes require `security:mfa`; session management routes require `security:sessions`.

## Business rules and security
MFA settings are hidden in the account security pages when the user lacks `security:mfa`. The API independently enforces the permission on MFA status and changes. Session management requires `security:sessions`. Existing MFA login verification remains unchanged. Password recovery stays visible to all users.

Every new password follows one rule in `packages/shared/src/password.ts`: at least 6 characters with uppercase, lowercase, a number and a special character, and at most 72 bytes. The API and all web forms import it, so change it only there. Sign-in does not check the rule, so older passwords keep working.

Emailed links keep their old form, `/reset-password?token=...` and `/accept-invite?token=...`. The web app forwards them to `GET /api/auth/reset-password/open` or `GET /api/auth/accept-invite/open`. Those routes check the token without using it, store it in an HttpOnly cookie for 30 minutes (path `/api/auth`), and redirect to the same page without the token. A bad link redirects with `?link=invalid` and a server problem with `?link=unavailable`. They always redirect and never return an error body, because the shared error reply repeats the request address. The first request still carries the token, so web servers and proxies in front of the app should not log query strings for these two pages.

The Reset Password page never receives the token; the API reads it from the cookie. A `token` in the request body still works for other API clients. When the API reports an expired, used or invalid token it says so and points to Forgot password. Reset links work once, for 30 minutes. `POST /api/auth/forgot-password` never returns the token and answers the same for known and unknown emails.

The Accept Invite page works the same way: it never receives the token, and explains when the link is missing or no longer works. Invitation links work once, for 7 days, and a new invitation replaces the old link.

Users stay signed in when the 15-minute access session expires: the web client refreshes once, shares the result with waiting requests, and retries each request once. Tabs take turns, because each refresh token works only once and reuse ends the session. The user is signed out only when the API confirms the session is invalid, not on network errors, 429, or 500. Refresh has its own limit of 300 requests per 15 minutes per address; sign-in limits are unchanged. Details are in the [Authentication API notes](../auth.md).

A counsellor-set student password in an INTERNAL workspace does not expire and never has to be changed. An encrypted copy can be resent until the student changes it or uses Forgot password; both delete the copy and end the temporary state. Students change it with Change Password on their Dashboard. The 72-hour limit still applies to SAAS accounts that are flagged to change their password. See [Lead management](leads-management.md).

## Files involved
- `packages/shared/src/password.ts`
- `packages/shared/src/roles.ts`
- `apps/api/src/modules/auth/routes.ts`
- `apps/api/src/modules/platform/routes.ts`
- `apps/web/src/lib/api-client.ts`
- `apps/web/src/components/AuthProvider.tsx`
- `apps/web/src/app/dashboard/security/page.tsx`
- `apps/web/src/app/dashboard/security/mfa/page.tsx`
- `apps/web/src/app/dashboard/[module]/security/page.tsx`
- `apps/web/src/app/dashboard/[module]/security/mfa/page.tsx`

## How to test
Grant `security:mfa` to a test role and confirm MFA settings are visible and mutation endpoints work. Remove the grant and confirm the cards remain hidden and mutation endpoints return 403. Verify login and `/api/auth/mfa/verify` continue to work for an MFA-enabled account.

Session refresh: sign in, delete only the `crm_access` cookie, and reload `/leads`. The page should load with one successful `/api/auth/refresh` call. Repeat with two tabs open. Then delete `crm_refresh` as well and reload; the login page should open.

In INTERNAL workspaces, employees are added with a password in Employee Management, and `POST /api/auth/invite` is refused. They cannot change that password: `POST /api/auth/change-password` answers 403, reset links are not created or accepted, and Forgot Password emails them to ask their Organization Admin. The page gives the same answer to everyone, so it does not show whether an account exists. Organization Admins and students still use Forgot Password and Change Password. Rules are in [Employee directory](organization-employees.md).

## Change history
- 2026-12-29: INTERNAL employees can no longer change or reset their own password, and are no longer invited. The Organization Admin can use Change Password. Tests: `employees/manage.integration.test.ts`, `student-login.integration.test.ts`.
- 2026-12-29: Staff passwords in INTERNAL workspaces also get an encrypted copy, and invitations no longer bring back deactivated employees there. Tests: `employees/manage.integration.test.ts`.
- 2026-12-28: Moved invitation and reset tokens from the address to a short-lived HttpOnly cookie. Tests: `email-links.integration.test.ts`.
- 2026-12-27: Lowered the minimum password length from 12 to 6 in one shared rule and removed the token field from the Reset Password and Accept Invite pages.
- 2026-12-26: Forgot password now ends a student's temporary password. `POST /api/auth/set-password` applies the full password rules and has its own limit of 60 requests per 15 minutes per user, separate from sign-in.
- 2026-12-26: Fixed sign-outs after access expiry by sharing one refresh between requests and tabs, keeping the session on temporary failures, and giving refresh its own rate limit.
- 2026-12-10: Added role-controlled MFA settings access while preserving MFA login verification.
