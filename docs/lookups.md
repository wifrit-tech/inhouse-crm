# Lookups

Lookup values are free-text, tenant-scoped options identified by category slug,
code, and opaque ID. Categories are created by organizations; none are seeded.

## Field bindings

Fixed lookup-backed columns are listed in `LOOKUP_FIELD_BINDINGS` in
`@crm/shared`. Each organization may bind one of those fields to one active or
future lookup category.

| Method | Path | Permission | Purpose |
|---|---|---|---|
| `GET` | `/api/organization/lookups/field-bindings` | `lookups:read` | List this organization's bindings |
| `PUT` | `/api/organization/lookups/field-bindings/:fieldKey` | `lookups:manage` | Create or replace a binding |
| `DELETE` | `/api/organization/lookups/field-bindings/:fieldKey` | `lookups:manage` | Remove a binding |

The organization is always taken from the authenticated session. A `PUT` body
is `{ "category": "student-status" }`; the category is validated by the shared
`lookupCategorySchema`. Changing the category returns `mismatchedCount`, the
number of existing rows in that field's table whose stored lookup ID belongs to
a different category. This is advisory and does not block the save.

`assertLookupFieldValue` validates a submitted lookup ID only when the field is
present and changed. It checks opaque ID, organization, the bound category, and
`isActive`; it never compares labels or codes. Omitted or unchanged values are
not revalidated.
