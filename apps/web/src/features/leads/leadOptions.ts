import { useEffect, useSyncExternalStore } from "react";
import { useAuth } from "@/components/AuthProvider";
import { leadsApi } from "@/lib/api";
import { unwrapData } from "@/lib/api-client";
import { humanizeEnum, type StatusRef } from "@/lib/cn";
import type { FormOption, LeadOption, LeadOptions, LeadRecord } from "@/lib/types";
import { switchedOff } from "@/features/dropdowns/options";

/** One copy for every form, badge and filter on the page. It belongs to the signed-in user. */
let store: { userId: string; options: LeadOptions | null; checkedAt: number } = { userId: "", options: null, checkedAt: 0 };
let running: Promise<void> | null = null;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
const MAX_AGE_MS = 15_000;

const load = (userId: string) => {
  if (!userId || running || (store.userId === userId && Date.now() - store.checkedAt < MAX_AGE_MS)) return;
  running = leadsApi
    .formOptions()
    .then((response) => { store = { userId, options: unwrapData<LeadOptions>(response), checkedAt: Date.now() }; })
    // The names known so far stay. Without any, the screens use their own lists.
    .catch(() => { store = { userId, options: store.userId === userId ? store.options : null, checkedAt: Date.now() }; })
    .finally(() => {
      running = null;
      listeners.forEach((listener) => listener());
    });
};

/** After a change in Settings > Dropdowns, the next screen reads the options again. */
export const forgetLeadOptions = () => { store = { ...store, checkedAt: 0 }; };

/**
 * The lead dropdowns of an INTERNAL workspace, with their current names. Null in other workspaces and until they are
 * loaded, so every screen keeps its built-in list as a fallback. `refreshOn` checks for changes again, such as when a form opens.
 */
export function useLeadOptions(refreshOn?: unknown): LeadOptions | null {
  const { session } = useAuth();
  const userId = session?.workspaceType === "INTERNAL" ? session.user.id : "";
  const current = useSyncExternalStore(subscribe, () => store, () => store);
  useEffect(() => load(userId), [userId, refreshOn]);
  return userId && current.userId === userId ? current.options : null;
}

type Choice = { value: string; label: string };
type Field = "status" | "source" | "purpose";
type SavedLead = Pick<LeadRecord, Field | `${Field}Option`>;

const findOption = (list: LeadOption[] | undefined, code: string | null | undefined) => list?.find((option) => option.code === code);

/** The current name of a built-in or added option. */
export const optionName = (list: LeadOption[] | undefined, code: string | null | undefined, fallback?: string) =>
  findOption(list, code)?.label ?? fallback ?? humanizeEnum(code);

/** The option a lead has, as a form keeps it: the added one, or else the built-in one. */
export const chosenOption = (lead: SavedLead | null | undefined, field: Field) => lead?.[`${field}Option`]?.code ?? lead?.[field] ?? "";

/** The name of the option a lead has. */
export const leadOptionName = (lead: SavedLead, field: Field, list: LeadOption[] | undefined) =>
  lead[`${field}Option`]?.label ?? optionName(list, lead[field]);

/** For OptionBadge: the colour follows the built-in status, the name is the option's own. */
export const leadStatusRef = (lead: SavedLead | null | undefined, list: LeadOption[] | undefined): StatusRef => {
  const label = lead?.statusOption?.label ?? findOption(list, lead?.status)?.label;
  return label ? { code: lead?.status, label } : lead?.status;
};

/** The built-in value that the rules of a form read. */
export const builtInValue = (field: Field, code: string, list: LeadOption[] | undefined, lead?: SavedLead | null) =>
  lead?.[`${field}Option`]?.code === code ? (lead[field] ?? code) : (findOption(list, code)?.worksLike ?? code);

const toChoice = ({ code, label, isActive }: FormOption): Choice => ({ value: code, label: isActive ? label : switchedOff(label) });

/** The options to choose from. One that is switched off is offered only while the lead still has it. */
export const optionChoices = (list: LeadOption[] | undefined, builtIn: Choice[], saved?: { code: string; label: string } | string | null): Choice[] => {
  const savedCode = typeof saved === "object" ? saved?.code : saved;
  if (list?.length) return list.filter(({ code, isActive, isAutomatic }) => !isAutomatic && (isActive || code === savedCode)).map(toChoice);
  return typeof saved === "object" && saved ? [...builtIn, { value: saved.code, label: saved.label }] : builtIn;
};

/** A filter also offers what is switched off or set automatically, because leads have it. */
export const filterOptions = (list: LeadOption[] | undefined, builtIn: Array<[string, string]>): Array<[string, string]> =>
  list?.length ? list.map(toChoice).map(({ value, label }) => [value, label]) : builtIn;

/** What to send for a chosen option: the built-in value, and the added option when there is one. */
export const optionBody = (field: Field, code: string, list: LeadOption[] | undefined, lead?: SavedLead | null): Record<string, string | null> => {
  const added = `${field}Option` as const, saved = lead?.[added];
  if (saved?.code === code) return lead?.[field] ? { [field]: lead[field]!, [added]: code } : {};
  const worksLike = findOption(list, code)?.worksLike;
  if (worksLike) return { [field]: worksLike, [added]: code };
  return { [field]: code, ...(saved ? { [added]: null } : {}) };
};

/** A filter by an added option finds only its own leads. A built-in option also finds the added ones that work like it. */
export const optionFilter = (field: "status" | "source", code: string, list: LeadOption[] | undefined): Record<string, string> =>
  findOption(list, code)?.worksLike ? { [`${field}Option`]: code } : { [field]: code };
