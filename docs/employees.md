# Employees

## Overview
Provides a searchable, paginated directory of employees in the caller's organization.

## Features
Filter by name/email search, role, and status; response fields exclude credentials and secrets.

## Endpoints

| Method | Path | Auth | Purpose |
|---|---|---|---|
| GET | `/api/organization/employees` | Tenant session; organization admin or sales manager | List organization employees |

## Business rules
Organization scope comes from the session. Page defaults to 1, limit to 20 (maximum 100). Unknown query fields are rejected. Only `CRM_ORGANIZATION_ADMIN` and `SALES_MANAGER` can view the directory.

## Test coverage

| Route | Test file | Status |
|---|---|---|
| `GET /api/organization/employees` route registration and authentication | `apps/api/src/modules/route-registry.test.ts`, `apps/api/src/modules/employees/routes.test.ts` | Partial |
| Directory role, filter, tenant, and secret-selection rules | `apps/api/src/modules/employees/directory.test.ts` | Covered at service level |

Authenticated route success and forbidden responses remain untested.
