import { Badge } from "@/components/ui/Badge";
import { cn } from "@/lib/cn";
import { permissionLabel } from "@/lib/nav-access";

export interface PermissionChoice {
  permission: string;
  /** Whose records it covers. */
  scope: string;
  /** Cannot be ticked, because the signed-in user does not have this access. */
  disabled?: boolean;
}

/** The list of permissions in the Access popup and the Add Employee form. */
export function PermissionChecklist({ choices, enabled, onChange, emptyText }: {
  choices: PermissionChoice[];
  enabled: string[];
  onChange: (enabled: string[]) => void;
  emptyText: string;
}) {
  return (
    <div className="grid gap-2 sm:grid-cols-2">
      {choices.map(({ permission, scope, disabled }) => (
        <label
          key={permission}
          title={disabled ? "You do not have this access, so you cannot give it." : undefined}
          className={cn("flex items-center justify-between gap-2 rounded-lg border border-borderline px-3 py-2 text-xs", disabled ? "cursor-not-allowed opacity-50" : "cursor-pointer")}
        >
          <span className="flex items-center gap-2 font-mono text-ink">
            <input
              type="checkbox"
              disabled={disabled}
              checked={enabled.includes(permission)}
              onChange={(event) => onChange(event.target.checked ? [...enabled, permission] : enabled.filter((item) => item !== permission))}
              className="rounded border-slate-300 text-brand"
            />
            {permissionLabel(permission)}
          </span>
          <Badge tone="slate">{scope}</Badge>
        </label>
      ))}
      {choices.length === 0 && <p className="col-span-full py-6 text-center text-xs text-ink-muted">{emptyText}</p>}
    </div>
  );
}
