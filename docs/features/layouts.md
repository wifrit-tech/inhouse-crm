# Layouts
**Status:** Built (phase 5 of the dropdowns and custom fields work), not live yet | **Last updated:** 2027-01-01 | **Owner area:** Configuration

## 1. What it does
On Settings > Layouts (`/settings/layouts`, in the Organization menu) an INTERNAL workspace chooses which columns ten list pages show, and in which order. Changes are saved as a draft, checked with Preview, and then published for everybody. Until something is published, every page, API reply and export is exactly as before.

| Page (`:page`) | Path | Custom field columns | Export follows it |
|---|---|---|---|
| `leads` | `/leads` | Lead fields | No |
| `applications` | `/admissions/applications` | Application fields | |
| `exam-interview` | `/admissions/exam-interview` | Application fields | |
| `students` | `/students` | | |
| `payments` | `/payments` | | |
| `student-consultancy` | `/consultancy/students` | | Yes |
| `fees-receivable` | `/consultancy/receivables` | | Yes |
| `student-receipts` | `/consultancy/receipts` | | |
| `refunds` | `/consultancy/refunds` | | |
| `cancelled-students` | `/consultancy/cancelled` | | Yes |

Batches, Documents, Admission Cell, reports and the table inside the Accounts portal are not part of it.

## 2. Hiding is not security
**Hiding a column only tidies the page. It is not a permission.** People who can open the page still receive the data of a hidden CRM column in the API reply. To keep data away from somebody, change their permissions. The Layouts page says this too.

Custom fields differ a little: the values of a custom field that is not shown are not sent with the list. Whoever can open the lead or application still sees them there.

A layout never shows anybody new data. Each page first builds the columns this user may see, and the layout only removes or moves them. The rows, filters and permissions of a list do not change.

## 3. Who can use it
INTERNAL workspaces only, with the permission for the whole organization. The server checks it on every request.

| Permission | Opens |
|---|---|
| `layouts:edit` | The page, saving and discarding a draft, Preview |
| `layouts:publish` | The page, Publish, Reset to Default, Preview |

Only the Organization Admin has them by default. Accounts with the ADMISSION role are refused by `admission-role-boundary.ts` even with the permission.

Who published the current layout, and when, is shown on the page. Every saved draft, discarded draft, publish and reset is in the audit log (`layout.draft_saved`, `layout.draft_discarded`, `layout.published`, `layout.reset`) with the person, the time and the columns before and after.

## 4. Endpoints
Under `/api/organization/layouts`. Every change returns the changed page.

| Method | Path | Body | Permission |
|---|---|---|---|
| GET | `/` | | either one |
| PUT | `/:page/draft` | `{ columns: [{ key, shown }], version }`, every column in its new order | `layouts:edit` |
| POST | `/:page/draft/discard` | `{ version }` | `layouts:edit` |
| POST | `/:page/publish` | `{ version }` | `layouts:publish` |
| POST | `/:page/reset` | `{ version }` | `layouts:publish` |

The lists send the published layout themselves, as `meta.layout` (Payments: `data.layout`), only when there is one. Rows of Leads, Applications and Exam / Interview then also have `customValues: { [fieldId]: value }` for the shown custom fields.

- `view=exam-interview` on `GET /api/organization/admissions/applications` names the page that asks. The rows are the same.
- `layout=draft` on that route and on `GET /api/crm/leads` gives the preview. Without the permission it is ignored. A SAAS workspace refuses the word, as before.

Errors: `LAYOUT_CHANGED` (409, somebody else was faster, or a custom field was added or deleted), `NO_DRAFT` (409), `COLUMN_FIXED` (400).

## 5. Business rules
- **Always shown:** `#`, the student or lead name, and the column with the buttons (Actions, Action, Review, Receipt, Statement). `#` is always first. The others can be moved.
- **Each organization and page has its own layout**, one row with a unique key on both.
- **Draft:** one for each page, shared by everybody who manages layouts. The `version` grows with every change, also with a reset. A screen with an older version cannot overwrite a newer change.
- **Publish:** open pages change with their next refresh, within about 15 seconds.
- **Reset:** the original columns are back at once, and the draft is removed.
- **New custom field:** hidden for everybody until it is turned on here and published. The page marks it "New".
- **New column of the CRM:** shown at its original place, also with an older published layout.
- **Deleted custom field:** its column disappears at once. After a restore it is back in its place, unless the layout was saved again meanwhile; then it is hidden like a new one.
- **Names:** columns of the CRM keep their original names, also when the field was renamed on a form. Custom fields show their current name.
- **Column menu of the three consultancy lists:** works as before, for one person and until the page is closed. Columns hidden here are not in the menu.
- **If the layout cannot be loaded or is damaged,** the page and the export use the original columns. The list still opens. The server writes `LAYOUT_READ_FAILED` with the page and an error code to its log.

## 6. Exports
After publishing, the Excel, CSV and PDF files of Student Consultancy List, Fees Receivable and Cancelled Students leave out the hidden columns, whatever the page asks for. Hiding Paid on Fees Receivable also leaves out Concession, because the page shows both in one column. The order in the file stays as it was. A draft never changes an export.

**Custom fields are in no export.** The CSV export of Leads does not follow the layout at all.

## 7. Speed
A list in an INTERNAL workspace reads one more row, its layout. Shown custom fields add two queries for the whole page, whatever the number of rows. SAAS workspaces read nothing more.

## 8. Code
- `packages/shared/src/layouts.ts`: the ten pages with their columns, and how a page arranges them. **A new column on one of these pages must be added here too,** or it cannot be hidden or moved.
- `apps/api/src/modules/layouts/`: `service.ts` (settings), `view.ts` (what the lists and exports use), `routes.ts`.
- `apps/web/src/features/layouts/`: `LayoutManager.tsx`, `useLayout.tsx` (used by the ten pages), `PreviewBar.tsx`.
- Tests: `layouts.integration.test.ts` and `layout-pages.integration.test.ts`.

## 9. Database
Migration `20270101180000_page_layouts` adds the empty table `PageLayout`. No existing table changes. The app may read, add and change rows, but not delete them.

On 2027-01-01 it was applied to local `crm_dev` and `crm_permissions_test`, not to the live database. Apply it there before deploying the code, and deploy the API before the web app or together with it, because Exam / Interview sends `view`.

### Test role
As with the custom fields, the migration does not know the role `test`, which exists only for the tests. In `crm_permissions_test` run this once as `crm_migrator`. It is the access of `crm_app` plus `DELETE`, which the tests need to remove their own organizations afterwards. Without `DELETE` the tests fail with `permission denied for table PageLayout` and leave their data behind. Never run it on the live database, and never give `DELETE` to `crm_app`.

```sql
GRANT SELECT, INSERT, DELETE ON TABLE "PageLayout" TO test;
GRANT UPDATE ("draft", "published", "version", "publishedAt", "publishedById", "updatedAt") ON TABLE "PageLayout" TO test;
```

### Undoing it
`rollback.sql` in the migration folder removes the table. **All layouts are lost then, drafts and published ones, for every page.** The lists show their original columns again. Leads, students, applications, payments, custom fields and their values, and the audit log are not touched.

**On the live database a backup is required before the rollback.** Without it the layouts cannot be brought back. Take a full backup with `pg_dump`, check that it restores into an empty database, put the older code back, and only then run the file.

To get the old pages back without touching the database, use Reset to Default.

## 10. Change history
- 2027-01-01: Built.
