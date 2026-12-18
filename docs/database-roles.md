# Database roles and deployment

The API connects through `DATABASE_URL` as `crm_app`. This role must be a
non-superuser, have `NOBYPASSRLS`, and own no application tables. Prisma deploy
migrations connect through `MIGRATION_DATABASE_URL` as `crm_migrator`; this
role owns schema objects so migrations can alter them. Neither URL belongs in
source control.

## Local development

1. Create a local database and an administrative connection with permission
   to create roles and transfer ownership of its existing objects.
2. Set `CRM_APP_PASSWORD` and `MIGRATION_DB_PASSWORD` in the shell, then run
   `psql "$ADMIN_DATABASE_URL" -v ON_ERROR_STOP=1 -f prisma/sql/setup-roles.sql`.
   The script contains no passwords. It creates/updates the roles, transfers
   existing public tables, sequences and enum/domain types to `crm_migrator`,
   grants API CRUD and sequence usage privileges, and sets default privileges
   for objects created by the migrator.
3. Put the `crm_app` connection in `DATABASE_URL` and the `crm_migrator`
   connection in `MIGRATION_DATABASE_URL` in the repository root `.env`. If
   `apps/api/.env` exists, its `DATABASE_URL` must also use `crm_app`, because
   the API workspace loads its local env file when started from that folder.
4. Run `npm run db:deploy`, then `npm run dev`.

To create new migrations with `npm run db:migrate`, also set
`MIGRATION_SHADOW_DATABASE_URL` to a separate empty database accessible to
`crm_migrator`. Run the role script against that shadow database once to grant
the migrator schema creation rights. The runtime role does not need access to
the shadow database. `migrate deploy` does not use the shadow URL.

For a brand-new schema, run the role script first; migrations create schema
objects as `crm_migrator`.

## Production

Store only the `crm_app` `DATABASE_URL` in the API runtime secret store. Do not
provide a migrator or administrative URL to the running API. Provide
`MIGRATION_DATABASE_URL` only to the protected deployment/CI migration job,
run `npx prisma migrate deploy`, and remove that secret from the job after
deployment. Provision roles and ownership through the database administrator
using `prisma/sql/setup-roles.sql`; set both password environment variables in
the provisioning environment. Keep TLS and provider-specific connection
options in each URL as required by the host.

## Platform administrator actions

Platform organization listing, provisioning and status changes verify the
authenticated active platform session again inside a transaction. Only then
does that transaction set local `app.platform_admin*` settings. RLS accepts
this context only while the matching admin and unrevoked, unexpired session
remain active. Each action writes a `PlatformAuditLog` entry in the same
transaction; failed operations are logged separately after the operation
rolls back.
