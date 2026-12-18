# Database configuration
**Status:** In progress | **Last updated:** 2026-12-12 | **Owner area:** Runtime configuration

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

## 5. Business rules & edge cases
When the environment-specific URL is absent, configuration falls back to `DATABASE_URL` for compatibility. The local example URL uses placeholder credentials and must be adjusted to match the local PostgreSQL installation.

## 6. Error cases
If the selected URL and fallback `DATABASE_URL` are missing, API environment validation fails or the Prisma CLI reports a missing datasource URL. Configure the appropriate URL and restart or rerun the command.

## 7. Files involved
- `.env.example`
- `apps/api/src/lib/load-env.ts`
- `prisma.config.ts`

## 8. Data / DB tables
No schema or table changes.

## 9. Security notes
Keep Neon credentials in the production deployment's secret environment settings. Do not commit real database credentials.

## 10. How to test
Set the environment-specific URL and `NODE_ENV`, then start the API or run a Prisma command; confirm it connects to the selected database.

## 11. Change history
- 2026-12-12: Added local versus production database URL selection.
