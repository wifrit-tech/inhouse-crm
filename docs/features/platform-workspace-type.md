# Platform Admin workspace type
**Status:** In progress | **Last updated:** 2026-12-14 | **Owner area:** Platform administration

## 1. What it does
Shows each organization's workspace type in the Platform Admin portal, lets an administrator choose a type when creating an organization, and provides a confirmed action to change an existing organization's type.

## 2. Who can use it
Platform administrators with an authenticated platform session.

## 3. Endpoints
| Method | Path | Auth | CSRF | Purpose |
|---|---|---|---|---|
| GET | `/api/platform/organizations` | Platform session | No | List organizations including workspace type |
| POST | `/api/platform/organizations` | Platform session | Yes | Create an organization with optional workspace type (defaults to `SAAS`) |
| PATCH | `/api/platform/organizations/:id/workspace-type` | Platform session | Yes | Change workspace type |

## 4. Request / Response examples
Workspace type values are `SAAS` and `INTERNAL`. The portal uses the existing API conflict message if an `INTERNAL` workspace already exists.

## 5. Business rules & edge cases
- Changing to `INTERNAL` conflicts if another organization is already `INTERNAL`.
- Changing to `SAAS` disables Study Abroad module access. Stored Study Abroad grants may remain but are denied while the organization is `SAAS`.
- The portal confirmation explains the effect before submitting a change.

## 6. Error cases
- `409 INTERNAL_WORKSPACE_EXISTS` displays the API message that an INTERNAL workspace already exists.

## 7. Files involved
- `apps/web/src/app/platform/organizations/page.tsx`
- `apps/web/src/lib/crm-workspace.ts`
- `apps/api/src/modules/platform/service.ts`

## 8. Data / DB tables
Uses the existing `Organization.workspaceType` field; no migration is required.

## 9. Security notes
The portal calls existing platform-authenticated endpoints. It does not change workspace type without an explicit user action and confirmation.

## 10. How to test
Use a platform administrator session to list organizations, create with either type, and change a type. Attempting to create a second `INTERNAL` organization should display the API conflict message.

## 11. Change history
- 2026-12-14: Added workspace type display, create selection, and confirmed change action.
