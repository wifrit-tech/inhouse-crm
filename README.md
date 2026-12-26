# CRM Application

Multi-tenant CRM workspace with a Next.js web app, Express API, shared Zod contracts, and Prisma/PostgreSQL.

## Quick start for a fresh clone

You need Git, Node.js with npm, and PostgreSQL running on your computer. PostgreSQL must be the same major version as Neon or newer, otherwise `db:pull` stops.

1. Clone the project and switch to the `vanshcrm` branch:

   ```sh
   git clone https://github.com/wifrit-tech/inhouse-crm.git
   cd inhouse-crm
   git switch vanshcrm
   ```

2. Install packages with `npm install`.
3. Copy `.env.example` to `.env` in the project root and fill it in:
   - `LOCAL_ADMIN_DATABASE_URL`: the password of your local `postgres` user.
   - `LOCAL_DATABASE_URL` and `MIGRATION_DATABASE_URL`: choose a password for each role. `db:setup` creates the roles with them.
   - `JWT_*` and `MFA_*`: random values of at least 32 characters.
   - `CLOUDINARY_*`: the API does not start while these are empty. Any text works until you upload student documents.
4. Copy the finished `.env` to `apps/api/.env` as well. The API reads that copy, so repeat this step whenever you change `.env`.
5. Run `npm run db:setup`. It creates the local database, all tables and demo data, and lists the demo logins. Their password is `DEMO_USER_PASSWORD` from `.env`.
6. Optional: run `npm run db:pull` to replace the local data with a copy of Neon. Set `NEON_ADMIN_DATABASE_URL` first.
7. Start the app with `npm run dev` and open http://localhost:3000.

| Command | What it does |
|---|---|
| `npm run db:setup` | Creates the local database, applies migrations and adds demo data. Safe to run again: it keeps existing rows and passwords, and adds no demo data if other organizations exist. |
| `npm run db:pull` | Backs up the local database to `db-backups/`, then replaces it with a copy of Neon. It asks first and only reads from Neon. |
| `npm run db:verify` | Compares local and Neon: tables, row counts, sequences, indexes, constraints, policies and permissions. It changes nothing. |

`db:setup` and `db:pull` refuse to change a database that is not on localhost.

After `db:pull`:

- The local database holds real customer data. Do not share it or its backups.
- Sign in with a production account; the demo logins are gone.
- Set `META_WORKER_ENABLED=false` in `apps/api/.env`, so your computer does not process copied lead events.
- Two-factor sign-in and saved integration credentials work only with the production `MFA_ENCRYPTION_KEY`.
- Files in `apps/api/uploads` are not part of the database and are not copied.

The demo counsellor starts without permissions, like every new counsellor. Sign in as the demo admin and grant them from the employee directory.

## Setup

1. Copy `.env.example` to `.env` and set database and signing secrets. Keep
   `DATABASE_URL` on the `crm_app` runtime role and `MIGRATION_DATABASE_URL`
   on the separate `crm_migrator` role.
2. Create the roles and grants by following
   [Database roles and deployment](docs/database-roles.md).
3. Install packages with `npm install`.
4. Apply migrations with `npm run db:deploy` (uses `MIGRATION_DATABASE_URL`).
5. Start the web and API with `npm run dev`.

The API owns authentication and all data access. Organization identity is resolved from the verified session; clients must never choose the organization scope.

## External lead key deployment guard

External lead references use a versioned, account-scoped key in the existing
`ExternalLeadReference.externalLeadId` column. Before deploying code that uses
these keys, run this read-only check against the target database:

```sql
SELECT count(*) AS legacy_external_lead_references
FROM public."ExternalLeadReference"
WHERE "externalLeadId" NOT LIKE 'v1:%';
```

**Stop the deployment if the count is non-zero.** Do not deploy the new
account-scoped lookup while raw legacy IDs remain; reconcile them before
continuing. There is no legacy raw-ID fallback in runtime ingestion.

## Development integration connection seed

