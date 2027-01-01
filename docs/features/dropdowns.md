# Dropdown options
**Status:** Phases 1 to 3 of 6 built (storage, rules, API; admission forms and the Dropdowns page; leads and payments), not live yet | **Last updated:** 2026-12-31 | **Owner area:** Configuration

## 1. What it does
Lets an INTERNAL workspace manage the options of its dropdowns: add, rename, reorder, switch on and off, and delete.

- **Page:** Settings > Dropdowns (`/settings/dropdowns`, in the Organization menu). It shows all 16 dropdowns.
- **Forms:** the application drawer, the Exam / Interview form, the Admission portal and the status filters of the application lists take their options and names from there.
- **Leads and payments:** the lead form, details, follow-ups, call results, filters, Lead Report, Lead Dashboard, CSV import and the Cons Fee form use them too. The lead CSV export keeps the codes of the built-in options.
- Other kinds of workspaces keep their fixed lists.

The 16 dropdowns, their built-in options and the rules of each are in one place, `DROPDOWNS` in `packages/shared/src/lookups.ts`: Lead Status, Lead Source, Purpose, Payment Mode, Application Status, Exam Status, Exam Type, Exam Mode, Invitation Letter Status, Visa Status, Flight Ticket Status, Follow-up Type, Call Result, Lead Response, Branch Type and Document Type.

## 2. Who can use it
INTERNAL workspaces only, with the permission for the whole organization. A permission for own or team records opens nothing.

| Permission | Opens |
|---|---|
| `dropdowns:view` | The list |
| `dropdowns:add` | Adding an option |
| `dropdowns:edit` | Renaming, reordering, switching on and off |
| `dropdowns:delete` | Deleting an added option that nothing uses |

The Organization Admin has all of them. Nobody else has any until the Organization Admin gives them. Accounts with the ADMISSION role are refused by `admission-role-boundary.ts` even with the permission. `custom-fields:*` opens [Custom fields](custom-fields.md) and `layouts:*` opens [Layouts](layouts.md). `permissions:*` exist already but open nothing before their phase.

## 3. Endpoints
All under `/api/organization/dropdowns`. `:key` is a key of `DROPDOWNS`, such as `lead-source`. Every change returns the whole dropdown.

| Method | Path | Body |
|---|---|---|
| GET | `/` | |
| POST | `/:key/options` | `{ label, worksLike? }` |
| PATCH | `/:key/options/:optionId` | `{ label }` |
| PUT | `/:key/options/:optionId/status` | `{ isActive }` |
| PUT | `/:key/order` | `{ optionIds }`, all options of the dropdown |
| DELETE | `/:key/options/:optionId` | |

## 4. Business rules
- **Built-in options** are the codes in `DROPDOWNS`. Their code never changes and they are never deleted. The ones the CRM decides by (system options) cannot be switched off either; the codes in `optional` can.
- **Added options** get a permanent random code (`CUSTOM_...`). They can be deleted only while no record, no application history and no other option uses them. Otherwise they are switched off: old records keep them.
- **Works like:** an added status, source, purpose or payment mode names a built-in option of the same dropdown. Rules, filters and reports read that one. It cannot name an added option or one only the CRM sets (`automatic`).
- Follow-up Type, Call Result and Lead Response set the lead status, so nothing can be added to them.
- **In the admission code** every rule compares `ruleCode(option)` or `ruleCodeSql(...)` from `dropdowns/options.ts`, never `code` alone. Links to an option are IDs, so an added option is stored itself; the application history stores its own code.
- **Leads and payments** keep the built-in value in the enum column, and every rule, count and filter reads that. The added option is sent and saved beside it: `statusOption`, `purposeOption` and `sourceOption` of a lead, `modeOption` of a consultancy payment. Each must work like the built-in value sent with it. See [Lead Management](leads-management.md) and [Consultancy](consultancy.md).
- **Admission API replies** give an added option as `{ code, optionCode, label }`: `code` is the built-in one it works like, `optionCode` its own. A built-in option has no `optionCode`. A form sends `optionCode ?? code`.
- **Filters:** a built-in code also finds the added options that work like it. The code of an added option finds only that one.
- **Switched off:** the option stays on its records, under its name. Forms offer it, marked "(switched off)", only while the record still has it, and saving that record keeps it. Any other record gets `400`. Filters keep offering it.
- An application without a status counts as Created and Pending, under the current names of those options.
- **Names** have 1 to 100 characters with at least one letter or number. A name is taken when another option, also one that is switched off, has the same name or code, whatever the case, spaces or signs.
- Changes of one dropdown wait for each other.

## 5. Data
- `LookupValue` holds the options, one category per dropdown. Lead Source keeps its own table `LeadSource` with its IDs.
- New columns: `LookupValue.worksLike`, `LeadSource.worksLike` and `sortOrder`, `Lead.statusOptionId` and `purposeOptionId`, `ConsultancyEntry.modeOptionId`. The last three name the chosen option when it is an added one, and are empty for a built-in one. An added lead source is in `Lead.sourceId`. The old enum columns stay filled and stay the value all logic reads.
- Migration `20261231230000_dropdown_options` adds the columns, the current options of the lead and payment dropdowns, and the permissions of the Organization Admin. It changes no existing value.
- `rollback.sql` in the same folder undoes it. It stops when an added option with a "works like" exists or is used. Put the older code back first.
- New workspaces get the options from `admissions/lookup-seed.ts` and `leads/source-seed.ts`. A SAAS workspace converted to INTERNAL needs `seedAdmissionLookups`.
- Migration `20261231235000_admission_option_names` gives the exam, invitation, visa and ticket statuses normal names ("UNDER PROCESSING" becomes "Under Processing"), only where the name is still the original one. It writes each change to the history. Its `rollback.sql` restores exactly those names, except one edited since.

## 6. History
Each change writes an `AuditLog` entry in the same transaction: who, when, `dropdown.option_added`, `option_renamed`, `option_activated`, `option_deactivated`, `option_deleted` or `options_reordered`, with the dropdown, the code, the old and the new value.

## 7. Error cases
`400` invalid name or missing "works like"; `403` permission or workspace; `404` unknown dropdown or option; `409` `DUPLICATE_NAME`, `SYSTEM_OPTION`, `BUILT_IN_OPTION`, `OPTION_IN_USE`, `FIXED_LIST` or `LIST_CHANGED`.

## 8. Files involved
`apps/api/src/modules/dropdowns/` (`options.ts` is what other modules use), `apps/api/src/config/swagger-dropdowns.ts`, `apps/web/src/features/dropdowns/`, `apps/web/src/app/settings/dropdowns/`, `packages/shared/src/lookups.ts` and `roles.ts`, `apps/api/src/lib/access/permission-modules.ts`, `apps/api/src/modules/lookups/service.ts`.

## 9. How to test
`npm test --workspace=apps/api`; the rules of the lists are covered by `dropdowns.integration.test.ts`, those of the admission forms and the migration by `admission-options.integration.test.ts`, leads by `leads/lead-options.integration.test.ts` and payments by `consultancy/payment-options.integration.test.ts`. By hand: add a visa status that works like Received, save it on an application, and check the entry date, the days left and the batch lists. Switch it off and save the application again.

## 10. Change history
- 2026-12-31: Phase 3, leads and payments. No migration.
- 2026-12-31: Phase 2, Dropdowns page, admission forms and filters, normal names.
- 2026-12-31: Phase 1, storage, rules, permissions and API.
