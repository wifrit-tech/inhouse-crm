# CLAUDE.md

Multi-tenant CRM for education consultancies. Tenants are either `SAAS` or `INTERNAL` workspaces, and many rules differ between them.

`codex.md` holds the equivalent rules for Codex. If you change a shared rule here, propose the same change there.

## Restrictions

### Ask first
Do not edit, create or delete files, install packages, or change a database until the user approves a plan (see Workflow). Reading, searching, type checking and running the guarded API tests need no approval.

These need their own explicit approval, even when a plan is already approved:
- Any database write outside the guarded tests: `db:migrate`, `db:deploy`, `db:seed`, `prisma db push`, `prisma migrate reset`, backfills, `seed:*` scripts, or ad hoc SQL. `.env` may point at a hosted database, and `MIGRATION_DATABASE_URL` overrides the local URL.
- `git commit`, `git push`, switching branches, or discarding changes. The working tree often holds uncommitted work that is not yours.
- Adding or upgrading dependencies.
- Changing role grants, permission defaults, or RLS policies.

### Never
- Accept `organizationId` or `ownerId` from client input. They come from the authenticated session only.
- Weaken CSRF, origin checks, tenant isolation, RLS, or permission checks to make something work or a test pass.
- Bypass `assert-test-database.mjs`, or run tests against anything but local `crm_permissions_test`. Do not use `apps/api/.env.test`; it is unsafe.
- Print, copy or commit values from `.env*` files. Use `.env.example` to see which variables exist.
- Log or document keys, tokens, passwords, lead contact data, or request bodies.
- Return invitation tokens, reset tokens, or signed Cloudinary URLs from the API.
- Edit a migration that already exists. Add a new one.
- Hand-edit generated or build output: `apps/api/src/generated/`, `dist/`, `.next/`.
- Run the untracked root scripts (`check-*.js`, `fix-org.js`, `backfill-*.js`, `verify-*.js`, `apply-migration.js`), or touch `backups/`, unless asked.

## Workflow

1. **Load context.** Read `docs/PROJECT_MEMORY.md` and `docs/features/INDEX.md`, then only the feature docs the task touches. Do not rescan the whole repo. If docs and code disagree, trust the code and tell the user.
2. **Plan.** List each file and what changes in it, the risks, any manual steps for the user (env vars, migration, restart), and the docs to update. End by asking for `approve`, `edit: <notes>`, or `cancel`.
3. **Wait** for approval.
4. **Implement** only the approved files, with small diffs that keep existing names and structure. If you need to go beyond the plan, stop and ask.
5. **Verify** with the commands below. Report failures and skipped checks plainly.
6. **Document.** Update the affected `docs/features/*.md`, `INDEX.md` if status or endpoints changed, `docs/PROJECT_MEMORY.md` for lasting facts, and `CHANGELOG.md` under today's date.
7. **Report** what changed, how to test it, and what the user must do now.

If a route, field or requirement cannot be found, say so and ask. Do not guess.

User shortcuts: `status` (summarize memory and features), `plan: <task>` (plan only), `docs` (update docs only), `explain <feature>`, `rescan` (full rescan and memory rebuild).

## Layout

| Path | Contents |
|---|---|
| `apps/api` | Express 5 API, port 4000. Features in `src/modules/<feature>`, shared code in `src/lib` and `src/middleware` |
| `apps/web` | Next.js 15 / React 19 / Tailwind app, port 3000. Routes in `src/app`, feature UI in `src/features` |
| `packages/shared` | Zod schemas and roles shared by both apps (`@crm/shared`) |
| `prisma` | Schema, migrations, seed |

## Commands

Run from the repo root:

```sh
npm run dev                                # web and API
npm run build                              # shared, Prisma client, API, web
npm run lint --workspace=apps/api          # API type check
npm run typecheck --workspace=apps/web     # web type check
npm run lint --workspace=packages/shared   # shared type check
npm test --workspace=apps/api              # guarded; builds, then runs dist/**/*.test.js
```

- The web app has no test script and no ESLint config, so use `typecheck` rather than `next lint`.
- API tests run from compiled `dist`, not through `tsx`. To run one file, from `apps/api`:

```sh
node --env-file=../../.env.test scripts/assert-test-database.mjs ../../.env.test && npm run build && node --env-file=../../.env.test --import=./scripts/test-env-preload.mjs --test dist/modules/<feature>/<name>.test.js
```

## Code conventions

**Tenant data**
- Use `tenantTransaction(organizationId, ...)` or `tenantPrisma` from `apps/api/src/lib/prisma.ts`. Do not query tenant models through the raw `prisma` client.
- Platform admin actions go through `platformTransaction`, which also writes the platform audit log.
- A new tenant table needs `organizationId`, forced RLS, same-organization composite foreign keys, and grants for `crm_app`. Follow a recent migration.
- Write `AuditLog` entries in the same transaction as the change they record.

**Routes and permissions**
- Guard tenant routes with `withTenant("<resource>:<action>")` and respect `req.recordScope` (`ALL`, `TEAM`, `SELF`, `NONE`). Hiding something in the UI is not authorization.
- Adding or removing a route means updating `apps/api/src/modules/route-registry.test.ts`.
- Student accounts may only reach `/api/student` and `/api/auth`. Accounts with the `ADMISSION` role are limited by `admission-role-boundary.ts`. Keep both boundaries intact.
- Every POST, PUT, PATCH and DELETE needs CSRF validation. Webhook exemptions are exact method and path matches.

**Errors**
- Use `sendError` from `apps/api/src/lib/errors.ts`. Messages are plain language and tell the user what to do; avoid terms such as JWT, CSRF or token.

**TypeScript**
- API relative imports end in `.js`; imports inside `packages/shared` end in `.ts`.
- `apps/web` uses Zod 3, while the API and shared package use Zod 4. Check which one applies before using version-specific APIs.
- Web requests go through `apps/web/src/lib/api-client.ts`.

**Tests**
- Keep API tests next to the code as `*.test.ts`. Permission or tenant changes need a test showing that the wrong role or organization is denied.
