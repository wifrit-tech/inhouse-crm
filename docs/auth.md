# Authentication

## Overview
Organization sign-in, invitations, password recovery, MFA, and session management.

## Features
Cookie-based organization sessions, optional MFA, one-time invitation/reset flows, and session revocation.

## Endpoints
State-changing endpoints require the CSRF cookie and matching `X-CSRF-Token` header.

| Method | Path | Auth | Purpose |
|---|---|---|---|
| POST | `/api/auth/login` | Public | Sign in or start MFA challenge |
| POST | `/api/auth/mfa/verify` | MFA challenge | Verify MFA and create session |
| POST | `/api/auth/refresh` | Refresh cookie | Rotate session |
| POST | `/api/auth/logout` | Optional session | Revoke current session and clear cookies |
| POST | `/api/auth/accept-invite` | Invitation token | Accept invitation and create session |
| POST | `/api/auth/forgot-password` | Public | Request password reset (generic response) |
| POST | `/api/auth/reset-password` | Reset token | Set password and clear sessions |
| POST | `/api/auth/invite` | Tenant session + `users:manage` | Invite employee (SAAS only) |
| GET | `/api/auth/me` | Tenant session | Read profile and permissions |
| POST | `/api/auth/mfa/setup` | Tenant session + `security:mfa` | Begin MFA setup |
| POST | `/api/auth/mfa/confirm` | Tenant session + `security:mfa` | Confirm MFA setup and issue recovery codes |
| POST | `/api/auth/mfa/disable` | Tenant session + `security:mfa` | Disable MFA with password and MFA proof |
| GET | `/api/auth/mfa` | Tenant session + `security:mfa` | Read MFA status |
| GET | `/api/auth/sessions` | Tenant session + `security:sessions` | List the current user's sessions |
| DELETE | `/api/auth/sessions` | Tenant session + `security:sessions` | Revoke the current user's sessions |
| DELETE | `/api/auth/sessions/:familyId` | Tenant session + `security:sessions` | Revoke one of the current user's session families |

## Business rules
Invitation and reset secrets are supplied through their flows and are not returned by invite creation. Password recovery uses a generic response to avoid disclosing account existence.

Access tokens expire after 15 minutes. When a protected API request returns 401 with `ACCESS_TOKEN_EXPIRED` or `UNAUTHORIZED` (lead routes report expiry as `UNAUTHORIZED`), the web client performs one refresh at a time, shares its result with concurrent requests, and retries each failed request at most once. Browser tabs take turns through the Web Locks API; without it (old browsers, or plain HTTP other than localhost), only requests within one tab are coordinated. Other 401 codes, such as a wrong password or MFA code, do not cause a refresh. The API rotates the 30-day refresh token and returns it only as an HttpOnly cookie (Secure outside development). A refresh failure ends the session only when the API confirms the refresh token is invalid, expired, or revoked; network failures, rate limits, and server failures preserve the session. If the first session check on page load fails this way, the web client retries every 10 seconds instead of opening the login page.

Reusing a refresh token that was already rotated revokes the whole organization session family. Organization and Platform Admin refresh endpoints each allow 300 requests per 15 minutes per address, separate from the limit of 10 on sign-in and the other public auth endpoints.

Authenticated dashboard routes validate the session before rendering, and the login route redirects an active session to the dashboard. Logout revokes the refresh-token family, clears session cookies, replaces browser history, and signals other open tabs to sign out. Dashboard and API responses use `Cache-Control: no-store`; restored pages revalidate the session before showing protected content.

Only users whose effective role grants `security:mfa` can view or change MFA settings. This permission does not apply to login or `/api/auth/mfa/verify`, so existing MFA challenges continue to work.

Session management is controlled by `security:sessions`. Deploy the `security:mfa` and `security:sessions` grant backfill with `npm run db:deploy` for existing organizations; it preserves any existing row.

## Test coverage

| Route | Test file | Status |
|---|---|---|
| Route registration and baseline auth responses | `apps/api/src/modules/route-registry.test.ts` | Partial |
| Public input checks and generic forgot-password response | `apps/api/src/modules/auth/routes.test.ts` | Partial |
| Protected route session checks | `apps/api/src/modules/auth/routes.test.ts` | Partial |
| Separate refresh and sign-in rate limits (organization and platform) | `apps/api/src/modules/auth/routes.test.ts` | Covered |
| Token, MFA, and CSRF helpers | `apps/api/src/lib/mfa.test.ts`, `apps/api/src/lib/csrf.test.ts` | Covered at helper level |

Success and tenant permission outcomes for session-backed auth endpoints still need endpoint tests.
