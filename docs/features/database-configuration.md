# Database configuration
**Status:** In progress | **Last updated:** 2026-12-28 | **Owner area:** Runtime configuration

## 1. What it does
Selects the local PostgreSQL database for development and Neon for production using `NODE_ENV`.

## 2. Who can use it
Developers configuring local environments and operators configuring production deployments.

## 3. Endpoints
No API endpoints.

## 4. Configuration example
- Local development: set `NODE_ENV=development` and configure `LOCAL_DATABASE_URL`.
- Production: set `NODE_ENV=production` and configure `NEON_DATABASE_URL` in the deployment environment.
- The Prisma CLI follows the same selection. `MIGRATION_DATABASE_URL`, when set, overrides the selected URL for migrations.
- `npm run db:setup`, `db:pull` and `db:verify` also need `MIGRATION_DATABASE_URL` (`crm_migrator`), `LOCAL_ADMIN_DATABASE_URL` (local `postgres` user) and `NEON_ADMIN_DATABASE_URL` (Neon owner, direct connection). Keep the two admin URLs out of the API hosting environment.

## 5. Business rules & edge cases
When the environment-specific URL is absent, configuration falls back to `DATABASE_URL` for compatibility. The local example URL uses placeholder credentials and must be adjusted to match the local PostgreSQL installation.

- `db:setup` and `db:pull` refuse any target that is not on localhost, and refuse `NODE_ENV=production`.
- Copies and row counts need an owner or administrator role, because forced row-level security hides rows from `crm_app` and `crm_migrator`.
- Dumps leave out owners and privileges. `applyOwnershipAndGrants` then copies the exact grants from the source. Do not run `prisma/sql/setup-roles.sql` on a database that already has tables: it gives `crm_app` UPDATE and DELETE on the append-only history tables.
- `db:pull` loads into a temporary database and switches only after the copy is complete, so a failed pull leaves local data unchanged.
- Demo data is added only when no other organization exists.
- `prisma/seed.ts` creates the `PLATFORM_ADMIN_*` and `CRM_*` accounts from `.env`. It marks the CRM admin password as permanent, so sign-in does not treat it as an expired temporary password. It connects with `DATABASE_URL`, which must be the `crm_migrator` URL. An existing CRM admin keeps its password; the platform admin password is reset to the `.env` value.

## 6. Error cases
If the selected URL and fallback `DATABASE_URL` are missing, API environment validation fails or the Prisma CLI reports a missing datasource URL. Configure the appropriate URL and restart or rerun the command.

## 7. Files involved
- `.env.example`
- `apps/api/src/lib/load-env.ts`
- `prisma.config.ts`
- `scripts/db/common.mjs`, `setup.mjs`, `pull.mjs`, `verify.mjs`
- `prisma/seed.ts`, `prisma/seed-demo.ts`

## 8. Data / DB tables
No schema or table changes.

## 9. Security notes
Keep Neon credentials in the production deployment's secret environment settings. Do not commit real database credentials.

## 10. How to test
Set the environment-specific URL and `NODE_ENV`, then start the API or run a Prisma command; confirm it connects to the selected database.

## 11. Change history
- 2026-12-12: Added local versus production database URL selection.
- 2026-12-27: Added `db:setup`, `db:pull` and `db:verify`.
- 2026-12-28: Fixed the seeded CRM admin being unable to sign in.
