# Branch Management and Area Lead Distribution
**Status:** 🚧 In progress | **Last updated:** 2026-12-23 | **Owner area:** CRM

## What it does
Branches have immutable organization-scoped numbers, a manager, teams, areas and normalized area values. New lead creation resolves pincode and area names/aliases, then distributes matched branch leads round-robin to active branch counsellors.

## Who can use it
The API derives tenant identity from the authenticated session and uses `branches:read` / `branches:manage`. Branch managers are restricted to their active managed branch in lead queries; counsellors see their own leads.

## Endpoints
| Method | Path | Purpose |
|---|---|---|
| GET | `/api/organization/branches` | List tenant branches and summary relations |
| POST | `/api/organization/branches` | Create branch with allocated number |
| PUT | `/api/organization/branches/:id` | Update branch and lifecycle status |
| PUT | `/api/organization/branches/:id/areas` | Replace active area/value configuration |

## Business rules
- Branch numbers use a durable organization counter; code collisions consume the number and are skipped.
- Existing branch codes are unchanged by migration.
- Area values are normalized; active name/alias and pincode namespaces are unique per organization.
- Duplicate lead checks run before routing. Conflicting or missing area mapping remains unassigned.
- Deactivating an area also deactivates its values in the same transaction.
- Open leads block branch deactivation.

## Security
Tenant IDs come from authenticated context. New tables use forced RLS and organization-scoped policies. Manager and area foreign keys are composite tenant-safe references.

## Verification
Migration `20261223130000_branch_area_management` deployed to `crm_permissions_test`. API and web production builds passed. Full API tests were run and failed in existing employee-permission and route-registry assertions.

## Current completion notes
- Dashboard navigation and the route permission guard both expose `/dashboard/branches` with `branches:read`. The branch API uses `branches:read` / `branches:manage` and tenant identity from the session.
- Existing Internal CRM Organization Admins receive `branches:read ALL` and `branches:manage ALL` from migration `20261223160000_branch_admin_permissions` after it is applied.
- The UI retains branch list/create and adds branch detail, manager, team, area, alias, and pincode editing using the existing branch tables and endpoints.
- Team updates validate active same-organization employees and write an audit event. Branch and area updates also write tenant-scoped audit events.
- Migration `20261223160000_branch_admin_permissions` was not applied in this task because Prisma migration status failed in the schema engine. The previously documented test database deployment is unchanged.
