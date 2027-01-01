import { statusCodeOf, type StatusRef } from "@/lib/cn";
import type { CodeLabel, FormOption } from "@/lib/types";

type Saved = CodeLabel | string | null | undefined;

/** The code a form keeps and sends for a saved value. An added option has its own, next to the built-in one it works like. */
export const chosenCodeOf = (value: Saved) => (typeof value === "object" && value?.optionCode) || statusCodeOf(value);

/** The built-in code that the rules read. */
export const ruleCodeOf = (options: FormOption[] | undefined, code: string) => options?.find((option) => option.code === code)?.worksLike ?? code;

/** For a record without a status: the option it counts as, with its current name. */
export const optionOf = (options: FormOption[] | undefined, code: string): StatusRef => options?.find((option) => option.code === code) ?? code;

const choice = ({ code, label, isActive }: FormOption) => ({ value: code, label: isActive ? label : switchedOff(label) });
export const switchedOff = (label: string) => `${label} (switched off)`;

/** The options to choose from. One that is switched off is offered only while the record still has it. */
export const formChoices = (options: FormOption[] | undefined, saved: Saved) =>
  (options ?? []).filter(({ code, isActive }) => isActive || code === chosenCodeOf(saved)).map(choice);

/** A filter also offers the options that are switched off, because old records have them. */
export const filterChoices = (options: FormOption[] | undefined) => (options ?? []).map(choice);
