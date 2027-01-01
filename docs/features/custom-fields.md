# Custom fields
**Status:** Built (phase 4 of 6 of the dropdowns and custom fields work), not live yet | **Last updated:** 2027-01-01 | **Owner area:** Configuration

## 1. What it does
Lets an INTERNAL workspace add its own fields to three forms, on Settings > Custom Fields (`/settings/custom-fields`, in the Organization menu).

| Form (`:form`) | Where the fields show |
|---|---|
| `lead` | Add and edit lead form, lead details |
| `application` | Tab "Additional Details" of the application, for the Organization Admin and Admission staff |
| `consultancy-payment` | Cons Fee payment form and the student's Statement, never on the printed receipt |

Types: Text, Number, Date, Dropdown and Checkbox (Yes or No). Each field is required or optional and can have a help text. Without added fields every form, API reply, import, export and report is as before.

## 2. Who can use it
INTERNAL workspaces only, with the permission for the whole organization.

| Permission | Opens |
|---|---|
| `custom-fields:view` | The page |
| `custom-fields:add` | Adding a field |
| `custom-fields:edit` | Name, help text, required, options and order |
| `custom-fields:delete` | Deleting and restoring a field |

The Organization Admin has all of them. Nobody else has any until the Organization Admin gives them. They do not decide who fills in the fields: that follows the existing permissions for leads, applications and payments. Accounts with the ADMISSION role are refused on the settings, and save only for applications they can open.

Students never receive a field or a value.

## 3. Endpoints
Settings, under `/api/organization/custom-fields`. Every change returns the whole form.

| Method | Path | Body |
|---|---|---|
| GET | `/` | |
| POST | `/:form/fields` | `{ label, type, hint?, isRequired?, options? }` |
| PUT | `/:form/order` | `{ fieldIds }`, all shown fields |
| PATCH | `/:form/fields/:fieldId` | `{ label?, hint?, isRequired?, options?, version? }` |
| DELETE | `/:form/fields/:fieldId` | |
| POST | `/:form/fields/:fieldId/restore` | |

Values are sent as `customFields: { [fieldId]: value }`:

- `POST /api/crm/leads` and `PATCH /api/crm/leads/:id`
- `PATCH /api/organization/admissions/applications/:id/custom-fields`, the only route added to `admission-role-boundary.ts`
- `POST /api/organization/consultancy/students/:studentId/payments`, as JSON text in the form data

Replies contain `customFields` only when the form has fields.

## 4. Business rules
- **Limits:** 30 shown fields per form, 100 options per dropdown, 500 characters per text.
- **Names** are unique in a form, also against the CRM's own fields and deleted fields, whatever the case, spaces or signs. The fields of the CRM itself cannot be changed or deleted. The type of a field cannot be changed later.
- **Delete:** a field without values is deleted for good. One with values is only hidden: its values stay, its name stays reserved, and it can be restored.
- **Options:** a used option can be switched off but not deleted. Old records keep it.
- **An empty value has no row.** Emptying a field deletes its row.
- **Required** is checked only when the form itself is saved: a new lead, an edited lead, Additional Details, a new payment. Calls, follow-ups, reminders, bulk status, assignment, CSV import, website leads, application statuses, cheque statuses and reversals are never stopped. `PATCH /api/crm/leads/:id` checks only when `customFields` is sent, and the form always sends it.
- The page warns how many saved records a new required field is empty on.
- **College choice:** a student cannot leave a college while its application has a filled field, also a hidden one. A field that was filled and then emptied locks nothing.
- Replacing a college keeps the values on the old application. The new one starts empty.
- The Statement keeps showing payment values of deleted fields.
- A card number is refused in the fields of a card payment.
- Changes of a form's fields wait for saves of that form, and the other way round.

## 5. Data
Migration `20270101100000_custom_fields` adds `CustomField` and `CustomFieldValue`, with forced RLS and same-organization foreign keys. It changes no existing table or row. `rollback.sql` in its folder removes both tables and stops while a field exists.

On 2027-01-01 it was applied to local `crm_dev` and `crm_permissions_test`, not to the live database. Apply it there before deploying the code: without the tables, leads, applications and payments cannot be opened.

### Database access
- **App role:** the migration gives `crm_app` its access itself, so the live database needs no separate step. The role `crm_app` must exist, and the migration must run as the role that owns the other tables (`crm_migrator`).
- **Test role:** the migration does not know the role `test`, which exists only for the tests. When `crm_permissions_test` is made again and the migrations are run by `crm_migrator`, run this once in that database, as `crm_migrator`. It is the same access as `crm_app`:

```sql
GRANT SELECT, INSERT, DELETE ON TABLE "CustomField", "CustomFieldValue" TO test;
GRANT UPDATE ("label", "nameKey", "hint", "isRequired", "options", "sortOrder", "hiddenAt", "updatedAt") ON TABLE "CustomField" TO test;
GRANT UPDATE ("value", "updatedAt") ON TABLE "CustomFieldValue" TO test;
```

Without it the tests fail with `permission denied for table CustomField`. Never run it on the live database.

## 6. History
Each change writes an `AuditLog` entry in the same transaction: `custom_field.added`, `changed`, `reordered`, `hidden`, `deleted` or `restored`, with old and new settings. Saving values writes `custom_field.values_saved` with the names of the fields and whether each was filled or emptied, never the value.

## 7. Error cases
`400` a value that does not fit, a missing required field, or a dropdown without options; `403` permission or workspace; `404` unknown form or field; `409` `DUPLICATE_NAME`, `FIELD_HIDDEN`, `OPTION_IN_USE`, `TOO_MANY_FIELDS`, `LIST_CHANGED` or `FORM_CHANGED`.

## 8. Files involved
`packages/shared/src/custom-fields.ts`, `apps/api/src/modules/custom-fields/` (`values.ts` is what other modules use), `apps/api/src/config/swagger-custom-fields.ts`, `apps/web/src/features/custom-fields/`, `apps/web/src/app/settings/custom-fields/`.

## 9. How to test
`npm test --workspace=apps/api`. Settings and leads: `custom-fields.integration.test.ts`; applications, the college choice and payments: `form-values.integration.test.ts`; students: `custom-field-privacy.integration.test.ts`. By hand: add a Dropdown field to each form, fill it in, delete the field and restore it.

## 10. Change history
- 2027-01-01: Added.
