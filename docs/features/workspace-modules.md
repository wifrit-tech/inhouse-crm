# Workspace modules
**Status:** In progress | **Last updated:** 2026-12-14 | **Owner area:** API access control

## 1. What it does
Defines which named application modules are enabled for each organization workspace type, provides a backend guard for module routes, and filters permissions by module.

## 2. Who can use it
Tenant-authenticated requests only. Platform Admin authentication does not provide a tenant organization context and is denied by the guard.

## 3. Endpoints
No production endpoints are mounted for this step. Middleware tests use a test-only route.

## 4. Request / Response examples
No production route behavior is exposed yet. Requests to a guarded unavailable module receive 404.

## 5. Business rules & edge cases
- `SAAS` enables `crm` and `lms`.
- `INTERNAL` enables `crm`, `lms`, and `study_abroad`; `lms` remains a module name only.
- The guard reads workspace type from the database using the organization ID in verified tenant auth context. It does not use request parameters, body, or headers, and does not cache values.
- Tenant authentication loads workspace type once from the database per request and downstream module and permission checks reuse that request context.
- All existing CRM permission codes belong to `crm`. Permission listing, role grants, user role assignment, organization seeding, and request-time checks use the same module mapping.
- Assigning any disabled or unknown permission is rejected before grant rows are changed. Unknown workspace types expose no permissions.
- If an organization changes from `INTERNAL` to `SAAS`, stored Study Abroad grants can remain, but they are omitted from permission responses and denied by request-time checks and future role assignments.
- Missing or unknown workspace types deny access. Database lookup errors go to the existing error handler.

## 6. Error cases
- Missing tenant auth context returns 401.
- A module unavailable to the workspace returns 404.
- Database failures are handled by the existing API error handler.

## 7. Files involved
- `apps/api/src/lib/workspace-modules.ts`
- `apps/api/src/lib/access/permission-modules.ts`
- `apps/api/src/lib/access/role-seed.ts`
- `apps/api/src/middleware/require-auth.ts`
- `apps/api/src/middleware/with-tenant.ts`
- `apps/api/src/modules/roles/service.ts`
- `apps/api/src/modules/auth/routes.ts`
- `apps/api/src/modules/leads/auth.ts` and `service.ts`
- `apps/api/src/middleware/require-module.ts`
- `apps/api/src/middleware/require-module.test.ts`

## 8. Data / DB tables
Reads `Organization.workspaceType`; no schema changes are required. No grants are deleted during a workspace-type change.

## 9. Security notes
Only verified tenant auth claims provide organization scope. Platform Admin context alone cannot access tenant modules. No cache is used.

## 10. How to test
Run `npm run test --workspace=apps/api`.

## 11. Change history
- 2026-12-14: Added the central workspace module map and tenant-authenticated module guard.
- 2026-12-14: Filtered permission listings, assignments, seeding, and request-time authorization by workspace module.
