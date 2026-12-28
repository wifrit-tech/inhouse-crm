# Batches
**Status:** In progress | **Last updated:** 2026-12-28 | **Owner area:** Admissions

## 1. What it does
An Organization Admin groups students who travel together. The Batch tab in the application drawer (`/admissions/applications`) creates a batch and assigns, changes or removes a student's batch. The student sees the batch in their tracker and Updates.

## 2. Who can use it
Organization Admins of INTERNAL workspaces only. The routes check the `batches:*` permission and the Admin role, because Admission accounts also hold `batches:manage`. No grants were changed.

## 3. Endpoints
| Method | Path | Auth | CSRF | Purpose |
|---|---|---|---|---|
| GET | `/api/organization/batches` | Org Admin + `batches:read` | No | List batches with their student count |
| POST | `/api/organization/batches` | Org Admin + `batches:manage` | Yes | Create a batch |
| PUT | `/api/organization/students/:studentId/batch` | Org Admin + `batches:manage` | Yes | Assign or change the batch, or remove it with `null` |

## 4. Request / Response examples
Create: `{ "name": "April 2027", "destination": "Tokyo", "departureDate": "2027-04-02", "capacity": 40 }`. Assign: `{ "batchId": "..." }`. Remove: `{ "batchId": null }`.

## 5. Business rules & edge cases
- The student needs an active registration and a verified registration payment.
- A student is in one batch at a time. Earlier links stay in `BatchStudent` as cancelled, and returning to an earlier batch reopens its link.
- A full batch is refused. The batch row is locked during assignment, so two admins cannot fill the last place twice.
- Batch names are unique in the organization, ignoring case.
- Batches cannot be edited, cancelled or deleted yet.

## 6. Error cases
| Code | Meaning | What to do |
|---|---|---|
| `BATCH_FULL` | No places are left | Choose another batch |
| `BATCH_EXISTS` | The name is taken | Choose another name |
| `NOT_FOUND` | The batch or an eligible student was not found | Check the registration and payment |

## 7. Files involved
- `apps/api/src/modules/batches/{routes,service}.ts`, `apps/api/src/modules/student/staff-routes.ts`
- `apps/web/src/features/admissions/BatchPanel.tsx`

## 8. Data / DB tables
Existing `Batch` and `BatchStudent`. No migration. `Batch` is not in the automatic tenant scoping list, so use `tenantTransaction`; a plain `tenantPrisma.batch` query returns nothing.

## 9. Security notes
Each change writes `batch.created` or `student.batch_assigned`, `student.batch_changed` or `student.batch_removed` to the audit log. The student gets a `student.batch_updated` notification, which Updates shows.

## 10. How to test
`apps/api/src/modules/admissions/shared-applications.integration.test.ts` covers denied roles, other organizations, capacity, changes and removal.

## 11. Change history
- 2026-12-28: Added.
