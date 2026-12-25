# CRM UI audit

**Updated:** 2026-12-24

## Current module inventory

The module list below is based on existing Next.js routes and the API module catalog in `docs/features/INDEX.md`. A frontend route's existence does not by itself establish full CRUD coverage.

| Module / area | Frontend status | Backend/API mapping |
|---|---|---|
| Dashboard | Implemented | Lead list and statistics (`/api/crm/leads`, `/api/crm/leads/stats`) |
| Leads | Implemented; review for completeness remains | `/api/crm/leads/*`, imports, `/api/crm/follow-ups` |
| Follow-ups | Implemented in this continuation | `/api/crm/follow-ups`, `/api/crm/leads/:id/follow-ups/:followUpId` |
| Branches | Existing UI | `/api/organization/branches/*` |
| Students | Existing UI | `/api/organization/students*`, student document routes |
| Applications / admissions | Separate staff portal exists | `/api/organization/admissions/*` |
| Colleges | Existing internal and admission portal UI | `/api/organization/colleges/*`, admission college routes |
| Payments | Existing UI | `/api/organization/payments/*`, student payment proof routes |
| Roles and permissions | Existing UI | `/api/roles/*`, employee permission APIs |
| Employees | Navigation exists; no dashboard route found | `/api/organization/employees/*` |
| Reports | Navigation exists; no dashboard route found | Lead statistics endpoint exists; reports API coverage requires further audit |
| Lead imports | Navigation exists; no dashboard route found | `/api/crm/leads/import*` |
| Lookups | Navigation exists; no dashboard route found | `/api/organization/lookups/*` |
| Integrations / webhooks | API module exists; no dashboard route found | `/api/webhooks/*` |
| Platform administration | Platform organization and login routes exist | `/api/platform/*` |
| Student portal | Existing separate portal | `/api/student/*` |
| Authentication, security, notifications | Existing routes/components | `/api/auth/*`, security endpoints, `/api/notifications` |

## Design and integration notes

- `AppShell` and shared UI primitives are in use, with responsive navigation and common table states.
- The internal shell applies permission checks from the current-user response; API authorization remains authoritative.
- API requests use the shared client and cookie session handling. Follow-up writes use the existing CSRF-aware API client.
- Exact module completion requires endpoint-by-endpoint behavior review; this inventory records route presence and known mappings only.
