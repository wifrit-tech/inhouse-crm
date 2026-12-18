# Authentication and account security
**Status:** In progress | **Last updated:** 2026-12-10 | **Owner area:** Authentication

## What it does
Provides organization sign-in, MFA challenges, MFA settings, password recovery, and session management.

## Who can use it
Signed-in organization users can use authentication and account flows. MFA status, setup, confirmation, and disable require `security:mfa`. Session listing and revocation require `security:sessions`. Admins can grant or remove these permissions in role settings. Login and MFA challenge verification do not require these settings permissions.

## Endpoints
See [Authentication API notes](../auth.md) for the endpoint list. MFA settings routes require `security:mfa`; session management routes require `security:sessions`.

## Business rules and security
MFA settings are hidden in the account security pages when the user lacks `security:mfa`. The API independently enforces the permission on MFA status and changes. Session management requires `security:sessions`. Existing MFA login verification remains unchanged. Password recovery stays visible to all users.

## Files involved
- `packages/shared/src/roles.ts`
- `apps/api/src/modules/auth/routes.ts`
- `apps/web/src/app/dashboard/security/page.tsx`
- `apps/web/src/app/dashboard/security/mfa/page.tsx`
- `apps/web/src/app/dashboard/[module]/security/page.tsx`
- `apps/web/src/app/dashboard/[module]/security/mfa/page.tsx`

## How to test
Grant `security:mfa` to a test role and confirm MFA settings are visible and mutation endpoints work. Remove the grant and confirm the cards remain hidden and mutation endpoints return 403. Verify login and `/api/auth/mfa/verify` continue to work for an MFA-enabled account.

## Change history
- 2026-12-10: Added role-controlled MFA settings access while preserving MFA login verification.
