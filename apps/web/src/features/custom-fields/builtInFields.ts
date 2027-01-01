/** What an administrator changed about the CRM's own fields of a form, by field key. Missing when nothing was changed. */
export type BuiltInSettings = Record<string, { label?: string; hint?: string; isHidden?: true }>;

/** Reads those changes. Every form keeps its own names and help texts as the fallback, so without changes it is as before. */
export const builtInFields = (settings: BuiltInSettings | undefined) => {
  const isRenamed = (key: string) => Boolean(settings?.[key]?.label);
  const name = (key: string, original: string) => settings?.[key]?.label ?? original;
  return {
    name,
    isRenamed,
    isHidden: (key: string) => Boolean(settings?.[key]?.isHidden),
    hint: (key: string, original?: string) => settings?.[key]?.hint ?? original,
    /** An example fits only the original meaning of a field. */
    example: (key: string, text: string) => (isRenamed(key) ? undefined : text),
    /** What to say about a wrong value. The CRM's own text names the field, so a renamed field gets its new name. */
    problem: (key: string, text: string) => (isRenamed(key) ? `${name(key, "")}: ${text}` : text),
    /** The same for a field that is empty. */
    missing: (key: string, text: string) => (isRenamed(key) ? `Fill in "${name(key, "")}".` : text),
  };
};
