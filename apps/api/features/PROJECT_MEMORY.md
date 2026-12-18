# API Project Memory

**Verified:** 2026-12-09

## Stack and layout

- Express API with TypeScript in `apps/api`; Next.js app in `apps/web`.
- Prisma schema is in `prisma/schema.prisma`; shared Zod contracts are in `packages/shared`.
- API modules, route handlers, and colocated tests live under `apps/api/src/modules`.
- API startup, middleware, and router mounting are in `apps/api/src/index.ts`.
- OpenAPI source is `apps/api/src/config/swagger.ts`.

## Authentication and tenant scope

- Tenant authentication uses HttpOnly cookies, CSRF double-submit protection, and optional MFA.
- Platform administrator sessions use separate cookies and routes under `/api/platform`.
- Tenant organization context comes from the authenticated session. Tenant database work uses the established tenant transaction and PostgreSQL row-level security.
- State-changing authenticated requests require the CSRF cookie and matching `X-CSRF-Token`; integration webhook exemptions are exact method/path checks.

## Route areas

| Area | Mounted paths | Reference |
|---|---|---|
| System and API documentation | `/api/health`, `/api/csrf`, `/api-docs.json` | `docs/core.md` |
| Organization authentication and sessions | `/api/auth` | `docs/auth.md` |
| Roles | `/api/roles` | `docs/roles.md` |
| Platform authentication and organizations | `/api/platform` | `docs/platform.md` |
| Organization employee directory | `/api/organization/employees` | `docs/employees.md` |
| CRM leads and follow-ups | `/api/crm/leads`, `/api/crm/follow-ups` | `docs/leads.md`, `docs/leads-api.md` |
| External integrations | `/api/webhooks` | `docs/integrations.md`, `docs/features/integrations.md` |

The CRM leads router exposes the 13 handlers covered by `apps/api/src/modules/route-registry.test.ts`.

## Integrations

- Google Ads and YouTube lead forms use the same `POST /api/webhooks/google-leads` endpoint and `GOOGLE` connection. Configure the form ID as `IntegrationConnection.externalAccountId`; the webhook payload's `form_id` must match it.
- The Google webhook validates `google_key` against the active connection's encrypted secret, maps accepted leads into shared ingestion, and tags test submissions with `GOOGLE_TEST`.
- Meta lead events use the signed webhook and asynchronous worker. WhatsApp messages use the signed webhook handler.
- Shared external lead ingestion performs tenant-scoped validation, matching, and deduplication using an account-scoped external reference.
- Integration seed command: `npx tsx apps/api/scripts/seed-integration-connection.ts` (non-production only).

## Verification commands

- API typecheck/lint: `npm run lint --workspace=apps/api`
- API tests: `npm test --workspace=apps/api` (loads `apps/api/../../.env.test` through the package script).
- Workspace build: `npm run build`
