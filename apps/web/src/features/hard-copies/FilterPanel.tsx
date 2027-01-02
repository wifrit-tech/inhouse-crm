"use client";

import React, { useState } from "react";
import { SlidersHorizontal } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Input } from "@/components/ui/Input";
import { cn } from "@/lib/cn";

/** The search is always there. On a phone the other filters open with a button, so the list is on the first screen. */
export function FilterPanel({ search, onSearch, placeholder = "Name, father name, student ID or mobile", used, onClear, children }: {
  search: string;
  onSearch: (search: string) => void;
  placeholder?: string;
  /** How many other filters are in use. */
  used: number;
  onClear: () => void;
  children: React.ReactNode;
}) {
  const [open, setOpen] = useState(false);
  return (
    <Card className="mb-4 p-3 sm:p-4">
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        <div className="flex items-end gap-2">
          <div className="min-w-0 flex-1"><Input label="Search" type="search" maxLength={100} placeholder={placeholder} value={search} onChange={(event) => onSearch(event.target.value)} /></div>
          <Button variant={used ? "soft" : "secondary"} className="sm:hidden" aria-expanded={open} icon={<SlidersHorizontal className="h-4 w-4" />} onClick={() => setOpen(!open)}>Filters{used ? ` (${used})` : ""}</Button>
        </div>
        <div className={cn("gap-3 sm:contents", open ? "grid" : "hidden")}>{children}</div>
      </div>
      {(search || used > 0) && <Button size="sm" variant="ghost" className="mt-3" onClick={onClear}>Clear filters</Button>}
    </Card>
  );
}
