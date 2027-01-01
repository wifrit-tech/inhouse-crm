# Batches
**Status:** In progress | **Last updated:** 2026-12-31 | **Owner area:** Admissions

## 1. What it does
Groups students who travel together. The Batch heading in the sidebar has four pages:

| Page | Address | Shows |
|---|---|---|
| Batch Dashboard | `/batches/dashboard` | Totals and all batches. Create, edit, delete, history, students, permissions |
| Batch Apply | `/batches/apply` | Paid students with a college application. Select those without a batch and apply one |
| Batch Assign List | `/batches/assigned` | Students in a batch whose documents are not all complete |
| Batch Final List | `/batches/final` | Students with invitation `RECEIVED`, visa `RECEIVED` and flight ticket `BOOKED`, or an added option that works like it |

Admission staff use the same pages at `/admission-portal/batches/*`. The Batch tab in the application drawer still sets one student's batch, for the Organization Admin only.

## 2. Who can use it
INTERNAL workspaces only. An Organization Admin always has full access. Nobody else has any until an Admin ticks permissions for them under Permissions on the Batch Dashboard.

| Permission | Allows |
|---|---|
| `batches:read` (View) | Opens the module. Shows every batch and the students in it, with their invitation, visa and ticket files |
| `batches:create`, `batches:edit`, `batches:delete` | Create, edit and delete batches |
| `batches:add-students`, `batches:remove-students` | Add or remove students. Add Students also allows Add Luggage |
| `batches:apply` | The Batch Apply page, which also shows students who are not in a batch |
| `batches:export` | Excel, CSV and PDF export |

Every action also needs View, and a permission counts only with scope `ALL`. "Who Manage" is only a name and gives no permission. Only an Admin can set it, see the employee list, or see the permission history.

## 3. Endpoints
All paths start with `/api/organization/batches` unless shown in full.

| Method | Path | Permission besides View | CSRF | Purpose |
|---|---|---|---|---|
| GET | `/` | | No | Batches, with filters and pages |
| GET | `/summary` | | No | Dashboard totals |
| GET | `/reference-data` | | No | Names for filters and forms |
| GET | `/students/assigned`, `/students/final` | | No | Assign List and Final List |
| GET | `/students/apply` | Batch Apply | No | Batch Apply list |
| GET | `/students/:studentId/files/:kind` | | No | `invitation`, `visa` or `ticket` file of a student in a batch |
| GET | `/export/batches`, `/export/assigned`, `/export/final` | Export | No | File with all matching rows |
| GET | `/export/apply` | Export and Batch Apply | No | The same for Batch Apply |
| GET | `/:batchId/history` | | No | Who changed the batch and its students |
| GET | `/:batchId/eligible-students` | Add Students | No | Students for the batch, with the reason when the visa does not allow it |
| GET | `/permission-history` | Org Admin only | No | Who changed batch permissions |
| POST | `/` | Create | Yes | Create a batch |
| PUT | `/:batchId` | Edit | Yes | Update a batch |
| DELETE | `/:batchId` | Delete | Yes | Delete an empty batch |
| POST | `/:batchId/students` | Add Students or Batch Apply | Yes | Add up to 100 students |
| POST | `/:batchId/students/:studentId/luggage` | Add Students | Yes | Mark luggage as added, once |
| POST | `/:batchId/students/remove` | Remove Students | Yes | Remove up to 100 students |
| PUT | `/api/organization/students/:studentId/batch` | Org Admin and `batches:manage` | Yes | Application drawer: set, change or clear one student's batch |

## 4. Request / Response examples
- Create or update: `{ "batchNo": "13", "name": "SAMARA 8th BATCH", "collegeId": "...", "departureDate": "2026-12-22", "flyStatus": "NOT_FLY", "managedById": null, "destination": null, "capacity": null }`. Only an Admin may send a changed `managedById`.
- Add or remove: `{ "studentIds": ["..."] }`.
- Lists take `page`, `pageSize` (up to 100), `sort`, `order`, `search` and filters. Several IDs are separated by commas. An unknown query field is refused.
- Export: `?format=xlsx&columns=fullName,batch` with the same filters.

## 5. Business rules & edge cases
- Batch Date is the `departureDate` column. Batch No and Batch Name are unique in the organization, ignoring case.
- A student needs an active registration, a verified registration payment and an active application to the batch's college, and can be in one batch at a time. To move a student, remove them first. Only the application drawer can move a student directly.
- Adding is all or nothing. The batch row is locked, so two people cannot fill the last place twice.
- Removing a student only closes the batch link. The student stays unchanged. Returning to an earlier batch reopens its link.
- A batch with students cannot be deleted. Deleting an empty batch also deletes its closed links, after copying them to the audit log.
- The college of a batch can change only if every student in it applied to the new college. Older batches without a college must get one before students can join.
- The list a student is on is worked out on every read, so nothing has to be moved. The invitation and visa come from the application to the batch's college.
- **Two dates.** "May enter from" in the Invitation column is the day the student may enter the country. "Entry" in the Visa column is the day the visa was received (`visaReceivedOn`), and the countdown starts from it.
- **Visa countdown.** The visa is valid for 90 days from the entry date. The days left are worked out on every read for today in India, so nothing has to run to lower them. The only rules are in `admissions/visa-validity.ts`.
- **45-day limit.** Day 44 after the entry date is the last day to fly. From day 45 luggage and joining a batch are refused, while the 90 days keep counting. A batch that departs 45 or more days after the entry date is refused too, with the reason. This is checked for Add Students, Batch Apply and the application drawer. A visa that is not received yet, or has no entry date, blocks nothing. Changing the date of a batch does not check the students already in it.
- **Flown.** A student has flown when the batch is marked Fly, or the ticket is `BOOKED` and its departure time has passed. The days then stand still on the departure date, or on the batch date without a booked departure. A flight before the entry date belongs to an earlier visa and does not count.
- **Luggage.** The Add Luggage button is next to the name in the Assign List and Final List while the student can still fly. It works once. Luggage belongs to the place in the batch, so a student who leaves and returns, or moves, starts without it.
- Fly Date and Assigned Date filters use whole days in India.
- Lead ID shows the last 8 characters of the internal ID. Source Type is CRM or Agent.
- Known limits: PDF export cannot print Hindi or other non-Latin names; use Excel or CSV. An export holds at most 5000 rows. Permission history searches the latest 1000 permission changes. A custom role can also hold batch permissions, and the Permissions popup does not show those.