Create or update a non-production integration connection from the repository
root with `npx tsx apps/api/scripts/seed-integration-connection.ts`. Supply
`--organizationId`, `--platform` (`META`, `GOOGLE`, `WHATSAPP`, or `WEBSITE`),
`--externalAccountId`, and `--defaultOwnerId`; `--defaultAssignedToId` and
`--defaultBranchId` are optional. The same values can be supplied through
`SEED_INTEGRATION_ORGANIZATION_ID`, `SEED_INTEGRATION_PLATFORM`,
`SEED_INTEGRATION_EXTERNAL_ACCOUNT_ID`, `SEED_INTEGRATION_DEFAULT_OWNER_ID`,
`SEED_INTEGRATION_DEFAULT_ASSIGNED_TO_ID`, and
`SEED_INTEGRATION_DEFAULT_BRANCH_ID` environment variables. CLI values take
precedence.

Optional credentials use `SEED_INTEGRATION_SECRET` and
`SEED_INTEGRATION_ACCESS_TOKEN` environment variables (or the corresponding
`--secret` and `--accessToken` options). They are encrypted before storage and
never printed. The command uses the selected organization’s tenant context,
updates an existing connection for that organization, and refuses a provider
account already connected to another organization. It refuses to run when
`NODE_ENV=production`. Omitted optional assignment, branch, and credential
values leave existing values unchanged on update.

For Google Ads Lead Form webhooks, seed `--platform GOOGLE` with
`--externalAccountId <form_id>` and `--secret <google_key>`. The form ID and
key are stored as the connection account ID and encrypted secret respectively.
YouTube lead form ads use this same `GOOGLE` connection and webhook; put the
YouTube form ID in `--externalAccountId`.

For generic website lead forms, seed `--platform WEBSITE` with
`--externalAccountId <site_id>` and `--secret <key>`. Send leads to
`POST /api/webhooks/website-leads` with that site ID and key in `X-Webhook-Key`.

For WhatsApp Cloud API webhooks, seed `--platform WHATSAPP` with
`--externalAccountId <phone_number_id>` and `--accessToken <token>`. The phone
number ID selects the connection; the access token is encrypted for storage.

## WhatsApp Click-to-WhatsApp lead webhook

Configure the WhatsApp Cloud API callback URL as
`https://<api-host>/api/webhooks/whatsapp` and subscribe to the `messages`
field. Configure `WHATSAPP_VERIFY_TOKEN` for the GET verification handshake
and `WHATSAPP_APP_SECRET` for POST body signature checks. The POST endpoint
accepts signed webhook payloads, processes messages containing a referral, and
uses the `phone_number_id` to select an active WhatsApp connection. Leads use
the `WHATSAPP` source. The first message text is stored as a sanitized lead
note when present.

## Google Ads Lead Form webhook

Google posts lead form events to `POST /api/webhooks/google-leads`. Each
request authenticates its `form_id` against an active `GOOGLE` integration
connection and validates `google_key` against that connection's encrypted
secret. Use `GOOGLE_COURSE_FIELD_KEYS` to configure comma-separated custom
question column IDs or names mapped into the lead's course field; the default
keys are `course,course_name,interested_course`. Events marked `is_test: true`
are ingested normally and receive a `GOOGLE_TEST` campaign marker.

For local development, set `GOOGLE_LEADS_FORM_ID` and `GOOGLE_LEADS_KEY` in
`.env`, start the API on port 4000, and run from the repository root:

```sh
npx tsx apps/api/scripts/simulate-google-lead.ts
```

The simulator sends a synthetic test event only to localhost, refuses to run
when `NODE_ENV=production`, and never prints the form key.

## Simulate a Meta lead

For local development, set `META_APP_SECRET` in `.env`, run the API on port
4000 with `META_WORKER_ENABLED=false`, and ensure the active Meta connection
uses page/account ID `1475186149012057`. Then run from the repository root:

```sh
npx tsx apps/api/scripts/simulate-meta-lead.ts
```

The script requires `META_WORKER_ENABLED=false`, signs a synthetic leadgen webhook and posts it only to
`http://localhost:4000`. It claims the resulting event and invokes the normal
worker processing path with a fake Graph client, so it does not contact Meta.
The script refuses to run when `NODE_ENV=production` and never prints secret
values. Disabling the API's background Meta worker while simulating ensures it
cannot claim this event with the real Graph client first.

## Lead follow-up lifecycle

`PENDING` follow-ups can be completed, cancelled, or become `MISSED`. A `MISSED` follow-up can be rescheduled back to `PENDING` or cancelled. Cancellation and rescheduling do not change the lead status; both update `Lead.nextFollowUpAt` and write activity/audit records in the same tenant transaction. Rescheduling requires a future date.
