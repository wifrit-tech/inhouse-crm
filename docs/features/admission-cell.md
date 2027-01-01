# Admission Cell (1st and 2nd College Apply)
**Status:** Built, not live yet | **Last updated:** 2026-12-30 | **Owner area:** Admissions

## 1. What it does
Two read-only lists under the sidebar heading "Admissions", section "Admission Cell". Accounts users have the same links in their portal, and Admission staff have the same pages in theirs under `/admission-portal/admission-cell/...`.

| Page | Address | Shows |
|---|---|---|
| 1st College Apply | `/admission-cell/first` | The first college application of every student, for all colleges |
| 2nd College Apply (Optional) | `/admission-cell/second` | Only students who also have a second application, with their 1st college and its status |

Both have search, College, Country, Branch, Counsellor and Application Status filters, sorting, pages and column choice. The newest application comes first. There is no export. The Overview and Applications pages are unchanged.

## 2. Who can use it
INTERNAL workspaces only. Needs `admission-cell:read`. Only the Organization Admin has it at first, and gives it to others in Org Hub. The sidebar, the pages and the API check the same permission. The older `applications:read` does not open these pages.

| Person | Applications they see | Open button |
|---|---|---|
| Organization Admin | All | Opens the application on the same page |
| Counsellor, or anyone whose permission covers only their own records | Those of students whose lead is assigned to them | No |
| Admission staff | Those they can open in their portal: assigned to them or to nobody, at colleges they have access to. Branches do not matter | Opens the application in their portal |
| Everybody else | Those of students in the branches they manage or are linked to. Without a branch the list is empty | No |

The permission shows a list. It gives no access to open or change an application.

## 3. Endpoints
All are under `/api/organization/admission-cell`.

| Method | Path | Purpose |
|---|---|---|
| GET | `/applications` | List: `choice` (`1` or `2`, required), `search`, `collegeIds`, `countries`, `branchIds`, `counsellorIds`, `status`, `sort`, `order`, `page`, `pageSize` |
| GET | `/reference-data` | Colleges, branches and counsellors that occur in applications the person can see, and the application statuses for the filter |

## 4. Business rules & edge cases
- 1st and 2nd come from `CollegeApplication.preference`. The database accepts only 1 and 2, and one active application of each per student, so two active applications are the maximum.
- An application counts as soon as the college is chosen and the registration fee is complete. The status shows whether it was sent to the college. An application without a status counts as `CREATED`. Rows have the built-in code (`status`) and the name of the chosen option (`statusLabel`), the same for the exam and the 1st college.
- "Registration fee complete" is `Student.registrationCompletedAt`, through the shared `REGISTRATION_PAID` in `batches/student-list.ts`. It is set when the full ₹20,000 is verified, and was set by migration for students verified earlier.
- A rejected 1st application stays the 1st. Another college that the student adds is the 2nd.
- After Withdraw and Replace, the new college takes the number of the withdrawn one. Withdrawn applications are not listed.
- The college and country filters compare the application of the list, not the student's other one.
- Cancelled students are not listed.
- A student who removes an untouched 2nd choice leaves the 2nd list, because that application is deleted.

## 5. Error cases
| Code | Message | What to do |
|---|---|---|
| `FORBIDDEN` | You do not have permission to access this resource. | Ask the Organization Admin for "Admission Cell: View". |
| `VALIDATION_ERROR` | Some filters are not valid. | Clear the filters. |

## 6. Files involved
- `apps/api/src/modules/admission-cell/`, `apps/api/src/config/swagger-admission-cell.ts`
- `apps/api/src/middleware/admission-role-boundary.ts` (a new route must be added there for Admission staff)
- `apps/web/src/features/admission-cell/`, `apps/web/src/app/admission-cell/`, `apps/web/src/app/admission-portal/admission-cell/`
- `prisma/migrations/20261230220000_admission_cell_permission/` (one role permission for the admin; no table changes)

## 7. How to test
Run `admission-cell.integration.test.ts` as described in `CLAUDE.md`. By hand: sign in as the admin, open 1st College Apply and compare the number of students with the Applications page. Give a user "Admission Cell: View" in Org Hub, sign in as that user, and check that the links appear and show only their students.
