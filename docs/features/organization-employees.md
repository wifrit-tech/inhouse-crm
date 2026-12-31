# Organization Employee Directory
**Status:** In progress | **Last updated:** 2026-12-30 | **Owner area:** employees

## 1. What it does
Returns a paginated, searchable list of users in the authenticated user's organization.
Organization Admins can add or remove permissions for one employee, reset that employee to role defaults, and inspect the employee's effective grants.

In INTERNAL workspaces, Org Hub & Roles > Employees is Employee Management: IDs, designation, branches, passwords, status, delete and a read-only dashboard, all inside that tab. SAAS workspaces, and users without organization-wide `users:manage`, keep the basic list.

## 2. Who can use it
**Employee Management:** INTERNAL only, with `users:manage` for the whole organization. Viewing passwords is for the Organization Admin only.

**Basic list:**
Only `CRM_ORGANIZATION_ADMIN` and `SALES_MANAGER`. Both roles see all users in their organization, including themselves. Other roles receive `403`.

## 3. Endpoints
| Method | Path | Auth | CSRF | Purpose |
|---|---|---|---|---|
| GET | `/api/organization/employees` | CRM session cookie | No | List organization employees |
| GET | `/api/organization/employees/:employeeId/permissions` | CRM session cookie | No | Read target employee grants and overrides |
| PUT | `/api/organization/employees/:employeeId/permissions` | CRM session cookie | Yes | Save `{ enabled: string[], reset?: boolean }`; reset true removes all overrides |
| GET | `/api/organization/employees/manage` | `users:manage` ALL, INTERNAL | No | Employee Management list: `page`, `limit`, `search`, `type`, `status` |
| GET | `/api/organization/employees/manage/options` | Same | No | User types, departments with their permissions, what the caller may give, superiors, branches, and whether passwords can be viewed |
| GET | `/api/organization/employees/:employeeId/summary` | Same | No | Read-only dashboard |
| POST | `/api/organization/employees` | Same | Yes | Add an active employee and email the login details |
| POST | `/api/organization/employees/:employeeId/login-details` | Same | Yes | Email the saved password again |
| PATCH | `/api/organization/employees/:employeeId` | Same | Yes | Edit name, mobile, designation, superior and branches |
| PUT | `/api/organization/employees/:employeeId/status` | Same | Yes | `ACTIVE` or `INACTIVE` |
| PUT | `/api/organization/employees/:employeeId/password` | Same | Yes | Reset the password |
| POST | `/api/organization/employees/:employeeId/password/reveal` | Same, Organization Admin only | Yes | View the saved password |
| DELETE | `/api/organization/employees/:employeeId` | Same | Yes | Hide the employee and keep history |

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

**Employee Management (INTERNAL)**
- Nobody can deactivate, delete or reset themselves, an Organization Admin, or someone who holds a permission (scope included) that they do not. Editing follows the same rule, except that an Organization Admin may edit their own details and those of other admins.
- Employee IDs: staff who existed at the migration are numbered from 1 by account creation date. New employees start at 370. An ID is never reused, also after a delete. Students and SAAS users have none.
- The username is the email and cannot be changed here.
- Deactivate, Delete and Reset Password sign the employee out at once. Assigned leads stay with them.
- Delete sets `User.deletedAt`, removes the saved password and branch links, and hides the employee everywhere in this module. The email cannot be used again.
- Add Employee needs name, email, phone, department, at least one active branch, and a password. Designation and superior are optional. The account is active at once.
- Department means a built-in role (Counsellor, Accounts, Admission, Batch) or an active custom role. A custom role is stored beside the built-in role `SALES_REPRESENTATIVE`, as invitations did.
- The form ticks the department's permissions first. Only differences are stored, as in the Access popup. The result, scope included, can never be more than the caller has.
- The superior is `User.managerId`. It is for information only and gives no access to leads.
- The welcome email has the login page, email and password. When it fails, the account stays and the form offers Resend login details, which is also in the row of every active employee with a saved password.
- Invitations are refused in INTERNAL. Links sent earlier work until they expire. Reset Password also activates someone who was only invited and cancels the link.
- Employees cannot change their own password, and Forgot Password sends them no link. The Organization Admin, or a person with organization-wide `users:manage`, resets it here. The Organization Admin changes their own on the Security page.
- For an active custom role, the Access popup uses that role's permissions. This applies to INTERNAL and SAAS.
- An employee without a password needs Reset Password before Activate.
- Passwords: sign-in uses the bcrypt hash. A second, encrypted copy is saved when an employee is added, accepts an earlier invitation, or is reset here. It is never saved for Organization Admins, students or SAAS users. Older passwords show "Reset to view".
- `EMPLOYEE_PASSWORD_KEY` (at least 32 characters) encrypts the copies. Without it, or after it changes, sign-in works, but passwords must be reset to be viewed or sent again.
- The dashboard shows lead and follow-up counts only to people with `leads:read` for the whole organization.
- Access opens the permission popup, for the Organization Admin only.

