"use client";

import React, { useEffect, useRef, useState } from "react";
import { ChevronDown } from "lucide-react";

/** The Actions button of a row. The menu is placed on the screen and not in the table, which would cut it off. */
export function ActionsMenu({ label, items }: { label: string; items: Array<{ label: string; onSelect: () => void }> }) {
  const [place, setPlace] = useState<{ top: number; right: number } | null>(null);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!place) return;
    const close = () => setPlace(null);
    const onPointer = (event: MouseEvent) => {
      if (!box.current?.contains(event.target as Node)) close();
    };
    document.addEventListener("mousedown", onPointer);
    // The menu would stay behind when the page or the table moves.
    window.addEventListener("scroll", close, true);
    window.addEventListener("resize", close);
    return () => {
      document.removeEventListener("mousedown", onPointer);
      window.removeEventListener("scroll", close, true);
      window.removeEventListener("resize", close);
    };
  }, [place]);

  const toggle = (event: React.MouseEvent<HTMLButtonElement>) => {
    const button = event.currentTarget.getBoundingClientRect(), height = items.length * 34 + 10;
    const below = button.bottom + 4;
    setPlace(place ? null : { top: below + height > window.innerHeight ? button.top - height - 4 : below, right: document.documentElement.clientWidth - button.right });
  };
  return (
    <div ref={box} className="inline-block" onKeyDown={(event) => event.key === "Escape" && setPlace(null)}>
      <button
        type="button"
        aria-label={label}
        aria-expanded={Boolean(place)}
        onClick={toggle}
        className="inline-flex h-8 items-center gap-1 whitespace-nowrap rounded-lg border border-indigo-100 bg-brand-soft px-3 text-xs font-medium text-brand hover:bg-indigo-100"
      >
        Actions <ChevronDown className="h-3.5 w-3.5" />
      </button>
      {place && (
        <div style={place} className="fixed z-40 w-40 rounded-lg border border-borderline bg-white p-1 shadow-floating">
          {items.map((item) => (
            <button
              key={item.label}
              type="button"
              onClick={() => {
                setPlace(null);
                item.onSelect();
              }}
              className="block w-full rounded px-2.5 py-1.5 text-left text-sm text-ink hover:bg-subtle"
            >
              {item.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
