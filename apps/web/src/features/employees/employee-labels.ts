import { humanizeEnum } from "@/lib/cn";
import type { EmployeeOptions } from "@/lib/types";

export const roleLabel = (role: string) => (role === "CRM_ORGANIZATION_ADMIN" ? "Organization Admin" : humanizeEnum(role));

/** The custom role when there is one, because its permissions replace those of the built-in role. */
export const userTypeName = (employee: { role: string; customRole: { name: string } | null }) => employee.customRole?.name ?? roleLabel(employee.role);

export const superiorChoices = ({ superiors }: Pick<EmployeeOptions, "superiors">) =>
  superiors.map(({ id, name, designation }) => ({ value: id, label: name, hint: designation ?? undefined }));

export const errorText = (error: unknown) => (error instanceof Error ? error.message : "Please try again.");
