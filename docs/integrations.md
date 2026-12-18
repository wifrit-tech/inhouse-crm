# Integrations

## Overview

Receives external lead events through a development mock endpoint and verified Meta lead webhooks. Integration connection data and event processing are tenant-scoped.

## Features

- Signed, expiring mock tokens bind development submissions to one organization and connection.
- Meta webhook handshake and signature validation use configured provider secrets.
- Meta events are persisted for asynchronous processing; duplicate events are tracked per connection.
- Integration credentials are encrypted before persistence.

## Endpoints

| Method | Path | Auth/permission | Purpose |
|---|---|---|---|
| GET | `/api/webhooks/meta` | Public; verify token required | Verify the Meta webhook handshake |
| POST | `/api/webhooks/meta` | Public; valid Meta signature required | Accept and persist Meta lead events |
| POST | `/api/webhooks/mock/lead` | Non-production only; signed mock token | Submit a normalized test lead event |

The Meta POST and mock POST webhook paths bypass CSRF validation. Origin validation still applies. The mock route is absent in production.

## Business rules

- Mock tokens must be signed with a configured secret of at least 32 bytes, must not be expired, and must match the submitted connection ID.
- The active connection supplies the organization and provider account identity; request payloads cannot choose the provider account.
- Provider event references are account-scoped and idempotent. Contact matching and lead creation occur within the connection's organization.
- Unknown or inactive connections return a generic not-found result. Credential values are not returned in responses or audit metadata.
- Meta webhook signatures are verified against the exact raw request bytes before JSON processing.

## Test coverage

| Route or behavior | Test file | Status |
|---|---|---|
| Route registration | `apps/api/src/modules/route-registry.test.ts` | Covered |
| Mock route absence in production, token binding, and CSRF exemption | `apps/api/src/modules/integrations/integrations.test.ts` | Covered |
| Mock payload validation and invalid connection-bound token | `apps/api/src/modules/integrations/routes.test.ts` | Partial |
| Meta handshake and exact signature validation | `apps/api/src/modules/integrations/integrations.test.ts`, `apps/api/src/modules/integrations/routes.test.ts` | Partial |
| Ingestion isolation, deduplication, and worker behavior | `apps/api/src/modules/integrations/integrations.test.ts` | Covered at service/worker level |

Successful HTTP ingestion and verified Meta POST delivery remain partially covered.
