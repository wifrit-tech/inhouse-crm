"use client";

import { useCallback, useState } from "react";
import { ArrowDown, ArrowUp, Plus } from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { useToast } from "@/components/ui/ToastProvider";
import { dropdownsApi } from "@/lib/api";
import { unwrapData } from "@/lib/api-client";
import { cn } from "@/lib/cn";
import { canUseForAll } from "@/lib/nav-access";
import { useLiveData, type LiveRun } from "@/lib/useLiveData";
import { forgetLeadOptions } from "@/features/leads/leadOptions";
import { OptionModal } from "./OptionModal";
import type { Dropdown, DropdownOption } from "./types";

/** The order of the list on the left. */
const SHOWN = [
  "lead-status", "lead-source", "lead-purpose", "follow-up-type", "call-result", "lead-response", "payment-mode",
  "application-status", "exam-status", "exam-type", "exam-mode", "invitation-status", "visa-status", "flight-ticket-status", "document-type", "branch-type",
];

const move = (options: DropdownOption[], index: number, by: -1 | 1) => {
  const ids = options.map(({ id }) => id);
  [ids[index], ids[index + by]] = [ids[index + by]!, ids[index]!];
  return ids;
};

export function DropdownManager() {
  const toast = useToast();
  const auth = useAuth();
  const [lists, setLists] = useState<Dropdown[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [key, setKey] = useState(SHOWN[0]!);
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<DropdownOption | "new" | null>(null);
  const canAdd = canUseForAll(auth, "dropdowns:add"), canEdit = canUseForAll(auth, "dropdowns:edit"), canDelete = canUseForAll(auth, "dropdowns:delete");

  const load = useCallback(async (run: LiveRun) => {
    try {
      const all = unwrapData<Dropdown[]>(await dropdownsApi.list());
      if (!run.isCurrent()) return;
      setLists(SHOWN.flatMap((name) => all.find((list) => list.key === name) ?? []));
      setFailed(false);
    } catch {
      if (run.isCurrent()) setFailed(true);
    }
  }, []);
  const reload = useLiveData(load);

  const list = lists?.find((item) => item.key === key);
  const nameOf = (code: string) => list?.options.find((option) => option.code === code)?.label ?? code;

  /** Saves one change and shows the list it leaves. Returns the reason when it was refused. */
  const save = async (request: () => Promise<unknown>, done: string): Promise<string | null> => {
    setBusy(true);
    try {
      await request();
      forgetLeadOptions();
      toast.success(done);
      return null;
    } catch (err) {
      return err instanceof Error ? err.message : "Please try again.";
    } finally {
      await reload();
      setBusy(false);
    }
  };
  const change = async (request: () => Promise<unknown>, done: string) => {
    const reason = await save(request, done);
    if (reason) toast.error("The change was not saved", reason);
  };

  if (!list)
    return <Card className="p-8 text-center text-sm text-ink-muted">{failed ? "The dropdowns could not be loaded. Check your connection. The page tries again on its own every few seconds." : "Loading the dropdowns…"}</Card>;

  return (
    <div className="grid items-start gap-4 lg:grid-cols-[240px_minmax(0,1fr)]">
      <Card className="flex gap-1 overflow-x-auto p-2 lg:flex-col">
        {lists!.map((item) => (
          <button
            key={item.key}
            type="button"
            aria-pressed={item.key === key}
            onClick={() => setKey(item.key)}
            className={cn("flex shrink-0 items-center justify-between gap-3 whitespace-nowrap rounded-lg px-3 py-2 text-left text-sm", item.key === key ? "bg-brand-soft font-medium text-brand" : "text-ink-secondary hover:bg-subtle hover:text-ink")}
          >
            {item.label}
            <span className="text-xs text-ink-muted">{item.options.length}</span>
          </button>
        ))}
      </Card>

      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-borderline p-4">
          <h2 className="text-sm font-semibold text-ink">{list.label}</h2>
          {canAdd && list.canAdd && <Button size="sm" icon={<Plus className="h-3.5 w-3.5" />} onClick={() => setEditing("new")}>Add Option</Button>}
        </div>
        {list.options.length ? (
          <ul className="divide-y divide-borderline">
            {list.options.map((option, index) => (
              <li key={option.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
                {canEdit && (
                  <span className="flex">
                    <Button size="sm" variant="ghost" className="px-1.5" disabled={busy || index === 0} aria-label={`Move ${option.label} up`} icon={<ArrowUp className="h-3.5 w-3.5" />} onClick={() => void change(() => dropdownsApi.reorder(key, move(list.options, index, -1)), "Order saved")} />
                    <Button size="sm" variant="ghost" className="px-1.5" disabled={busy || index === list.options.length - 1} aria-label={`Move ${option.label} down`} icon={<ArrowDown className="h-3.5 w-3.5" />} onClick={() => void change(() => dropdownsApi.reorder(key, move(list.options, index, 1)), "Order saved")} />
                  </span>
                )}
                <div className="min-w-[160px] flex-1">
                  <p className={cn("break-words text-sm font-medium", option.isActive ? "text-ink" : "text-ink-muted")}>{option.label}</p>
                  {(option.worksLike || option.isAutomatic) && (
                    <p className="text-xs text-ink-muted">{option.worksLike ? `Works like ${nameOf(option.worksLike)}` : "The CRM sets this itself. It is not in the form."}</p>
                  )}
                </div>
                {!option.isActive && <Badge tone="amber">Switched off</Badge>}
                <Badge tone={option.isBuiltIn ? "slate" : "indigo"}>{option.isSystem ? "Needed by the CRM" : option.isBuiltIn ? "Built-in" : "Added"}</Badge>
                {canEdit && <Button size="sm" variant="secondary" disabled={busy} aria-label={`Rename ${option.label}`} onClick={() => setEditing(option)}>Rename</Button>}
                {canEdit && !option.isSystem && (
                  <Button size="sm" variant="secondary" disabled={busy} aria-label={`Switch ${option.isActive ? "off" : "on"} ${option.label}`} onClick={() => void change(() => dropdownsApi.setActive(key, option.id, !option.isActive), option.isActive ? "Option switched off" : "Option switched on")}>
                    {option.isActive ? "Switch Off" : "Switch On"}
                  </Button>
                )}
                {canDelete && !option.isBuiltIn && (
                  <Button size="sm" variant="danger" disabled={busy} aria-label={`Delete ${option.label}`} onClick={() => { if (window.confirm(`Delete "${option.label}" for good? This works only while nothing uses it.`)) void change(() => dropdownsApi.remove(key, option.id), "Option deleted"); }}>
                    Delete
                  </Button>
                )}
              </li>
            ))}
          </ul>
        ) : <p className="p-8 text-center text-sm text-ink-muted">No options yet.</p>}
      </Card>

      {editing && (
        <OptionModal
          key={editing === "new" ? "new" : editing.id}
          list={list}
          option={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onSave={(label, worksLike) =>
            editing === "new"
              ? save(() => dropdownsApi.add(key, { label, ...(worksLike ? { worksLike } : {}) }), "Option added")
              : save(() => dropdownsApi.rename(key, editing.id, label), "Option renamed")}
        />
      )}
    </div>
  );
}
