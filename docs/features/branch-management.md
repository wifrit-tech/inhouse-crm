# Branch Management and Area Lead Distribution
**Status:** 🚧 In progress | **Last updated:** 2026-12-27 | **Owner area:** CRM

## What it does
Branches have immutable organization-scoped numbers, a manager, teams, areas and normalized area values. New lead creation resolves pincode and area names/aliases, then distributes matched branch leads round-robin to active branch counsellors.

## Who can use it
The API derives tenant identity from the authenticated session and uses `branches:read` / `branches:manage`. Branch managers are restricted to their active managed branch in lead queries; counsellors see their own leads.

## Endpoints
| Method | Path | Purpose |
|---|---|---|
| GET | `/api/organization/branches` | List branches. Optional `search`, `stateId`, `status` (`ACTIVE`, `INACTIVE`), `page` and `limit` (default 10, at most 100). Returns `{ items, total, page, limit, totalPages }` |
| GET | `/api/organization/branches/reference-data` | States, branch employees and active branch types for the form |
| POST | `/api/organization/branches` | Create branch with allocated number |
| PUT | `/api/organization/branches/:id` | Update branch and lifecycle status |
| PUT | `/api/organization/branches/:id/areas` | Replace active area/value configuration |

## Business rules
- A branch needs only a title (`branchName`) and a state. Address, phone (`contactNumber`), city, opening date and type are optional, so branches created before these fields keep working.
- Branch types are lookup values in category `branch_type`. The migration adds "Counsellor" for existing organizations; admins add more in Settings > Dropdowns, or under Org Hub > Lookups. New organizations start without a type.
- In an update, an omitted field is kept and an empty one is cleared. State, manager and type are checked only when they change, so a branch can keep one that is now inactive.
- The API takes the opening date as `YYYY-MM-DD`; the screen shows and accepts `DD-MM-YYYY`.
- Branches are deactivated, never deleted, and can be activated again.
- Branch numbers use a durable organization counter; code collisions consume the number and are skipped.
- Existing branch codes are unchanged by migration.
- Area values are normalized; active name/alias and pincode namespaces are unique per organization.
- Duplicate lead checks run before routing. Conflicting or missing area mapping remains unassigned.
- Deactivating an area also deactivates its values in the same transaction.
- Open leads block branch deactivation.

## Security
Tenant IDs come from authenticated context. New tables use forced RLS and organization-scoped policies. Manager and area foreign keys are composite tenant-safe references.

## Verification
Migration `20261227120000_branch_opening_date_type` adds `openingDate` and `branchTypeId`; apply it before starting the API. `branches/schema.test.ts` and `branches/access.integration.test.ts` cover validation, filters, wrong role and wrong organization.

Migration `20261223130000_branch_area_management` deployed to `crm_permissions_test`. API and web production builds passed. Full API tests were run and failed in existing employee-permission and route-registry assertions.

## Current completion notes
- Dashboard navigation and the route permission guard both expose `/dashboard/branches` with `branches:read`. The branch API uses `branches:read` / `branches:manage` and tenant identity from the session.
- Existing Internal CRM Organization Admins receive `branches:read ALL` and `branches:manage ALL` from migration `20261223160000_branch_admin_permissions` after it is applied.
- The UI is `features/organization/BranchesTab.tsx` (table, filters, paging, activate and deactivate) and `BranchFormModal.tsx` (one form for add and edit). Team and Areas dialogs stay in `OrgModals.tsx`.
- Team updates check only the people being added: they must be active Counsellors, Sales Managers or Organization Admins of the same organization. People already on the team stay, whatever their role or status, because Employee Management can give any employee a branch. Each update writes an audit event. Branch and area updates also write tenant-scoped audit events.
- Migration `20261223160000_branch_admin_permissions` was not applied in this task because Prisma migration status failed in the schema engine. The previously documented test database deployment is unchanged.
