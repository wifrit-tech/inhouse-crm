# Platform Administration

## Overview
Platform administrator authentication, organization provisioning/status management, and workspace type management.

## Features
Platform sessions use separate cookies; authenticated platform admins can list, create, activate, and suspend organizations, and manage whether each organization uses a `SAAS` or `INTERNAL` workspace. New organizations default to `SAAS` unless another type is selected.

The sign-in form is on the web page `/platform`; `/platform/login` redirects there.

## Endpoints
State-changing endpoints require CSRF.

| Method | Path | Auth | Purpose |
|---|---|---|---|
| POST | `/api/platform/auth/login` | Public | Platform admin sign-in |
| POST | `/api/platform/auth/logout` | Optional platform session | End platform session |
| POST | `/api/platform/auth/refresh` | Platform refresh cookie | Rotate platform session |
| GET | `/api/platform/organizations` | Platform session | List organizations |
| POST | `/api/platform/organizations` | Platform session | Provision organization and administrator |
| PATCH | `/api/platform/organizations/:id/workspace-type` | Platform session | Change organization workspace type |
| PATCH | `/api/platform/organizations/:id/status` | Platform session | Change organization status |

## Business rules
Organization slugs must be lowercase URL-safe values. Duplicate administrator emails and organization slugs conflict. Organizations can only be `ACTIVE` or `SUSPENDED`; platform organization deletion and restore endpoints are not available.
Only one organization may be `INTERNAL`. Changing an organization from `INTERNAL` to `SAAS` disables Study Abroad module access; stored Study Abroad grants may remain but are denied while the organization is `SAAS`.

## Test coverage

| Routes | Test file | Status |
|---|---|---|
| Registration and unauthenticated organization access | `apps/api/src/modules/route-registry.test.ts` | Partial |
| Login validation and platform-session guards | `apps/api/src/modules/platform/routes.test.ts` | Partial |

Provisioning, status changes, and session success/error paths need endpoint tests.
