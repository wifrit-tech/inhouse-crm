export const TENANT_SCOPED_MODELS = new Set([
  "User",
  "RoleGrant",
  "Team",
  "Lead",
  "Contact",
  "Company",
  "Deal",
  "Task",
  "AuditLog",
  "LookupValue",
  "MetaWebhookEvent",
  "CustomRole",
  "CustomRoleGrant",
  "UserPermission",
]);
export const RELATION_SCOPED_MODELS = new Set([
  "CustomRoleGrant",
  "LeadImportRow",
]);
import { ORGANIZATION_SCOPED_MODELS } from "@crm/shared";

for (const model of ORGANIZATION_SCOPED_MODELS) TENANT_SCOPED_MODELS.add(model);

export type QueryArgs = Record<string, unknown>;
const withoutOrganizationChange = (value: unknown) => {
  const data = { ...((value ?? {}) as QueryArgs) };
  delete data.organizationId;
  return data;
};
const whereOperations = new Set([
  "findMany",
  "findFirst",
  "findFirstOrThrow",
  "findUnique",
  "findUniqueOrThrow",
  "count",
  "aggregate",
  "groupBy",
  "update",
  "updateMany",
  "delete",
  "deleteMany",
]);
export function applyOrganizationScope(
  operation: string,
  args: QueryArgs,
  organizationId: string,
): QueryArgs {
  const next = { ...args };
  if (RELATION_SCOPED_MODELS.has(String(next.__model ?? ""))) {
    delete next.__model;
    return next;
  }
  delete next.__model;

  if (operation === "create")
    next.data = { ...((next.data ?? {}) as QueryArgs), organizationId };
  else if (operation === "createMany")
    next.data = Array.isArray(next.data)
      ? next.data.map((row) => ({ ...(row as QueryArgs), organizationId }))
      : next.data;
  else if (operation === "upsert") {
    next.where = { ...((next.where ?? {}) as QueryArgs), organizationId };
    next.create = { ...((next.create ?? {}) as QueryArgs), organizationId };
    next.update = withoutOrganizationChange(next.update);
  } else {
    if (whereOperations.has(operation))
      next.where = { ...((next.where ?? {}) as QueryArgs), organizationId };
    if (operation === "update" || operation === "updateMany")
      next.data = withoutOrganizationChange(next.data);
  }
  return next;
}
