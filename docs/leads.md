# Leads

## Overview
Tenant-scoped CRM lead lifecycle, follow-ups, activity history, and CSV import.

## Features
Create/list/filter leads, statistics, single and bulk updates, assignment, follow-up scheduling/actions, activity lists, and asynchronous CSV import tracking/download.

## Endpoints
All endpoints require a tenant session and the indicated permission; mutations require CSRF. LOST operations also require `leads:mark-lost`.

| Method | Path | Auth | Purpose |
|---|---|---|---|
| POST | `/api/crm/leads` | `leads:create` | Create a lead |
| GET | `/api/crm/leads` | `leads:read` | List and filter leads |
| GET | `/api/crm/leads/stats` | `leads:read` | Read lead statistics |
| PATCH | `/api/crm/leads/bulk/assign` | `leads:assign` | Bulk assign leads |
| PATCH | `/api/crm/leads/bulk/status` | `leads:update` | Bulk update status |
| PATCH | `/api/crm/leads/:id` | `leads:update` | Update a lead |
| POST | `/api/crm/leads/:id/follow-ups` | `leads:update` | Schedule a follow-up |
| PATCH | `/api/crm/leads/:id/follow-ups/:followUpId` | `leads:update` | Complete, cancel, or reschedule |
| GET | `/api/crm/leads/:id/activities` | `leads:read` | Read activity history |
| GET | `/api/crm/follow-ups` | `leads:read` | List follow-ups |
| POST | `/api/crm/leads/import` | `leads:import` | Queue CSV import |
| GET | `/api/crm/leads/import/jobs` | `leads:import` | List import jobs |
| GET | `/api/crm/leads/import/jobs/:jobId` | `leads:import` | Read job or download error CSV |

## Business rules
Organization and actor IDs derive from the session. Leads and jobs are tenant and record-scope constrained. New manual leads start `NEW`; imports are limited to 5 MB and 5000 rows. Closed leads reject follow-up scheduling; dates must be in the future.

## Test coverage

| Routes or behavior | Test file | Status |
|---|---|---|
| Route registration and unauthenticated access | `apps/api/src/modules/route-registry.test.ts`, `apps/api/src/modules/leads/routes.test.ts` | Partial |
| Lead schemas, response contracts, and scope rules | `apps/api/src/modules/leads/leads-contract.test.ts` | Covered at contract level |
| Follow-up lifecycle and cross-tenant not-found behavior | `apps/api/src/modules/leads/follow-ups.test.ts` | Covered at service level |
| CSV parsing and input edge cases | `apps/api/src/modules/leads/lead-import.test.ts` | Covered at parser level |

Authenticated HTTP success, validation, and permission outcomes remain partially covered.
