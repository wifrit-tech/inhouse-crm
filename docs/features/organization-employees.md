# Organization Employee Directory
**Status:** In progress | **Last updated:** 2026-12-01 | **Owner area:** employees

## 1. What it does
Returns a paginated, searchable list of users in the authenticated user's organization.

## 2. Who can use it
Only `CRM_ORGANIZATION_ADMIN` and `SALES_MANAGER`. Both roles see all users in their organization, including themselves. Other roles receive `403`.

## 3. Endpoints
| Method | Path | Auth | CSRF | Purpose |
|---|---|---|---|---|
| GET | `/api/organization/employees` | CRM session cookie | No | List organization employees |

## 4. Request / Response examples
Example: `GET /api/organization/employees?page=1&limit=20&search=alex&role=SALES_REPRESENTATIVE&status=ACTIVE`

Successful response data contains only `id`, `name`, `email`, `role`, `status`, `createdAt`, and `updatedAt`. Pagination appears in `meta` as `page`, `limit`, `total`, and `totalPages`.

## 5. Business rules & edge cases
- Organization ID comes from the authenticated session and is always used in the database query.
- Page defaults to 1; limit defaults to 20 and cannot exceed 100.
- Search matches name or email without case sensitivity.
- An empty result returns `200` with an empty `data` list.
- `organizationId` and other unknown query parameters are rejected.

## 6. Error cases
| Code | Message | What to do |
|---|---|---|
| `400 VALIDATION_ERROR` | Please provide valid employee list filters. | Correct the page, limit, search, role, or status filter. |
| `401 UNAUTHORIZED` | Your session is no longer active. Please sign in again. | Sign in again. |
| `403 FORBIDDEN` | You do not have permission to view organization employees. | Use an organization admin or sales manager account. |
| `404 NOT_FOUND` | The requested employee directory route was not found. | Check the endpoint path. |
| `500 INTERNAL_SERVER_ERROR` | An unexpected error occurred. | Retry later or contact support. |

## 7. Files involved
- `apps/api/src/modules/employees/routes.ts`
- `apps/api/src/modules/employees/service.ts`
- `apps/api/src/index.ts`
- `apps/api/src/config/swagger.ts`

## 8. Data / DB tables
Reads `User`; tenant isolation uses `User.organizationId` and the existing PostgreSQL row-level security context.

## 9. Security notes
- The organization identifier is never accepted from request input.
- The caller's current role is read from the database before authorizing the list.
- Response selection excludes password hashes, authentication tokens, MFA data, and other private columns.
- Search, role, and status filters are applied together with the authenticated organization filter.

## 10. How to test
Use the API test cases in `apps/api/src/modules/employees/directory.test.ts`; verify the endpoint with authenticated admin, sales manager, and non-privileged employee sessions.

## 11. Change history
- 2026-12-01: Added the organization employee listing endpoint.
