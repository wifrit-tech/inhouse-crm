# External Lead Ingestion

**Status:** In progress | **Last updated:** 2026-12-09 | **Owner area:** integrations

## 1. What it does

Receives normalized external lead events, deduplicates them within a CRM organization, and creates or associates leads transactionally. Google Ads and YouTube Lead Form payloads use the existing Google endpoint; the current payload has no YouTube discriminator, so campaign mapping remains Google. Generic website forms use a separate key-authenticated endpoint and WEBSITE connection.

## 2. Who can use it

The mock endpoint exists only outside production. It requires a development mock token signed with `INTEGRATION_MOCK_SECRET` (at least 32 bytes) and is rate limited. Google Ads Lead Form requests authenticate with the `google_key` configured as the encrypted secret on an active `GOOGLE` connection whose external account ID is the payload `form_id`. WhatsApp Cloud API requests authenticate by webhook signature and map the payload `phone_number_id` to an active `WHATSAPP` connection.

## 3. Endpoints

| Method | Path                          | Auth                                                               | CSRF                             | Purpose                                                                                            |
| ------ | ----------------------------- | ------------------------------------------------------------------ | -------------------------------- | -------------------------------------------------------------------------------------------------- |
| POST   | `/api/webhooks/meta`          | HMAC-SHA256 signature using `META_APP_SECRET`                      | Exempt on this exact method/path | Receive signed Meta lead events; limited to 300 requests per minute.                               |
| POST   | `/api/webhooks/mock/lead`     | Signed mock token; non-production only                             | Exempt on this exact method/path | Submit a local test event using an active connection.                                              |
| POST   | `/api/webhooks/google-leads`  | Form key matched against encrypted connection secret               | Exempt on this exact method/path | Ingest Google Ads and YouTube lead form leads through the shared GOOGLE connection.                |
| POST   | `/api/webhooks/website-leads` | `X-Webhook-Key` matched against the encrypted secret for `site_id` | Exempt on this exact method/path | Ingest generic website leads through a WEBSITE connection.                                         |
| GET    | `/api/webhooks/whatsapp`      | Verify token (`WHATSAPP_VERIFY_TOKEN`)                             | GET is safe; no CSRF validation  | Complete the WhatsApp webhook verification handshake.                                              |
| POST   | `/api/webhooks/whatsapp`      | HMAC-SHA256 signature using `WHATSAPP_APP_SECRET`                  | Exempt on this exact method/path | Process signed Click-to-WhatsApp messages with referrals; 1 MB body limit and 300 requests/minute. |

## 4. Request / Response examples

The request includes `connectionId`, `platform`, `externalLeadId`, `name`, optional `phone`/`email`, optional course/campaign, optional `purpose`/`purposeNote`, and optional `rawMeta`. Purpose defaults to `COURSE_ENQUIRY`; `OTHER` requires `purposeNote`. The response reports `CREATED`, `MATCHED_EXISTING`, `IGNORED_DUPLICATE_EVENT`, or `REJECTED_INVALID`, with a lead ID only when applicable.

## 5. Business rules & edge cases

- Phone and email use the shared lead normalization helpers; a valid phone or email is required.
- A repeated event is deduplicated by a versioned key derived from platform, the active connection's stored provider account ID, and the provider lead ID. The key is stored in `ExternalLeadReference.externalLeadId`; raw legacy IDs are not used as a fallback.
- Matching contacts are associated with an external reference and receive one `UPDATED` activity plus audit entry.
- In INTERNAL workspaces a matching contact is also recorded as a clash attempt (see [Lead management](leads-management.md)). A webhook sent twice is not counted. SAAS workspaces are unchanged.
- New leads use the connection's organization-bound defaults and receive a pending CALL follow-up when assigned.
- `META`, `GOOGLE`, and `WHATSAPP` map to `META_ADS`, `ADS`, and `WHATSAPP` lead sources respectively.
- WhatsApp only ingests messages containing a referral. Campaign is `whatsapp:<ad_id>` or `whatsapp:unknown`; duplicate message IDs are idempotent through the shared external-lead ingestion flow. The first message text is sanitized, truncated, and stored as a lead note when present.

## 6. Error cases

Invalid mock payloads return `REJECTED_INVALID`. The Google webhook returns the same generic `401` response for unknown/inactive forms, undecryptable stored secrets, and mismatched keys; malformed JSON/schema returns `400`, and unexpected processing errors return `500` for provider retry. WhatsApp signature failures return `401`; unknown/inactive phone-number connections, messages without referrals, rejected contacts, and duplicates are acknowledged with `200 { success: true }`.

