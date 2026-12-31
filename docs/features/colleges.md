# College Management
**Status:** ✅ Completed | **Last updated:** 2026-12-31 | **Owner area:** Foundation API

## 1. What it does
Provides tenant-scoped college records and controls which employees can access each college.
The Internal CRM management screen is available at `/dashboard/colleges` (the previous `/dashboard/internal-colleges` URL remains available).
The shared client exports resolve through the source TypeScript barrel, and the web app declares matching React and React DOM versions so the dashboard can load consistently.

The Organization Admin manages colleges at `/colleges`: name, country, state, city, code and type. `collegeType` is `SELF` (direct admissions) or `OTHER` (through a mediator), and null until chosen. The page requires state and type; the API keeps them optional because Org Hub and the Students page also add colleges without them.

## 2. Who can use it
Only INTERNAL workspaces have this module. Requests require an authenticated session and an organization-wide (`ALL`) permission grant. Organization Admin receives both permissions by default when INTERNAL role grants are seeded; other built-in roles default to `NONE`. Custom roles can be assigned these permissions through role management.

## 3. Endpoints
All routes use `/api/organization/colleges` and cookie authentication. State-changing requests require the existing CSRF cookie/header.

| Method | Path | Permission | Purpose |
|---|---|---|---|
| GET | `/` | `colleges:read` | List active colleges; `includeInactive=true` includes deactivated records. |
| POST | `/` | `colleges:manage` | Create a college; optional `countryId` must refer to an active Country, and its stored name is taken from that record. |
| GET | `/:id` | `colleges:read` | Get one college in the current organization. |
| PATCH | `/:id` | `colleges:manage` | Update name, code, city, country, state, or collegeType. Optional `countryId` must refer to an active Country; its stored name is taken from that record. |
| PATCH | `/:id/deactivate` | `colleges:manage` | Set `isActive=false`; no hard delete or reactivation endpoint. |
| GET | `/:id/employees` | `colleges:read` | List employees assigned to the college. |
| POST | `/:id/employees/:employeeId` | `colleges:manage` | Assign an active employee. |
| DELETE | `/:id/employees/:employeeId` | `colleges:manage` | Remove the employee access link. |

## 4. Request and response examples
Create body (when `countryId` is present, the API derives the saved country name from the active Country record):

```json
{"name":"North College","code":"NC","city":"Delhi","country":"India","countryId":"country-id"}
```

The API rejects `organizationId` and lifecycle fields in request bodies. Organization scope always comes from the authenticated session.

## 5. Business rules
- Duplicate colleges with the same organization, name, and city are rejected case-insensitively, including inactive records. Existing database uniqueness by organization and name remains in effect.
- Creating a country with an existing ISO code returns `409` with `This country already exists`.
- Inactive colleges cannot receive employee assignments.
- Repeating an assignment returns the existing link without another audit entry. Removing an absent link returns 404; successful removals are audit logged and target only the current organization.
- College and employee assignment changes commit with their AuditLog entry in one transaction.

## 6. Error cases
`400` invalid fields or an inactive/unknown country; `401` missing or expired session; `403` workspace or permission restriction; `404` record outside the organization or absent; `409` duplicate college name and city or inactive college assignment.

## 7. Files involved
`apps/api/src/modules/colleges/`, `apps/api/src/index.ts`, `apps/api/src/config/swagger.ts`, `packages/shared/src/roles.ts`, `apps/api/src/lib/access/`, `apps/web/src/app/dashboard/colleges/page.tsx`, `apps/web/src/lib/crm-workspace.ts`.

## 8. Data
`College` and `EmployeeCollegeAccess`, with composite organization foreign keys and forced RLS. Audit events use the existing `AuditLog` table.

## 9. Security notes
Backend permission checks require `ALL` scope because colleges are organization-wide reference data. Composite foreign keys and RLS block cross-organization links. Employee fields returned by the assignment listing are limited to ID, name, and built-in role.
The dashboard loads the employee directory separately from college and country lists; a missing `users:manage` grant is shown inside the assignment panel and does not suppress the no-Admission-employees state incorrectly.

## 10. How to test
Run `npm run lint --workspace=apps/api` and `npm test --workspace=apps/api`. Disposable database RLS checks cover absent context, own-organization access, cross-organization reads and writes, and invalid cross-organization links.

## 11. Change history
- 2026-12-31: Added `state`, `collegeType` and the `/colleges` page. Migration `20261231100000_document_translation`.
- 2026-12-15: Added INTERNAL-only college management and employee access APIs.
- 2026-12-17: Added dashboard college create/edit/deactivate and Admission employee assignment workflows on existing routes. College create/update accept an optional active `countryId` and persist its canonical name; duplicate name/city pairs are rejected case-insensitively. No schema or migration change.
- 2026-12-18: Fixed shared TypeScript barrel resolution and aligned React DOM with React to restore the colleges dashboard page.