## 6. Error cases
| Code | Message | What to do |
|---|---|---|
| `400 VALIDATION_ERROR` | Please provide valid employee list filters. | Correct the page, limit, search, role, or status filter. |
| `401 UNAUTHORIZED` | Your session is no longer active. Please sign in again. | Sign in again. |
| `403 FORBIDDEN` | You do not have permission to view organization employees. | Use an organization admin or sales manager account. |
| `404 NOT_FOUND` | The requested employee directory route was not found. | Check the endpoint path. |
| `500 INTERNAL_SERVER_ERROR` | An unexpected error occurred. | Retry later or contact support. |
| `409 INVITATION_PENDING` | This employee has no password yet. | Use Reset Password, which also activates them. |
| `409 EMAIL_IN_USE` | This email already belongs to another account. | Use a different email. |
| `409 EMPLOYEE_NOT_ACTIVE` | This employee is not active. | Activate them, then send the login details. |
| `502 EMAIL_NOT_SENT` | The email could not be sent. | Check the email address, then use Resend login details. |
| `409 PASSWORD_REQUIRED` | This employee has no password yet. | Use Reset Password, then activate them. |
| `409 PASSWORD_NOT_SAVED` | This password cannot be viewed. | Reset it to view the new one. |

## 7. Files involved
- `apps/api/src/modules/employees/manage-service.ts`, `apps/api/src/lib/employee-password.ts`
- `apps/web/src/features/employees/*`, shown by `apps/web/src/app/organization/page.tsx`
- `prisma/migrations/20261229200000_employee_management/migration.sql`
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

Employee Management adds `User.employeeNumber`, `designation` and `deletedAt`, and the tables `EmployeePassword` and `OrganizationEmployeeNumberCounter`. Both have forced row-level security.

## 9. Security notes
- A saved password is encrypted for one user ID, is never in a list or log, and is returned only by the reveal route with `Cache-Control: no-store`. Every reveal writes `EMPLOYEE_PASSWORD_VIEWED` to the audit log. Password routes are rate limited.
- The welcome email holds the password as plain text, and the employee cannot change it. If that email may have been read by someone else, reset the password. When sending fails, the mail server's answer is not logged, so the password cannot reach the log.
- The organization identifier is never accepted from request input.
- The caller's current role is read from the database before authorizing the list.
- Response selection excludes password hashes, authentication tokens, MFA data, and other private columns.
- Search, role, and status filters are applied together with the authenticated organization filter.
- Employee permission changes write an audit entry with actor, target, and old/new override lists.

## 10. How to test
Use the API test cases in `apps/api/src/modules/employees/directory.test.ts`; verify the endpoint with authenticated admin, sales manager, and non-privileged employee sessions.
Permission override migration and behavior are covered in `apps/api/src/modules/employees/permissions.integration.test.ts`.
Employee Management is covered in `apps/api/src/modules/employees/manage.integration.test.ts` and `apps/api/src/lib/employee-password.test.ts`.

## 11. Change history
- 2026-12-29: Added Add Employee, Resend login details and the superior, and removed the Module column. No migration.
- 2026-12-29: Added Employee Management for INTERNAL workspaces. Needs migration `20261229200000_employee_management`.
- 2026-12-28: The permission screen and saves now use an active custom role's grants instead of the hidden built-in role's.
- 2026-12-26: Navigation and page access now follow effective permissions, first for counsellors and then for every role.
- 2026-12-01: Added the organization employee listing endpoint.
- 2026-12-22: Added employee-level ALLOW/DENY overrides and reset; role-matching permissions retain their original role scope and create no override row.
