"use client";

import { useCallback, useState } from "react";
import Link from "next/link";
import { ArrowDown, ArrowUp, Eye, Info } from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Select } from "@/components/ui/Input";
import { useToast } from "@/components/ui/ToastProvider";
import { ConfirmModal } from "@/features/batches/ConfirmModal";
import { layoutsApi } from "@/lib/api";
import { unwrapData } from "@/lib/api-client";
import { cn, formatDateTime } from "@/lib/cn";
import { canUseForAll } from "@/lib/nav-access";
import { useLiveData, type LiveRun } from "@/lib/useLiveData";
import type { LayoutPageKey, ManagedColumn, ManagedLayout } from "./types";

/** Changes that are not saved yet, and the version they were made on. */
type Edit = { columns: ManagedColumn[]; version: number };
type Question = "publish" | "reset" | "discard";

const stateOf = ({ hasDraft, isPublished }: ManagedLayout) => (hasDraft ? "Draft" : isPublished ? "Published" : "Original columns");

export function LayoutManager() {
  const toast = useToast(), auth = useAuth();
  const [layouts, setLayouts] = useState<ManagedLayout[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [key, setKey] = useState<LayoutPageKey>("leads");
  const [edit, setEdit] = useState<Edit | null>(null);
  const [busy, setBusy] = useState(false);
  const [question, setQuestion] = useState<Question | null>(null);
  const closeQuestion = useCallback(() => setQuestion(null), []);
  const canEdit = canUseForAll(auth, "layouts:edit"), canPublish = canUseForAll(auth, "layouts:publish");

  const load = useCallback(async (run: LiveRun) => {
    try {
      const all = unwrapData<ManagedLayout[]>(await layoutsApi.list());
      if (!run.isCurrent()) return;
      setLayouts(all);
      setFailed(false);
    } catch {
      if (run.isCurrent()) setFailed(true);
    }
  }, []);
  const reload = useLiveData(load);

  const layout = layouts?.find((item) => item.key === key);
  if (!layout)
    return <Card className="p-8 text-center text-sm text-ink-muted">{failed ? "The layouts could not be loaded. Check your connection. The page tries again on its own every few seconds." : "Loading the layouts…"}</Card>;

  const columns = edit?.columns ?? layout.columns;
  // While a change is being saved, the version on the screen is briefly behind its own save.
  const isStale = !busy && edit !== null
    && (edit.version !== layout.version || edit.columns.length !== layout.columns.length || edit.columns.some(({ key: column }) => !layout.columns.some((item) => item.key === column)));
  const change = (next: ManagedColumn[]) => setEdit({ columns: next, version: edit?.version ?? layout.version });
  const move = (index: number, by: -1 | 1) => {
    const next = [...columns];
    [next[index], next[index + by]] = [next[index + by]!, next[index]!];
    change(next);
  };
  const choosePage = (next: LayoutPageKey) => {
    if (edit && !window.confirm(`Leave ${layout.label}? Your unsaved changes are lost.`)) return;
    setEdit(null);
    setKey(next);
  };

  /** A refused change stays on the screen, so nothing that was set up is lost. */
  const run = async (request: () => Promise<unknown>, done: string) => {
    setBusy(true);
    try {
      await request();
      // Shows the saved layout before the unsaved one is dropped, so the list does not jump back for a moment.
      await reload();
      setEdit(null);
      toast.success(done);
    } catch (err) {
      await reload();
      toast.error("The change was not saved", err instanceof Error ? err.message : "Please try again.");
    } finally {
      setQuestion(null);
      setBusy(false);
    }
  };
  const save = () => run(() => layoutsApi.saveDraft(key, columns.map((column) => ({ key: column.key, shown: column.shown })), edit?.version ?? layout.version), "Draft saved. Use Preview to check it.");
  const questions: Record<Question, { title: string; label: string; text: string; confirm: () => void }> = {
    publish: {
      title: `Publish ${layout.label}?`,
      label: "Publish",
      text: `Everybody who can open this page gets these columns within a few seconds.${layout.hasExport ? " Its exports leave out the hidden columns too." : ""}`,
      confirm: () => void run(() => layoutsApi.publish(key, layout.version), "Layout published for everybody"),
    },
    reset: {
      title: `Reset ${layout.label}?`,
      label: "Reset to Default",
      text: "Everybody gets the original columns back at once. The draft is removed too.",
      confirm: () => void run(() => layoutsApi.reset(key, layout.version), "The original columns are back"),
    },
    discard: {
      title: `Discard the draft of ${layout.label}?`,
      label: "Discard Draft",
      text: "The draft is removed. What everybody sees now does not change.",
      confirm: () => void run(() => layoutsApi.discardDraft(key, layout.version), "Draft discarded"),
    },
  };
  const asked = question && questions[question];
  const needsSaving = edit !== null ? "Save the draft first" : undefined;

  return (
    <div className="space-y-4">
      <div className="flex items-start gap-2 rounded-card border border-sky-200 bg-sky-50 px-4 py-3 text-sm text-sky-900">
        <Info className="mt-0.5 h-4 w-4 shrink-0" />
        <p><strong className="font-semibold">Hiding a column is not security.</strong> It only tidies the page. People who can open the page still receive the hidden data from the CRM. To keep data away from somebody, change their permissions.</p>
      </div>

      <Card>
        <div className="flex flex-wrap items-end justify-between gap-3 border-b border-borderline p-4">
          <div className="w-full sm:w-72">
            <Select label="Page" value={key} disabled={busy} onChange={(event) => choosePage(event.target.value as LayoutPageKey)} options={layouts!.map((item) => ({ value: item.key, label: `${item.label} (${stateOf(item)})` }))} />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            {canEdit && <Button size="sm" loading={busy && !question} disabled={busy || !edit || isStale} onClick={() => void save()}>Save Draft</Button>}
            {layout.hasDraft && !edit && (
              <Link href={`${layout.path}?layout=draft`} target="_blank"><Button size="sm" variant="secondary" icon={<Eye className="h-3.5 w-3.5" />}>Preview</Button></Link>
            )}
            {canEdit && layout.hasDraft && <Button size="sm" variant="secondary" disabled={busy || edit !== null} title={needsSaving} onClick={() => setQuestion("discard")}>Discard Draft</Button>}
            {canPublish && layout.hasDraft && <Button size="sm" variant="soft" disabled={busy || edit !== null} title={needsSaving} onClick={() => setQuestion("publish")}>Publish</Button>}
            {canPublish && (layout.hasDraft || layout.isPublished) && <Button size="sm" variant="danger" disabled={busy || edit !== null} title={needsSaving} onClick={() => setQuestion("reset")}>Reset to Default</Button>}
          </div>
        </div>

        <div className="space-y-1 border-b border-borderline px-4 py-3 text-xs text-ink-secondary">
          <p>
            {layout.isPublished ? `Published by ${layout.publishedBy ?? "a former employee"} on ${formatDateTime(layout.publishedAt)}.` : "Nothing is published. Everybody sees the original columns."}
            {layout.hasDraft && " The list below is the draft. Nobody else sees it until it is published."}
            {edit && !isStale && " You have unsaved changes."}
          </p>
          {layout.hasExport && <p>The Excel, CSV and PDF files leave out hidden columns after publishing. Their order stays the same.</p>}
          {layout.hasCustomFields && <p>A new custom field stays hidden here until you turn it on and publish. Custom fields are not part of any export.</p>}
          {isStale && (
            <p role="alert" className="flex flex-wrap items-center gap-2 text-sm font-medium text-rose-700">
              This page's layout or fields were changed meanwhile, so your changes cannot be saved.
              <Button size="sm" variant="secondary" disabled={busy} onClick={() => setEdit(null)}>Load the Latest Version</Button>
            </p>
          )}
        </div>

        {layout.hasNumbers && <p className="border-b border-borderline px-4 py-3 text-sm text-ink-muted"># is always the first column.</p>}
        <ul className="divide-y divide-borderline">
          {columns.map((column, index) => (
            <li key={column.key} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-2.5">
              {canEdit && (
                <span className="flex">
                  <Button size="sm" variant="ghost" className="px-1.5" disabled={busy || isStale || index === 0} aria-label={`Move ${column.label} up`} icon={<ArrowUp className="h-3.5 w-3.5" />} onClick={() => move(index, -1)} />
                  <Button size="sm" variant="ghost" className="px-1.5" disabled={busy || isStale || index === columns.length - 1} aria-label={`Move ${column.label} down`} icon={<ArrowDown className="h-3.5 w-3.5" />} onClick={() => move(index, 1)} />
                </span>
              )}
              <span className={cn("min-w-[160px] flex-1 break-words text-sm font-medium", column.shown ? "text-ink" : "text-ink-muted")}>{column.label}</span>
              {column.isNew && <Badge tone="sky">New</Badge>}
              {column.isCustom && <Badge tone="indigo">Custom Field</Badge>}
              {column.isFixed ? <Badge tone="slate">Always Shown</Badge> : (
                <label className="flex items-center gap-2 text-sm text-ink-secondary">
                  <input
                    type="checkbox"
                    checked={column.shown}
                    disabled={!canEdit || busy || isStale}
                    aria-label={`Show ${column.label}`}
                    onChange={() => change(columns.map((item) => (item.key === column.key ? { ...item, shown: !item.shown } : item)))}
                    className="h-4 w-4 rounded border-slate-300 text-brand focus:ring-brand/25"
                  />
                  Show
                </label>
              )}
            </li>
          ))}
        </ul>
      </Card>

      {asked && <ConfirmModal title={asked.title} confirmLabel={asked.label} busy={busy} onConfirm={asked.confirm} onClose={closeQuestion}>{asked.text}</ConfirmModal>}
    </div>
  );
}
