# Leads API

The tenant-scoped Leads API is available at `/api/crm/leads`. It uses the authenticated organization and existing PostgreSQL RLS context; clients must not send `organizationId`.

All success responses use `{ "success": true, "message": "...", "data": ... }`. Errors use `{ "success": false, "message": "...", "code": "..." }`, with `errors` for field validation and `existingLeadId` only when the caller can read the duplicate lead. Requests that change data require the existing CSRF cookie/header pair. Swagger UI and JSON remain at `/api-docs` and `/api-docs.json`.

## Routes

| Method  | Path                           | Permission        |
| ------- | ------------------------------ | ----------------- |
| `POST`  | `/api/crm/leads`               | `leads:create`    |
| `GET`   | `/api/crm/leads`               | `leads:read`      |
| `GET`   | `/api/crm/leads/:id`           | `leads:read`      |
| `PATCH` | `/api/crm/leads/:id`           | `leads:update`    |
| `PATCH` | `/api/crm/leads/:id/assign`    | `leads:assign`    |
| `PATCH` | `/api/crm/leads/:id/mark-lost` | `leads:mark-lost` |
| `POST`  | `/api/crm/leads/:id/notes` | `leads:update` |
| `GET`   | `/api/crm/leads/:id/notes` | `leads:read` |
| `GET`   | `/api/crm/leads/:id/activities` | `leads:read` |
| `POST`  | `/api/crm/leads/:id/follow-ups` | `leads:update` |
| `PATCH` | `/api/crm/leads/:id/follow-ups/:followUpId/complete` | `leads:update` |
| `GET`   | `/api/crm/follow-ups` | `leads:read` |

`SELF` reads leads where the caller is owner or assignee. `TEAM` includes the caller and users in their reporting tree. `ALL` covers the organization; `NONE` is forbidden. An out-of-scope or other-organization lead ID returns the same 404.

## Create

Required: `name`. Optional: `phone`, `email`, `course`, `source`, `campaign`, `branchId`, `ownerId`, `assignedToId`, `status`.

`source`: `MANUAL`, `WEBSITE`, `ADS`, `WHATSAPP`, `META_ADS`, `REFERRAL`, `OTHER`. `status`: `NEW`, `CONTACTED`, `QUALIFIED`, `FOLLOW_UP`, `CONVERTED`, `LOST`. Phone digits and email case/whitespace are normalized for duplicate detection. The owner defaults to the caller. Owner and branch must be in the current organization; an assignee must be an active employee. Duplicate active phone/email returns 409, with an existing ID only when it is readable to the caller.

## List and details

List accepts `page` (default 1), `limit` (default 20, maximum 100), `search`, `status`, `source`, `campaign`, `branchId`, `assignedToId`, `sortBy` (`createdAt` or `nextFollowUpAt`) and `sortOrder` (`asc` or `desc`). It returns `{ items, total, page, limit }` in `data`.

Details return the lead with assignment history, notes, activities and follow-ups. Related user objects expose only their ID, name and email.

## Update, assignment and lost status

`PATCH /:id` accepts only `name`, `phone`, `email`, `course`, `source`, `campaign`, `status` (anything except `LOST`), and `nextFollowUpAt`. Organization, creator and assignee are not update fields. Updates record activity and an audit diff.

`PATCH /:id/assign` requires `{ "assignedToId": "..." }` and optionally accepts a `reason`. The target must be an active same-organization employee; assigning to the current employee returns 400. Lead update, assignment history, activity and audit entry are transactional.

`PATCH /:id/mark-lost` requires `{ "lostReason": "..." }`. Repeating the operation returns 409. The status, lost reason/time, activity and audit entry are transactional.

## Notes, activities and follow-ups

`POST /api/crm/leads/:id/notes` requires `{ "content": "..." }`. Content is trimmed, required and limited to 2000 characters. The author comes from the session. Notes can be listed newest first with `GET /:id/notes?page=1&limit=20`; they cannot be edited or deleted. Creating a note writes a `NOTE_ADDED` activity and an audit record in the same tenant transaction.

`GET /:id/activities?page=1&limit=20&type=NOTE_ADDED` returns the newest activity records and optionally filters by activity type.

`POST /:id/follow-ups` requires a future ISO date-time, for example `{ "scheduledAt": "2026-12-10T12:00:00.000Z" }`. The follow-up is assigned to the signed-in counsellor. Scheduling writes a `FOLLOW_UP_SET` activity and audit record and synchronizes `Lead.nextFollowUpAt` to the earliest pending follow-up. Scheduling does not change the lead status. LOST and CONVERTED leads return `409 LEAD_CLOSED`.

`PATCH /:id/follow-ups/:followUpId/complete` requires `{ "outcome": "..." }` with a maximum of 500 characters. Completion time is set by the server. The activity uses type `UPDATED` with metadata action `FOLLOW_UP_COMPLETED`, since that is the available activity enum. It also writes an audit record and recalculates `nextFollowUpAt`; all changes commit in one tenant transaction. Repeated completion returns `409 FOLLOW_UP_ALREADY_COMPLETED`.

`GET /api/crm/follow-ups` supports `page`, `limit`, `bucket` (`today`, `overdue`, or `upcoming`), `employeeId` (counsellor), `status` (`PENDING` or `COMPLETED`), and ISO `from`/`to` date-time filters. Buckets use UTC and show pending follow-ups. Every result includes lead ID, name, phone, status and `isOverdue`. Results use the same SELF/TEAM/ALL/NONE lead visibility scope as the other lead routes.

## Verification

The API package tests run with `npm run test --workspace=apps/api`, including lead contract and follow-up unit tests. Tenant database tests need a local PostgreSQL test database and the separately documented `test:tenant-db` command. Do not point database integration tests at production.
