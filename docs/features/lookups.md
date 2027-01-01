# Lookup Values
**Status:** In progress | **Last updated:** 2026-12-31 | **Owner area:** Education API

## 1. What it does
Provides organization-specific dropdown values grouped by the existing lookup category enum. No values are seeded.

## 2. Who can use it
Authenticated users with `lookups:read` can list active values. Users with `lookups:manage` can create, edit, and deactivate values. Organization Admin receives both permissions at `ALL` scope when role grants are seeded; other built-in roles default to `NONE`. Lookup permissions are enabled in SAAS and INTERNAL workspaces.

## 3. Endpoints
All routes use `/api/organization/lookups`; state-changing requests require the existing CSRF cookie/header.

| Method | Path | Permission | Purpose |
|---|---|---|---|
| GET | `/` | `lookups:read` | List values; optional `category` and `includeInactive=true` filters. |
| POST | `/` | `lookups:manage` | Create a value with category, code, label, and optional sort order. |
| PATCH | `/:id` | `lookups:manage` | Update code, label, or sort order; category is immutable. |
| PATCH | `/:id/deactivate` | `lookups:manage` | Set `isActive=false`; records are not deleted. |

## 4. Request and response examples
Create body: `{"category":"DOC_TYPE","code":"PASSPORT","label":"Passport","sortOrder":10}`. Request bodies reject `organizationId`, `isActive`, and `systemKey`. Organization scope comes from the authenticated session.

## 5. Business rules
- Codes are unique within an organization and category.
- Inactive values are omitted by default; `includeInactive=true` includes them.
- Create, update, and deactivation and their audit entries commit in one tenant transaction.
- Existing database schema is used without migrations or seeded values, except that `branch_type` gets "Counsellor" from migration `20261227120000_branch_opening_date_type`. It fills the Branch Type list and needs no field binding.
- INTERNAL workspaces only: in a category that belongs to a [dropdown](dropdowns.md), the code of a value cannot be changed, and a value the CRM decides by cannot be deactivated. Name and order can still be changed.
- The categories of the lead and payment dropdowns (`DROPDOWN_ONLY_CATEGORIES`) are not listed here and answer `404`. They are managed only through the dropdowns API.

## 6. Error cases
`400` invalid fields or category; `401` missing or expired session; `403` workspace or permission restriction; `404` value outside the organization or absent; `409` duplicate category/code, `CODE_LOCKED` or `SYSTEM_OPTION`.

## 7. Files involved
`apps/api/src/modules/lookups/`, `apps/api/src/index.ts`, `packages/shared/src/roles.ts`, `apps/api/src/lib/tenant-scope.ts`, `apps/api/src/lib/access/`.

## 8. Data
Existing `LookupValue` model and `AuditLog` table.

## 9. Security notes
Tenant scope is enforced from authenticated organization context in queries and writes. Audit metadata contains only category, code, or changed field names.

## 10. How to test
Run `npm run lint --workspace=apps/api` and `npm test --workspace=apps/api`. Route tests verify authentication; tenant-scope tests verify cross-organization read/write isolation.

## 11. Change history
- 2026-12-31: Protected the codes and the system values of the dropdowns in INTERNAL workspaces.
- 2026-12-15: Added permission-guarded lookup list, create, update, and deactivation API.
