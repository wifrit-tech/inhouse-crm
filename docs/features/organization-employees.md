# Organization Employee Directory
**Status:** Completed | **Last updated:** 2026-12-30 | **Owner area:** employees

## 1. What it does
Returns a paginated, searchable list of users in the authenticated user's organization.
Organization Admins can add or remove permissions for one employee, reset that employee to role defaults, and inspect the employee's effective grants.

## 2. Who can use it
Only `CRM_ORGANIZATION_ADMIN` and `SALES_MANAGER`. Both roles see all users in their organization, including themselves. Other roles receive `403`.

## 3. Endpoints
| Method | Path | Auth | CSRF | Purpose |
|---|---|---|---|---|
| GET | `/api/organization/employees` | CRM session cookie | No | List organization employees |
| GET | `/api/organization/employees/:employeeId/permissions` | CRM session cookie | No | Read target employee grants and overrides |
| PUT | `/api/organization/employees/:employeeId/permissions` | CRM session cookie | Yes | Save `{ enabled: string[], reset?: boolean }`; reset true removes all overrides |

## 4. Request / Response examples
Example: `GET /api/organization/employees?page=1&limit=20&search=alex&role=SALES_REPRESENTATIVE&status=ACTIVE`

Successful response data contains only `id`, `name`, `email`, `role`, `status`, `createdAt`, and `updatedAt`. Pagination appears in `meta` as `page`, `limit`, `total`, and `totalPages`.

## 5. Business rules & edge cases
- Organization ID comes from the authenticated session and is always used in the database query.
- Page defaults to 1; limit defaults to 20 and cannot exceed 100.
- Search matches name or email without case sensitivity.
- An empty result returns `200` with an empty `data` list.
- `organizationId` and other unknown query parameters are rejected.
- Permission edits are Organization Admin only, cannot target the acting admin, and never target another organization. Platform and `roles:manage` permissions cannot be overridden.
- For an employee with an active custom role, the role below means that custom role, not the built-in one.
- UserPermission stores only differences from the target employee's role: DENY for unchecked role grants, ALLOW for checked permissions absent from the role, and no row when the effective choice matches the role. ALLOW resolves to ALL within the employee's organization. Role grants are untouched; a role reassignment clears the employee's overrides.
- The Employee Permissions window has a search box that filters the loaded list after a 250 ms pause. Search only hides rows; ticks on hidden rows are still saved.
- Each protected API resolves current effective permissions on the request, so changes apply to existing sessions immediately.
- For every role, the sidebar, dashboard, Org Hub tabs and page access follow these permissions; the screen updates after a refresh. A restricted URL shows Access Denied. Page rules are in `apps/web/src/lib/nav-access.ts`.
- For every role, buttons on Leads, Follow-ups, Students, Org Hub and Security appear only when the user has the permission the API requires. The Roles & Grants tab, employee Permissions and college Employees buttons are for the Organization Admin only.
- Admissions, Agents, Integrations and Platform Admin appear only for the Organization Admin, whatever permissions others hold. Students appears for the admin and for counsellors and Lead Managers with `students:read`. Admission employees work in their own portal.
- Admissions, Agents, Students and Payments never appear in SAAS workspaces, because the API refuses them there.
- A role with no permissions, such as Batch by default, sees only the Dashboard.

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
- `apps/api/src/lib/access/effective-permissions.ts`
- `apps/web/src/app/dashboard/[module]/page.tsx`
- `prisma/migrations/20261223120000_employee_permission_overrides/migration.sql`
- `apps/web/src/lib/nav-access.ts`, `apps/web/src/components/layout/RouteGuard.tsx`, `apps/web/src/components/layout/AppShell.tsx`
- `apps/api/src/index.ts`
- `apps/api/src/config/swagger.ts`

## 8. Data / DB tables
Reads `User`, `RoleGrant`, `CustomRoleGrant`, and `UserPermission`; tenant isolation uses the authenticated organization and PostgreSQL row-level security.

## 9. Security notes
- The organization identifier is never accepted from request input.
- The caller's current role is read from the database before authorizing the list.
- Response selection excludes password hashes, authentication tokens, MFA data, and other private columns.
- Search, role, and status filters are applied together with the authenticated organization filter.
- Employee permission changes write an audit entry with actor, target, and old/new override lists.

## 10. How to test
Use the API test cases in `apps/api/src/modules/employees/directory.test.ts`; verify the endpoint with authenticated admin, sales manager, and non-privileged employee sessions.
Permission override migration and behavior are covered in `apps/api/src/modules/employees/permissions.integration.test.ts`.

## 11. Change history
- 2026-12-28: The permission screen and saves now use an active custom role's grants instead of the hidden built-in role's.
- 2026-12-26: Navigation and page access now follow effective permissions, first for counsellors and then for every role.
- 2026-12-01: Added the organization employee listing endpoint.
- 2026-12-22: Added employee-level ALLOW/DENY overrides and reset; role-matching permissions retain their original role scope and create no override row.
