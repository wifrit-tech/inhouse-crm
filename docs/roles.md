# Roles

## Overview
Tenant-scoped custom role and permission management.

## Features
List permission grants and custom roles, create/update/delete roles, replace grants, and assign a role to an employee.

## Endpoints
All endpoints require a tenant session and `roles:manage`, except assignment, which requires `users:manage`. Mutations require CSRF.

| Method | Path | Auth | Purpose |
|---|---|---|---|
| GET | `/api/roles` | Tenant + `roles:manage` | List permissions and custom roles |
| POST | `/api/roles` | Tenant + `roles:manage` | Create custom role |
| PATCH | `/api/roles/:id` | Tenant + `roles:manage` | Update custom role |
| PUT | `/api/roles/:id/grants` | Tenant + `roles:manage` | Replace role grants |
| DELETE | `/api/roles/:id` | Tenant + `roles:manage` | Delete unused role |
| PUT | `/api/roles/:id/users/:userId` | Tenant + `users:manage` | Assign role to employee |

## Business rules
Grant scopes are `ALL`, `TEAM`, `SELF`, or `NONE`. Roles and employees are resolved within the authenticated organization. A role assigned to employees cannot be deleted.

Built-in role defaults are inserted in bulk and skip grants that already exist, preserving customized grant scopes.

An employee keeps the built-in `role` value separately from `customRoleId`. Login responses, `/api/auth/me`, and the employee directory include the active custom role's `id`, `name`, and `code` for display. Effective permissions come only from that custom role's grants while it is active; the built-in grants are used when there is no active custom role. The dashboard uses the custom role name for display and the `/api/auth/me` permission map for menus and controls.

The shared resolver foundation in `apps/api/src/lib/access/effective-permissions.ts` defines Mode A department defaults, Mode B only-selected grants, custom-role baseline selection, and explicit override precedence. The permission middleware used by tenant and lead routes is marked for route-registry verification. Employee overrides are not persisted or enabled in this stage.

## Lead Manager
Lead Manager is a custom role, not a built-in one, so it appears in the Invite Employee role list. New organizations get it from `apps/api/src/lib/access/lead-manager-role.ts`; `npm run seed:lead-manager-role:local --workspace=apps/api` adds it to existing organizations in local `crm_dev` only. Hosted organizations must add it in Org Hub & Roles. Its code `lead_manager` makes the Lead Dashboard the user's home page (`/`), and no other role sees it. The home dashboard depends on the role; other pages depend on permissions. It has `ALL` scope for `leads:read`, `leads:create`, `leads:update`, `leads:assign`, `leads:mark-lost`, `leads:import`, `leads:export` and `reports:read`. It has no security permissions, so Security & MFA is hidden. An admin can change or delete it, and seeding never overwrites it. A user who manages a branch sees only that branch's leads.

## Workspace permission map

| Module / action | Permission |
|---|---|
| Dashboard lead summaries and Leads | `leads:read` |
| Create leads | `leads:create` |
| Edit leads and manage follow-ups | `leads:update` |
| Assign leads | `leads:assign` |
| Mark leads lost or record a decline outcome | `leads:mark-lost` |
| Clash Leads page and history (INTERNAL workspaces only) | `leads:clash-view` and `leads:read` |
| Batch module (INTERNAL workspaces only) | `batches:read` with scope `ALL`, plus one permission per action; see [Batches](features/batches.md) |
| Reports and lead statistics, including the Lead Manager's dashboard data | `reports:read` |
| Lead imports | `leads:import`; create operations also require `leads:create` |
| Lead exports | `leads:export` |
| Employee directory and invitations | `users:manage` |
| Role settings and permission grants | `roles:manage` |
| Assign custom roles | `users:manage` |
| MFA settings | `security:mfa` |
| List or revoke the current user's sessions | `security:sessions` |

The dashboard reads effective grants from `/api/auth/me`; each API request checks current database grants. Missing custom-role grants do not inherit built-in-role grants. Role settings expose all catalog permissions, defaulting missing entries to `NONE`. The Organization Admin role is omitted from employee role choices.

After deployment, run `npm run db:deploy` to add `security:mfa` and `security:sessions` rows to `RoleGrant` for existing organizations. It uses `ON CONFLICT DO NOTHING`; it does not update existing built-in grant rows or touch `CustomRoleGrant`.

`student:updates:read` was removed on 2026-12-30 because nothing used it. Saved grants may still hold it; they allow nothing, and `withoutRetiredPermissions` lets such a role still be assigned.

`leads:clash-view` is shown as "Clash Leads: View". Only the Organization Admin has it by default; an admin can grant it to other roles. It never opens more leads: results are limited by both this scope and the `leads:read` scope. SAAS workspaces do not list it and cannot grant it.

## Test coverage

| Routes | Test file | Status |
|---|---|---|
| Registration and unauthenticated access | `apps/api/src/modules/route-registry.test.ts`, `apps/api/src/modules/roles/routes.test.ts` | Partial |
| Built-in role grants | `apps/api/src/lib/access/role-seed.test.ts` | Covered at helper level |

Authenticated route success, validation, permission, tenant isolation, and not-found cases remain untested.
