"use client";

import {
  LOOKUP_FIELD_BINDINGS,
  LOOKUP_FIELD_KEYS,
  lookupCategorySchema,
} from "../../../../packages/shared/src/lookups";
import { useMemo, useState } from "react";
import {
  workspaceApi,
  type FieldBinding,
  type LookupValue,
} from "../lib/crm-workspace";

const card = "rounded-xl border border-slate-200 bg-white p-5 shadow-sm";
const input =
  "mt-1 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none focus-visible:border-teal-600 focus-visible:ring-2 focus-visible:ring-teal-100 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-600";
const button =
  "inline-flex min-h-10 items-center justify-center rounded-lg bg-[#167c78] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#126b68] disabled:cursor-not-allowed disabled:opacity-50";
const secondary =
  "inline-flex min-h-10 items-center justify-center rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium hover:bg-slate-50 disabled:cursor-not-allowed disabled:opacity-50";
const NEW_CATEGORY = "__new__";

type Props = {
  values: LookupValue[];
  bindings: FieldBinding[];
  loading: boolean;
  busy: boolean;
  canManage: boolean;
  onAction: (
    action: () => Promise<unknown>,
    success: string,
  ) => Promise<boolean>;
};

export function LookupsPanel({
  values,
  bindings,
  loading,
  busy,
  canManage,
  onAction,
}: Props) {
  const [selected, setSelected] = useState<Record<string, string>>({});
  const [custom, setCustom] = useState<Record<string, string>>({});
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [mismatches, setMismatches] = useState<Record<string, number>>({});

  const categories = useMemo(() => {
    const bound = bindings.map((binding) => binding.category);
    return Array.from(
      new Set([...values.map((value) => value.category), ...bound]),
    ).sort();
  }, [bindings, values]);

  const bindingFor = (fieldKey: string) =>
    bindings.find((binding) => binding.fieldKey === fieldKey)?.category ?? "";

  async function save(fieldKey: string) {
    const boundCategory = bindingFor(fieldKey);
    const choice = selected[fieldKey] ?? boundCategory;
    const category =
      choice === NEW_CATEGORY ? (custom[fieldKey] ?? "") : choice;
    const parsed = lookupCategorySchema.safeParse(category);
    if (!parsed.success) {
      setErrors((current) => ({
        ...current,
        [fieldKey]:
          parsed.error.issues[0]?.message ?? "Enter a valid category slug.",
      }));
      return;
    }
    setErrors((current) => ({ ...current, [fieldKey]: "" }));
    await onAction(
      async () => {
        const result = await workspaceApi.saveFieldBinding(
          fieldKey as keyof typeof LOOKUP_FIELD_BINDINGS,
          parsed.data,
        );
        setMismatches((current) => ({
          ...current,
          [fieldKey]: result.data?.mismatchedCount ?? 0,
        }));
        setSelected((current) => ({ ...current, [fieldKey]: parsed.data }));
        setCustom((current) => ({ ...current, [fieldKey]: "" }));
      },
      `${LOOKUP_FIELD_BINDINGS[fieldKey as keyof typeof LOOKUP_FIELD_BINDINGS].label} bound to ${parsed.data}.`,
    );
  }

  async function remove(fieldKey: string) {
    await onAction(
      async () => {
        await workspaceApi.deleteFieldBinding(
          fieldKey as keyof typeof LOOKUP_FIELD_BINDINGS,
        );
        setMismatches((current) => ({ ...current, [fieldKey]: 0 }));
      },
      `${LOOKUP_FIELD_BINDINGS[fieldKey as keyof typeof LOOKUP_FIELD_BINDINGS].label} binding removed.`,
    );
  }

  return (
    <section className={card}>
      <h2 className="font-semibold">Lookup field bindings</h2>
      <p className="mt-1 text-sm text-slate-500">
        Map each fixed field to one lookup category. Categories come from your
        organization; no values are seeded.
      </p>
      {categories.length === 0 && (
        <p className="mt-3 rounded-lg bg-amber-50 p-3 text-xs text-amber-800">
          No categories exist yet. Choose “Enter a new category” and type a slug
          to bind a field before adding lookup values.
        </p>
      )}
      {loading ? (
        <p className="mt-4 text-sm text-slate-500">Loading field bindings…</p>
      ) : (
        <div className="mt-4 divide-y divide-slate-100">
          {LOOKUP_FIELD_KEYS.map((fieldKey) => {
            const boundCategory = bindingFor(fieldKey);
            const choice = selected[fieldKey] ?? boundCategory;
            const isCustom = choice === NEW_CATEGORY;
            const mismatch = mismatches[fieldKey] ?? 0;
            return (
              <div key={fieldKey} className="py-4">
                <div className="flex flex-wrap items-end gap-3">
                  <label className="min-w-56 flex-1 text-sm font-medium text-slate-700">
                    {LOOKUP_FIELD_BINDINGS[fieldKey].label}
                    <span className="mt-1 block text-xs font-normal text-slate-500">
                      {LOOKUP_FIELD_BINDINGS[fieldKey].table}.
                      {LOOKUP_FIELD_BINDINGS[fieldKey].column}
                    </span>
                  </label>
                  <label className="min-w-56 flex-1 text-sm font-medium text-slate-700">
                    Category
                    <select
                      className={input}
                      value={choice}
                      disabled={!canManage || busy}
                      onChange={(event) => {
                        setSelected((current) => ({
                          ...current,
                          [fieldKey]: event.target.value,
                        }));
                        setErrors((current) => ({
                          ...current,
                          [fieldKey]: "",
                        }));
                      }}
                    >
                      <option value="">Not bound</option>
                      {categories.map((category) => (
                        <option key={category} value={category}>
                          {category}
                        </option>
                      ))}
                      <option value={NEW_CATEGORY}>Enter a new category</option>
                    </select>
                  </label>
                  {isCustom && (
                    <label className="min-w-56 flex-1 text-sm font-medium text-slate-700">
                      New category slug
                      <input
                        className={input}
                        value={custom[fieldKey] ?? ""}
                        disabled={!canManage || busy}
                        aria-invalid={Boolean(errors[fieldKey])}
                        placeholder="student-status"
                        onChange={(event) => {
                          setCustom((current) => ({
                            ...current,
                            [fieldKey]: event.target.value,
                          }));
                          setErrors((current) => ({
                            ...current,
                            [fieldKey]: "",
                          }));
                        }}
                      />
                    </label>
                  )}
                  <button
                    className={button}
                    disabled={!canManage || busy}
                    onClick={() => void save(fieldKey)}
                  >
                    Save
                  </button>
                  {boundCategory && (
                    <button
                      className={secondary}
                      disabled={!canManage || busy}
                      onClick={() => void remove(fieldKey)}
                    >
                      Remove
                    </button>
                  )}
                </div>
                {errors[fieldKey] && (
                  <p className="mt-2 text-xs text-rose-700" role="alert">
                    {errors[fieldKey]}
                  </p>
                )}
                {mismatch > 0 && (
                  <p className="mt-2 text-xs text-amber-700" role="status">
                    {mismatch} existing record
                    {mismatch === 1 ? "" : "s"} still reference lookup values
                    from another category. The binding was saved.
                  </p>
                )}
              </div>
            );
          })}
        </div>
      )}
      {!canManage && (
        <p className="mt-4 text-xs text-slate-500">
          Viewing only. Ask an organization administrator for lookup management
          access to change bindings.
        </p>
      )}
    </section>
  );
}
