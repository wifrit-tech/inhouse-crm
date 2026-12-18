# RLS Foundation Test – College & EmployeeCollegeAccess

**Migration under test:** `20261214120000_foundation_colleges_employee_access`

> ⚠️ Run this ONLY against a **scratch** (throwaway) database.  
> Never point it at `crm_dev` or any shared database.

---

## Prerequisites

- PostgreSQL client `psql` on your PATH  
- `prisma` CLI available (`npx prisma`)  
- Environment variables for the scratch database (see `.env.example`)

---

## Step-by-step (PowerShell)

```powershell
# ── 1. Create a scratch database ──────────────────────────────────────────────
$Env:PGPASSWORD = "<your-postgres-superuser-password>"
psql -U postgres -c "CREATE DATABASE crm_scratch;"

# ── 2. Set passwords for the two application roles ───────────────────────────
$Env:CRM_APP_PASSWORD       = "changeme_app"
$Env:MIGRATION_DB_PASSWORD  = "changeme_migrator"

# ── 3. Run setup-roles.sql to create crm_app and crm_migrator ─────────────────
$Env:PGPASSWORD = "<your-postgres-superuser-password>"
psql -U postgres -d crm_scratch `
     -v CRM_APP_PASSWORD=$Env:CRM_APP_PASSWORD `
     -v MIGRATION_DB_PASSWORD=$Env:MIGRATION_DB_PASSWORD `
     -f prisma/sql/setup-roles.sql

# ── 4. Apply ALL migrations with Prisma (scratch only) ───────────────────────
#    Point DATABASE_URL at the scratch database using crm_migrator credentials.
$Env:DATABASE_URL = "postgresql://crm_migrator:changeme_migrator@localhost:5432/crm_scratch"
npx prisma migrate deploy

# ── 5. Run the RLS test script as the postgres superuser ─────────────────────
#    (the script internally sets LOCAL ROLE crm_app inside transactions)
$Env:PGPASSWORD = "<your-postgres-superuser-password>"
psql -U postgres -d crm_scratch `
     -v ON_ERROR_STOP=1 `
     -f prisma/tests/rls_foundation_test.sql
# Exit code 0 → all tests passed.
# Exit code non-zero → psql prints which assertion failed and stops.

# ── 6. Drop the scratch database when done ───────────────────────────────────
$Env:PGPASSWORD = "<your-postgres-superuser-password>"
psql -U postgres -c "DROP DATABASE crm_scratch;"
```

---

## What the test covers

| # | Scenario |
|---|----------|
| 1.1 | `crm_app` with tenant-A context can SELECT org-A's College |
| 1.2 | `crm_app` with tenant-A context cannot see org-B's College (RLS USING) |
| 1.3 | `crm_app` with tenant-A context can INSERT a College into org-A |
| 1.4 | INSERT with `organizationId = org-B` is rejected (RLS WITH CHECK) |
| 1.5 | `crm_app` with tenant-A context can UPDATE org-A's College |
| 1.6 | UPDATE that moves a row to org-B is rejected (RLS WITH CHECK) |
| 1.7 | `crm_app` with tenant-A context can DELETE org-A's College |
| 1.8 | `crm_app` with tenant-A context can INSERT EmployeeCollegeAccess for A's user + A's college |
| 1.9 | `crm_app` with tenant-A context cannot see org-B's EmployeeCollegeAccess |
| 1.10 | Linking A's college to B's user is blocked by composite FK `(employeeId, organizationId) → User` |
| 2.1 | No tenant context → zero College rows returned |
| 2.2 | No tenant context → zero EmployeeCollegeAccess rows returned |

All tests run inside `BEGIN … ROLLBACK` blocks so the scratch database is left clean.

---

## Notes on `\set ON_ERROR_STOP on`

The script uses `\set ON_ERROR_STOP on`, which causes `psql` to exit with a
non-zero exit code on the first SQL error (including `RAISE EXCEPTION`).  
The `-v ON_ERROR_STOP=1` flag on the command line is equivalent and is
included for redundancy.
