"use client";

import React, { useEffect, useRef, useState } from "react";
import { CalendarDays } from "lucide-react";
import { cn } from "@/lib/cn";
import { Field } from "./Input";

const toShown = (iso: string) => (/^\d{4}-\d{2}-\d{2}$/.test(iso) ? iso.split("-").reverse().join("-") : "");
/** Empty when the text is not a complete, real date. */
const toIso = (shown: string) => {
  const [, day, month, year] = /^(\d{2})-(\d{2})-(\d{4})$/.exec(shown) ?? [];
  if (!year) return "";
  const iso = `${year}-${month}-${day}`;
  const date = new Date(`${iso}T00:00:00Z`);
  return !Number.isNaN(date.getTime()) && date.toISOString().startsWith(iso) ? iso : "";
};
const withDashes = (text: string) => {
  const digits = text.replace(/\D/g, "").slice(0, 8);
  return [digits.slice(0, 2), digits.slice(2, 4), digits.slice(4)].filter(Boolean).join("-");
};

/** A date typed or picked as DD-MM-YYYY in every browser. The value is an ISO day (YYYY-MM-DD) or empty. */
export function DateInput({ label, hint, error, required, value, onChange, className, disabled, "aria-label": ariaLabel }: {
  label?: string;
  hint?: string;
  error?: string;
  required?: boolean;
  value: string;
  onChange: (iso: string) => void;
  className?: string;
  disabled?: boolean;
  "aria-label"?: string;
}) {
  const [text, setText] = useState(toShown(value));
  const [touched, setTouched] = useState(false);
  const picker = useRef<HTMLInputElement>(null);

  // Follow changes from outside, such as "Clear All", without disturbing a half-typed date.
  useEffect(() => {
    setText((current) => (toIso(current) === value ? current : toShown(value)));
  }, [value]);

  const incomplete = touched && text !== "" && !toIso(text);
  const openPicker = () => {
    try {
      picker.current?.showPicker();
    } catch {
      picker.current?.focus();
    }
  };

  return (
    <Field label={label} hint={hint} error={error ?? (incomplete ? "Enter a real date as DD-MM-YYYY." : undefined)} required={required}>
      <div className={cn("relative", className)}>
        <input
          type="text"
          inputMode="numeric"
          placeholder="DD-MM-YYYY"
          aria-label={ariaLabel ?? label}
          required={required}
          disabled={disabled}
          value={text}
          onChange={(e) => {
            const next = withDashes(e.target.value);
            setText(next);
            const iso = toIso(next);
            if (iso !== value) onChange(iso);
          }}
          onBlur={() => setTouched(true)}
          onFocus={() => setTouched(false)}
          className={cn(
            "h-9 w-full rounded-lg border border-borderline bg-white pl-3 pr-9 text-sm text-ink placeholder:text-ink-muted focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/15 disabled:bg-subtle",
            (error || incomplete) && "border-rose-300",
          )}
        />
        <button
          type="button"
          disabled={disabled}
          onClick={openPicker}
          className="absolute right-1.5 top-1.5 rounded p-1 text-ink-muted hover:text-brand"
          aria-label="Open calendar"
        >
          <CalendarDays className="h-4 w-4" />
        </button>
        <input
          ref={picker}
          type="date"
          tabIndex={-1}
          aria-hidden="true"
          value={value}
          onChange={(e) => {
            setText(toShown(e.target.value));
            onChange(e.target.value);
          }}
          className="pointer-events-none absolute bottom-0 right-0 h-px w-px opacity-0"
        />
      </div>
    </Field>
  );
}
