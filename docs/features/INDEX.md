# Feature and API Documentation Index

| Area                            | Status      | Main endpoint(s)                             | Documentation                                                                                         |
| ------------------------------- | ----------- | -------------------------------------------- | ----------------------------------------------------------------------------------------------------- |
| Authentication and sessions     | In progress | `/api/auth/*`                                | [Authentication](authentication.md), [API notes](../auth.md)                                         |
| Role management                 | In progress | `/api/roles/*`                               | [Roles](../roles.md)                                                                                  |
| Platform administration         | In progress | `/api/platform/*`                            | [Platform administration](../platform.md)                                                             |
| Platform Admin workspace type   | In progress | `/api/platform/organizations`                | [Workspace type controls](platform-workspace-type.md)                                                  |
| Employee Management (with Add Employee), employee directory and permissions | In progress | `/api/organization/employees`, `/api/organization/employees/*` | [Employee directory](organization-employees.md), [API module notes](../employees.md) |
| College management               | Completed   | `/api/organization/colleges/*`                | [College management](colleges.md)                                                                       |
| Admission portal                  | In progress | `/api/organization/admissions/*` (including grouped `/portal/*` routes), `/api/organization/payments/:paymentId/verify` (ADMISSION API boundary is assigned-only; Admin retains assignment management) | [Admission portal](admission-portal.md) |
| Admission Agents and Agent Students | In progress | `/api/organization/admissions/agents*`, `/api/organization/admissions/agent-students*` | [Admission Agents](admission-agents.md) |
| Lookup values                     | In progress | `/api/organization/lookups/*`                  | [Lookup values](lookups.md)                                                                              |
| Dropdown options | Phases 1 to 3 of 6 built (admission, lead and payment dropdowns), not live yet | `/api/organization/dropdowns/*` | [Dropdown options](dropdowns.md) |
| Custom fields (lead, application and Cons Fee payment forms), and renaming and hiding the CRM's own fields | Built (phases 4 and 4B), not live yet | `/api/organization/custom-fields/*`, `/api/organization/admissions/applications/:id/custom-fields` | [Custom fields](custom-fields.md) |
| Layouts: columns and their order on ten list pages | Built (phase 5), not live yet | `/api/organization/layouts/*` | [Layouts](layouts.md) |
| Student document uploads and previews | In progress | `/api/student/me/documents` (memory upload), `/api/organization/students/:studentId/documents/:documentId/file`, `/api/crm/leads/students/document` | [Student documents](student-documents.md) |
| Student portal | In progress | `/api/student/me/*` (including `/updates` and `/payments`) | [Student portal](student-portal.md) |
| Batches (with visa countdown and luggage) | In progress | `/api/organization/batches/*`, `/api/organization/students/:studentId/batch` | [Batches](batches.md) |
| Student registration management | In progress | `/api/organization/students`, `/api/organization/students/:id`, `/api/organization/students/:studentId/documents/:documentId/file`, registration cancellation/restoration | [Student registration](student-registration.md) |
| Payment verification | In progress | `/api/student/me/payments/proof`, `/api/organization/payments/*` | [Payment verification](payment-verification.md) |
| Registration payment (Payment section, Payment Attempts, Receiving Accounts) | Built, not live yet | `/api/student/me/registration-payment*`, `/api/organization/payments/attempts`, `/api/organization/payments/accounts*` | [Registration payment](registration-payment.md) |
| Razorpay payment links | Closed for new links | `/api/organization/students/:studentId/payment-links*`, `/api/student/me/payment-link/check`, `/api/webhooks/razorpay` | [Razorpay payments](razorpay-payments.md) |
| Accounts portal | In progress | Uses `/api/organization/payments/*` | [Accounts portal](accounts-portal.md) |
| Consultancy fees (Student Consultancy List, Fees Receivable, Cons Fee, Manage Ledgers, Statement, Student Receipts, Refunds, Cancelled Students) | Built, not live yet | `/api/organization/consultancy/*` | [Consultancy fees](consultancy.md) |
| Documents (two-level verification and reports; soft copies only) | Built, not live yet | `/api/organization/documents/*` | [Documents](documents.md) |
| Hard Copy (paper documents of registered students) | Built, not live yet | `/api/organization/hard-copies/*` | [Hard Copy](hard-copies.md) |
| Document Handover (paper documents back to the student, with signatures) | Built, not live yet | `/api/organization/document-handovers/*` | [Document Handover](document-handover.md) |
| Admission Cell (1st and 2nd College Apply) | Built, not live yet | `/api/organization/admission-cell/*` | [Admission Cell](admission-cell.md) |
| Live refresh | In progress | None (web only) | [Live refresh](live-refresh.md) |
| In-app notifications | In progress | `/api/notifications` | [Notifications](notifications.md) |
| Lead management                 | In progress | `/api/crm/leads/*` (with Clash Leads, Lead Report and reminders), `/api/crm/follow-ups` | [Lead management](leads-management.md), [API module notes](../leads.md), [Leads API](../leads-api.md) |
| External lead integrations      | In progress | `/api/webhooks/*`                            | [Integrations](integrations.md), [API module notes](../integrations.md)                               |
| Core API                        | In progress | `/api/health`, `/api/csrf`, `/api-docs.json` | [Core API](../core.md)                                                                                |
| Database configuration          | In progress | Runtime / Prisma CLI                         | [Database configuration](database-configuration.md)                                                   |

For the API module documentation catalog, see [docs/README.md](../README.md). Statuses reflect the documentation's stated test coverage; they do not mean every endpoint has complete end-to-end tests.
| Branch management and lead distribution | In progress | `/api/organization/branches/*` | [Branch management](branch-management.md) |