## 6. Error cases
| Code | Meaning | What to do |
|---|---|---|
| `FORBIDDEN` | The permission is missing | Ask an Organization Admin |
| `BATCH_NO_EXISTS`, `BATCH_EXISTS` | The number or name is used | Choose another |
| `BATCH_FULL` | Not enough places | Select fewer students or another batch |
| `BATCH_HAS_STUDENTS` | Students block the delete or the new college | Remove them first |
| `BATCH_IN_USE` | Document movements use the batch | Keep the batch |
| `BATCH_COLLEGE_MISSING` | The batch has no college | Edit the batch |
| `COLLEGE_MISMATCH` | No application to the batch's college | Choose a batch of the student's college |
| `ALREADY_IN_BATCH`, `NOT_IN_BATCH`, `STUDENT_NOT_ELIGIBLE` | Someone else changed the student | Refresh the list |
| `VISA_FLY_LIMIT` | The student can no longer fly on the visa, or not by the batch date | Choose an earlier batch, or reapply for the visa |
| `LUGGAGE_ALREADY_ADDED`, `LUGGAGE_NOT_ALLOWED` | Luggage was added before, or the student has flown or has no visa entry date | Refresh the list, or set the entry date |
| `EXPORT_TOO_LARGE` | More than 5000 rows | Use the filters |

## 7. Files involved
- API: `apps/api/src/modules/batches/*`, `apps/api/src/modules/admissions/visa-validity.ts`, `apps/api/src/config/swagger-batches.ts`, `apps/api/src/middleware/admission-role-boundary.ts`, `apps/api/src/modules/student/staff-routes.ts`
- Web: `apps/web/src/features/batches/*`, `apps/web/src/app/batches/*`, `apps/web/src/app/admission-portal/batches/*`, `apps/web/src/features/admissions/BatchPanel.tsx`
- Shared: `BATCH_ACTION_PERMISSIONS` in `packages/shared/src/roles.ts`

## 8. Data / DB tables
Migration `20261229120000_batch_module`:
- `Batch`: `batchNo`, `collegeId`, `managedById`, `flyStatus`; `destination` and `capacity` may be empty.
- `BatchStudent.assignedAt`, filled from `createdAt`.
- `CollegeApplication.invitationEntryDate` and `visaValidityDays`.
- INTERNAL workspaces: Organization Admins get the seven new permissions, and `batches:read` becomes `NONE` for the other built-in roles. Individual permissions are not changed.

Migration `20261231200000_visa_countdown_luggage`:
- `CollegeApplication.visaReceivedOn` and `visaAlertDay` (the last alert sent). Visas already received get their date from the status history, and alerts already due count as sent. `visaValidityDays` is kept but no longer used.
- `BatchStudent.luggageAddedAt` and `luggageAddedById`.

`Batch` is not in the automatic tenant scoping list, so use `tenantTransaction`.

## 9. Security notes
- `batchUser()` in `access.ts` checks View and the action permission on the server for every route. The web app only hides what is not allowed.
- The Admission boundary lists the batch routes one by one. Batch permissions do not open leads, payments, students or other applications.
- Files open only for a student who is in a batch, through the API. No storage address is returned.
- Audit actions: `batch.created`, `batch.updated`, `batch.manager_changed`, `batch.deleted`, `student.batch_assigned`, `student.batch_changed`, `student.batch_removed`, `student.luggage_added`, and `USER_PERMISSIONS_CHANGED` for permissions. Students get a `student.batch_updated` notification. Luggage sends `student.luggage_added`, see [Notifications](notifications.md).

## 10. How to test
`batches.test.ts` (fields, filters, exports) needs no new columns. `batches.integration.test.ts` and `shared-applications.integration.test.ts` need these migrations in `crm_permissions_test`. `visa-validity.test.ts` checks days 0, 30, 40, 44, 45 and 90, and `visa-alerts.integration.test.ts` checks luggage, the batch limit and the alerts.

## 11. Change history
- 2026-12-31: Source Type shows the current name of a lead source, such as "WhatsApp" instead of "Whatsapp", also in exports.
- 2026-12-31: Lists, luggage and visa alerts also count added options by the one they work like.
- 2026-12-31: Added the visa countdown, the 45-day limit and Add Luggage.
- 2026-12-29: Rows in the Assign List and Final List line up: the first line of every cell is at the same height, with details below it (`alignRows` in `DataTable`).
- 2026-12-28: Added the Batch module, permissions, exports and history.
- 2026-12-28: Added batches in the application drawer.