## 7. Files involved

- `prisma/schema.prisma` and the integration-connection migration (pending application approval)
- `apps/api/src/modules/integrations/`
- `apps/api/scripts/simulate-google-lead.ts`
- `apps/api/src/modules/leads/service.ts`
- `apps/api/src/index.ts`
- `packages/shared/src/roles.ts`

## 8. Data / DB tables

Uses `IntegrationConnection`, `ExternalLeadReference`, `Lead`, `LeadActivity`, `LeadFollowUp`, and `AuditLog` under organization RLS. Google lead references use the existing account-scoped `v1:` key via `ingestExternalLead`; the webhook does not build inline keys. Connection credential values are encrypted before persistence fields are built and are excluded from responses and audit metadata.

## 9. Security notes

- The mock token is an HMAC-signed, expiring organization/connection binding. The endpoint rate-limits requests and is not registered in production.
- The Meta POST webhook is limited to 300 requests per minute before signature verification; the GET verification handshake is not rate limited.
- The WhatsApp POST webhook verifies the raw body signature before parsing, has a 1 MB body limit, and is limited to 300 requests per minute. Logs include only statuses and hashes of provider IDs; message text is never logged.
- Only the exact POST methods for `/api/webhooks/mock/lead`, `/api/webhooks/meta`, `/api/webhooks/google-leads`, and `/api/webhooks/whatsapp` bypass the global CSRF check. GET verification handshakes are safe methods; origin validation remains active.
- Ingestion re-loads an active connection inside the organization-scoped transaction. Owner, assignee, and branch membership validation remains mandatory.
- Provider signature verification is required before adding any production webhook endpoint.
- Google webhook tenant resolution searches active organizations under tenant context using only `form_id`; payload organization/account fields are ignored. `google_key` is compared using fixed-length SHA-256 digests and is never included in logs or responses.
- Google request JSON is capped at 32 KB; the route is rate limited. Test submissions are ingested normally and marked with `GOOGLE_TEST` in the campaign value.
- Website requests are capped at 32 KB and rate limited to 300 per minute. An active WEBSITE connection must match `site_id`; authentication failures share one generic 401 response. The key is compared using SHA-256 digests, and logs contain statuses and hashed identifiers only.
- Website contact data is normalized before ingestion. Missing contact or invalid phone is acknowledged without creating a lead; campaigns use `website:<campaign>` or `website:direct`.
- The webhook payload cannot select the provider account. The account-scoped key uses the active `IntegrationConnection.externalAccountId` loaded inside the tenant transaction; unknown payload fields remain rejected by strict Zod schemas.
- Before deployment, run the legacy-reference count guard in the repository README. A non-zero count blocks deployment; runtime does not fall back to raw IDs.

## 10. How to test

Run `npm test --workspace=apps/api` with the required API test environment. Integration tests cover account-scoped repeat-event idempotency, matching, invalid contacts, assigned follow-ups, tenant isolation, credential encryption, mock authorization, Google key matching and form isolation, website key matching and deduplication, WhatsApp signatures/referral mapping, and route registration. Seed a Google or YouTube connection with `--platform GOOGLE --externalAccountId <form_id> --secret <google_key>`, a website connection with `--platform WEBSITE --externalAccountId <site_id> --secret <key>`, or a WhatsApp connection with `--platform WHATSAPP --externalAccountId <phone_number_id> --accessToken <token>`.

## 11. Change history

- 2026-12-05: Added a tenant-scoped development seed CLI for integration connections; it encrypts optional credentials and refuses production or cross-organization provider-account overwrite.
- 2026-12-05: Added draft external lead ingestion and a non-production mock endpoint. Database migration application is pending separate approval.
- 2026-12-05: External lead idempotency keys now include the active provider account; deployment must stop if the legacy-reference guard is non-zero.
- 2026-12-09: Added redacted stage diagnostics for local Meta lead simulation; no request bodies or credentials are included.
- 2026-12-09: Added authenticated Google Ads Lead Form ingestion and a local test simulator using existing tenant-scoped ingestion.
- 2026-12-09: Documented that YouTube lead form ads use the existing GOOGLE webhook and connection, with the form ID as `--externalAccountId`.
- 2026-12-10: Added the key-authenticated generic WEBSITE lead webhook using shared tenant-scoped ingestion.
