import { dropdownDefinition, type DropdownKey } from "@crm/shared";
import { Prisma } from "../../generated/prisma/client.js";

/** Codes of added options start with this, so they are never mistaken for a built-in one. */
export const ADDED_CODE_PREFIX = "CUSTOM_";

type StoredOption = { code: string; worksLike?: string | null };
export type FormOption = { code: string; label: string; isActive: boolean; worksLike?: string };

/** Everything a rule or a screen needs of a chosen option. */
export const optionSelect = { code: true, label: true, worksLike: true } as const;

/** The built-in code that rules, counts and filters read. An added option counts as the one it works like. */
export const ruleCode = (option: StoredOption | null | undefined) => (option ? (option.worksLike ?? option.code) : undefined);
/** The same in SQL, for a joined LookupValue. */
export const ruleCodeSql = (option: Prisma.Sql) => Prisma.sql`coalesce(${option}."worksLike", ${option}."code")`;

/** The option as the API returns it: `code` is what rules read, `optionCode` tells which added option it is. */
export const viewOption = <T extends StoredOption>(option: T): Omit<T, "worksLike"> & { optionCode?: string } => {
  const { worksLike, ...view } = option;
  return worksLike ? { ...view, code: worksLike, optionCode: option.code } : view;
};

/** Records with this option. A built-in code also finds the added options that work like it. */
export const withOption = (code: string) => ({ OR: [{ code }, { worksLike: code }] });

/** A code a form may send. The options the application sets itself are refused. */
export const isFormOption = (key: DropdownKey, code: string) => {
  const { options, automatic } = dropdownDefinition(key);
  return code.startsWith(ADDED_CODE_PREFIX) || (Object.hasOwn(options, code) && !automatic.includes(code));
};

/** The option somebody chose, by code or ID. One that is switched off is accepted only for a record that already has it. */
export const findChosenOption = (
  tx: Prisma.TransactionClient,
  organizationId: string,
  key: DropdownKey,
  chosen: { code: string } | { id: string },
  currentId: string | null | undefined,
) =>
  tx.lookupValue.findFirst({
    where: {
      organizationId,
      category: dropdownDefinition(key).category!,
      ...chosen,
      ...(currentId ? { OR: [{ isActive: true }, { id: currentId }] } : { isActive: true }),
    },
    select: { id: true, ...optionSelect },
  });

/** The options for forms and filters, in their order, also those that are switched off. */
export const listFormOptions = async <K extends DropdownKey>(
  db: Pick<Prisma.TransactionClient, "lookupValue">,
  organizationId: string,
  keys: readonly K[],
): Promise<Record<K, FormOption[]>> => {
  const rows = await db.lookupValue.findMany({
    where: { organizationId, category: { in: keys.map((key) => dropdownDefinition(key).category!) } },
    orderBy: [{ sortOrder: "asc" }, { label: "asc" }, { id: "asc" }],
    select: { category: true, isActive: true, ...optionSelect },
  });
  return Object.fromEntries(keys.map((key) => {
    const { category, automatic } = dropdownDefinition(key);
    return [key, rows
      .filter((row) => row.category === category && !automatic.includes(row.code))
      .map(({ code, label, isActive, worksLike }) => ({ code, label, isActive, ...(worksLike ? { worksLike } : {}) }))];
  })) as Record<K, FormOption[]>;
};

/** The current names of one dropdown by code, also of options that are switched off. */
export const optionNames = async (tx: Prisma.TransactionClient, organizationId: string, key: DropdownKey): Promise<Map<string, string>> =>
  new Map((await tx.lookupValue.findMany({ where: { organizationId, category: dropdownDefinition(key).category! }, select: { code: true, label: true } })).map(({ code, label }) => [code, label]));

/** These built-in codes and those of the added options that work like them, for texts that keep only a code. */
export const codesLike = async (tx: Prisma.TransactionClient, organizationId: string, key: DropdownKey, codes: readonly string[]) => {
  const added = await tx.lookupValue.findMany({
    where: { organizationId, category: dropdownDefinition(key).category!, worksLike: { in: [...codes] } },
    select: { code: true },
  });
  return [...codes, ...added.map(({ code }) => code)];
};

const STATUS_FIELDS = ["status", "examStatus", "invitationStatus", "visaStatus"] as const;
type StatusField = (typeof STATUS_FIELDS)[number];
type Viewed<O> = O extends StoredOption ? ReturnType<typeof viewOption<O>> : O;

/** An application with its statuses as the API returns them. */
export const withStatusNames = <T extends { [K in StatusField]?: StoredOption | null }>(application: T) =>
  ({
    ...application,
    ...Object.fromEntries(STATUS_FIELDS.flatMap((field) => (application[field] ? [[field, viewOption(application[field])]] : []))),
  }) as { [K in keyof T]: K extends StatusField ? Viewed<T[K]> : T[K] };
