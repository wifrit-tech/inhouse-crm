"use client";

import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { cn } from "@/lib/cn";
import type { ManagedBuiltInField } from "./types";

/** The CRM's own fields of a form. They can be renamed, and those the CRM does not need can be hidden. */
export function BuiltInFieldList({ fields, busy, canEdit, canHide, onEdit, onHide, onRestore }: {
  fields: ManagedBuiltInField[];
  busy: boolean;
  canEdit: boolean;
  canHide: boolean;
  onEdit: (field: ManagedBuiltInField) => void;
  onHide: (field: ManagedBuiltInField) => void;
  onRestore: (field: ManagedBuiltInField) => void;
}) {
  const hide = (field: ManagedBuiltInField) => {
    if (window.confirm(`Hide "${field.label}"? ${field.hideEffect} Saved values are kept, and you can restore the field.`)) onHide(field);
  };
  return (
    <Card>
      <div className="border-b border-borderline p-4">
        <h2 className="text-sm font-semibold text-ink">CRM Fields</h2>
        <p className="mt-0.5 text-xs text-ink-muted">The fields this form always had. You can rename most of them and hide the ones the CRM does not need. Only the form changes.</p>
      </div>
      <ul className="divide-y divide-borderline">
        {fields.map((field) => {
          const details = [
            field.section,
            field.label !== field.originalLabel && `Original name: ${field.originalLabel}`,
            field.hint,
            field.neededFor && `Cannot be hidden: ${field.neededFor}`,
          ].filter(Boolean);
          return (
            <li key={field.key} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
              <div className="min-w-[160px] flex-1">
                <p className={cn("break-words text-sm font-medium", field.isHidden ? "text-ink-muted" : "text-ink")}>{field.label}</p>
                {details.length > 0 && <p className="break-words text-xs text-ink-muted">{details.join(" · ")}</p>}
              </div>
              {field.isHidden && <Badge tone="slate">Hidden</Badge>}
              {canEdit && field.canRename && !field.isHidden && <Button size="sm" variant="secondary" disabled={busy} aria-label={`Edit ${field.label}`} onClick={() => onEdit(field)}>Edit</Button>}
              {canHide && field.hideEffect && (field.isHidden
                ? <Button size="sm" variant="secondary" disabled={busy} aria-label={`Restore ${field.label}`} onClick={() => onRestore(field)}>Restore</Button>
                : <Button size="sm" variant="danger" disabled={busy} aria-label={`Hide ${field.label}`} onClick={() => hide(field)}>Hide</Button>)}
            </li>
          );
        })}
      </ul>
    </Card>
  );
}
