"use client";

import React, { useEffect, useRef, useState } from "react";
import { Check, ChevronDown, Loader2, Plus, Search } from "lucide-react";
import { cn } from "@/lib/cn";
import { Field } from "./Input";

export interface SelectOption {
  value: string;
  label: string;
  hint?: string;
}

const MAX_SHOWN = 100;

/** A dropdown with a search box. With `single`, choosing an option replaces the earlier one and closes the list. */
export function MultiSelect({ label, options, values, onChange, placeholder = "All", single, required, disabled, hint, error, className, onCreate, inline }: {
  label: string;
  options: SelectOption[];
  values: string[];
  onChange: (values: string[]) => void;
  placeholder?: string;
  single?: boolean;
  required?: boolean;
  disabled?: boolean;
  hint?: string;
  error?: string;
  className?: string;
  /** Lets the user add the typed text as a new option. Resolves to true when it was saved. */
  onCreate?: (label: string) => Promise<boolean>;
  /** Opens the list in the page flow, for popups that would cut off a floating list. */
  inline?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [creating, setCreating] = useState(false);
  const box = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointer = (event: MouseEvent) => {
      if (!box.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("mousedown", onPointer);
    return () => document.removeEventListener("mousedown", onPointer);
  }, [open]);

  const wanted = search.trim().toLowerCase();
  const found = wanted ? options.filter((option) => `${option.label} ${option.hint ?? ""}`.toLowerCase().includes(wanted)) : options;
  const chosen = options.filter(({ value }) => values.includes(value));
  const summary = !chosen.length ? placeholder : chosen.length === 1 ? chosen[0]!.label : `${chosen.length} selected`;

  const choose = (value: string) => {
    if (single) {
      onChange(values.includes(value) && !required ? [] : [value]);
      setOpen(false);
    } else onChange(values.includes(value) ? values.filter((item) => item !== value) : [...values, value]);
  };

  const newLabel = search.trim().replace(/\s+/g, " ");
  const canCreate = Boolean(onCreate && newLabel) && !options.some((option) => option.label.toLowerCase() === newLabel.toLowerCase());
  const create = async () => {
    if (!onCreate || creating) return;
    setCreating(true);
    const saved = await onCreate(newLabel);
    setCreating(false);
    if (saved) setOpen(false);
  };

  return (
    <Field label={label} hint={hint} error={error} required={required} className={className}>
      <div
        ref={box}
        className="relative"
        onKeyDown={(event) => {
          if (event.key !== "Escape" || !open) return;
          // Only the list closes, not the popup around it.
          event.stopPropagation();
          setOpen(false);
        }}
      >
        <button
          type="button"
          disabled={disabled}
          aria-haspopup="listbox"
          aria-expanded={open}
          aria-label={`${label}: ${summary}`}
          onClick={() => {
            setSearch("");
            setOpen((current) => !current);
          }}
          className={cn(
            "flex h-9 w-full items-center justify-between gap-2 rounded-lg border border-borderline bg-white px-3 text-left text-sm focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/15 disabled:bg-subtle",
            chosen.length ? "text-ink" : "text-ink-muted",
            error && "border-rose-300",
          )}
        >
          <span className="truncate">{summary}</span>
          <ChevronDown className="h-4 w-4 shrink-0 text-ink-muted" />
        </button>
        {open && (
          <div className={cn("mt-1 w-full rounded-lg border border-borderline bg-white", inline ? "shadow-card" : "absolute left-0 z-40 min-w-[220px] shadow-floating")}>
            <div className="relative border-b border-borderline p-2">
              <Search className="pointer-events-none absolute left-4 top-4 h-3.5 w-3.5 text-ink-muted" />
              <input
                autoFocus
                type="text"
                value={search}
                onChange={(event) => setSearch(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key !== "Enter") return;
                  // Enter picks the only match and never submits the form around the list.
                  event.preventDefault();
                  if (found.length === 1) choose(found[0]!.value);
                  else if (!found.length && canCreate) void create();
                }}
                maxLength={100}
                placeholder={onCreate ? "Search or type a new name…" : "Search…"}
                aria-label={`Search ${label}`}
                className="h-8 w-full rounded-md border border-borderline pl-7 pr-2 text-sm focus:border-brand focus:outline-none"
              />
            </div>
            <ul role="listbox" aria-multiselectable={!single} className="max-h-56 overflow-y-auto py-1">
              {found.slice(0, MAX_SHOWN).map((option) => {
                const selected = values.includes(option.value);
                return (
                  <li key={option.value} role="option" aria-selected={selected}>
                    <button
                      type="button"
                      onClick={() => choose(option.value)}
                      className={cn("flex w-full items-center gap-2 px-3 py-1.5 text-left text-sm hover:bg-subtle", selected && "bg-brand-soft/45")}
                    >
                      <Check className={cn("h-3.5 w-3.5 shrink-0 text-brand", !selected && "invisible")} />
                      <span className="min-w-0">
                        <span className="block truncate text-ink">{option.label}</span>
                        {option.hint && <span className="block truncate text-xs text-ink-muted">{option.hint}</span>}
                      </span>
                    </button>
                  </li>
                );
              })}
              {!found.length && !canCreate && <li className="px-3 py-3 text-center text-xs text-ink-muted">{onCreate && !wanted ? "Type a name to add the first one." : "Nothing found"}</li>}
              {found.length > MAX_SHOWN && <li className="px-3 py-2 text-xs text-ink-muted">Type to search {found.length - MAX_SHOWN} more.</li>}
            </ul>
            {canCreate && (
              <div className="border-t border-borderline p-1">
                <button
                  type="button"
                  disabled={creating}
                  onClick={() => void create()}
                  className="flex w-full items-center gap-2 rounded-md px-2 py-2 text-left text-sm font-medium text-brand transition-colors hover:bg-brand-soft focus:bg-brand-soft focus:outline-none disabled:opacity-60"
                >
                  {creating ? <Loader2 className="h-3.5 w-3.5 shrink-0 animate-spin" /> : <Plus className="h-3.5 w-3.5 shrink-0" />}
                  <span className="min-w-0 truncate">Add “{newLabel}”</span>
                </button>
              </div>
            )}
          </div>
        )}
      </div>
    </Field>
  );
}
