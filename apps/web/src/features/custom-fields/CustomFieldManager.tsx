"use client";

import { useCallback, useState } from "react";
import { ArrowDown, ArrowUp, Plus } from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Tabs } from "@/components/ui/Tabs";
import { useToast } from "@/components/ui/ToastProvider";
import { customFieldsApi } from "@/lib/api";
import { unwrapData } from "@/lib/api-client";
import { cn } from "@/lib/cn";
import { canUseForAll } from "@/lib/nav-access";
import { useLiveData, type LiveRun } from "@/lib/useLiveData";
import { forgetLeadOptions } from "@/features/leads/leadOptions";
import { BuiltInFieldList } from "./BuiltInFieldList";
import { BuiltInFieldModal } from "./BuiltInFieldModal";
import { FieldModal } from "./FieldModal";
import { FIELD_TYPES, requiredWarning, type CustomFieldFormData, type ManagedBuiltInField, type ManagedField } from "./types";

const WHERE: Record<string, string> = {
  lead: "These fields show in the lead form and in the lead's details.",
  application: "These fields show in the Additional Details tab of an application.",
  "consultancy-payment": "These fields show in the Cons Fee payment form and on the student's statement. They are not printed on the receipt.",
};
const move = (fields: ManagedField[], index: number, by: -1 | 1) => {
  const ids = fields.map(({ id }) => id);
  [ids[index], ids[index + by]] = [ids[index + by]!, ids[index]!];
  return ids;
};
const recordsText = (count: number) => (count ? `Filled in on ${count} ${count === 1 ? "record" : "records"}` : "Not filled in anywhere");

export function CustomFieldManager() {
  const toast = useToast(), auth = useAuth();
  const [forms, setForms] = useState<CustomFieldFormData[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [key, setKey] = useState("lead");
  const [busy, setBusy] = useState(false);
  const [editing, setEditing] = useState<ManagedField | "new" | null>(null);
  const [editingBuiltIn, setEditingBuiltIn] = useState<ManagedBuiltInField | null>(null);
  const canAdd = canUseForAll(auth, "custom-fields:add"), canEdit = canUseForAll(auth, "custom-fields:edit"), canDelete = canUseForAll(auth, "custom-fields:delete");

  const load = useCallback(async (run: LiveRun) => {
    try {
      const all = unwrapData<CustomFieldFormData[]>(await customFieldsApi.list());
      if (!run.isCurrent()) return;
      setForms(all);
      setFailed(false);
    } catch {
      if (run.isCurrent()) setFailed(true);
    }
  }, []);
  const reload = useLiveData(load);

  /** Saves one change and shows the form it leaves. Returns the reason when it was refused. */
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

  const form = forms?.find((item) => item.key === key);
  if (!form)
    return <Card className="p-8 text-center text-sm text-ink-muted">{failed ? "The custom fields could not be loaded. Check your connection. The page tries again on its own every few seconds." : "Loading the custom fields…"}</Card>;

  const shown = form.fields.filter(({ isHidden }) => !isHidden), hidden = form.fields.filter(({ isHidden }) => isHidden);
  const isFull = shown.length >= form.maxFields;
  const remove = (field: ManagedField) => {
    const question = field.valueCount
      ? `Delete "${field.label}" from the form? Its values on ${field.valueCount} ${field.valueCount === 1 ? "record are" : "records are"} kept, and you can restore it.`
      : `Delete "${field.label}" for good? It is not filled in anywhere.`;
    if (window.confirm(question)) void change(() => customFieldsApi.remove(key, field.id), field.valueCount ? "Field deleted. Its old values are kept." : "Field deleted");
  };
  const restore = (field: ManagedField) => {
    const warning = field.isRequired ? requiredWarning(form, field.emptyCount) : "";
    if (!warning || window.confirm(`Restore "${field.label}" as a required field? ${warning}`)) void change(() => customFieldsApi.restore(key, field.id), "Field restored");
  };
  const name = (field: ManagedField) => (
    <div className="min-w-[160px] flex-1">
      <p className={cn("break-words text-sm font-medium", field.isHidden ? "text-ink-muted" : "text-ink")}>{field.label}</p>
      <p className="break-words text-xs text-ink-muted">{[FIELD_TYPES[field.type], recordsText(field.valueCount), field.hint].filter(Boolean).join(" · ")}</p>
    </div>
  );

  return (
    <div className="space-y-4">
      <Tabs variant="underline" active={key} onChange={setKey} items={forms!.map((item) => ({ id: item.key, label: item.label, count: item.fields.filter(({ isHidden }) => !isHidden).length }))} />
      <Card>
        <div className="flex flex-wrap items-center justify-between gap-3 border-b border-borderline p-4">
          <p className="text-sm text-ink-secondary">{WHERE[form.key]}{isFull && ` This form has the most fields it can have, ${form.maxFields}.`}</p>
          {canAdd && <Button size="sm" disabled={isFull} icon={<Plus className="h-3.5 w-3.5" />} onClick={() => setEditing("new")}>Add Field</Button>}
        </div>
        {shown.length ? (
          <ul className="divide-y divide-borderline">
            {shown.map((field, index) => (
              <li key={field.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
                {canEdit && (
                  <span className="flex">
                    <Button size="sm" variant="ghost" className="px-1.5" disabled={busy || index === 0} aria-label={`Move ${field.label} up`} icon={<ArrowUp className="h-3.5 w-3.5" />} onClick={() => void change(() => customFieldsApi.reorder(key, move(shown, index, -1)), "Order saved")} />
                    <Button size="sm" variant="ghost" className="px-1.5" disabled={busy || index === shown.length - 1} aria-label={`Move ${field.label} down`} icon={<ArrowDown className="h-3.5 w-3.5" />} onClick={() => void change(() => customFieldsApi.reorder(key, move(shown, index, 1)), "Order saved")} />
                  </span>
                )}
                {name(field)}
                <Badge tone={field.isRequired ? "amber" : "slate"}>{field.isRequired ? "Required" : "Optional"}</Badge>
                {canEdit && <Button size="sm" variant="secondary" disabled={busy} aria-label={`Edit ${field.label}`} onClick={() => setEditing(field)}>Edit</Button>}
                {canDelete && <Button size="sm" variant="danger" disabled={busy} aria-label={`Delete ${field.label}`} onClick={() => remove(field)}>Delete</Button>}
              </li>
            ))}
          </ul>
        ) : <p className="p-8 text-center text-sm text-ink-muted">No extra fields yet. The form works as before.</p>}
      </Card>

      {hidden.length > 0 && (
        <Card>
          <div className="border-b border-borderline p-4">
            <h2 className="text-sm font-semibold text-ink">Deleted Fields With Old Values</h2>
            <p className="mt-0.5 text-xs text-ink-muted">They are no longer in the form. Their names stay reserved.</p>
          </div>
          <ul className="divide-y divide-borderline">
            {hidden.map((field) => (
              <li key={field.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
                {name(field)}
                {canDelete && <Button size="sm" variant="secondary" disabled={busy || isFull} aria-label={`Restore ${field.label}`} onClick={() => restore(field)}>Restore</Button>}
              </li>
            ))}
          </ul>
        </Card>
      )}

      <BuiltInFieldList
        fields={form.builtInFields}
        busy={busy}
        canEdit={canEdit}
        canHide={canDelete}
        onEdit={setEditingBuiltIn}
        onHide={(field) => void change(() => customFieldsApi.hideBuiltIn(key, field.key), "Field hidden. Its saved values are kept.")}
        onRestore={(field) => void change(() => customFieldsApi.restoreBuiltIn(key, field.key), "Field restored")}
      />

      {editingBuiltIn && (
        <BuiltInFieldModal
          key={editingBuiltIn.key}
          field={editingBuiltIn}
          onClose={() => setEditingBuiltIn(null)}
          onSave={(input) => save(() => customFieldsApi.changeBuiltIn(key, editingBuiltIn.key, input), "Field saved")}
        />
      )}

      {editing && (
        <FieldModal
          key={editing === "new" ? "new" : editing.id}
          form={form}
          field={editing === "new" ? null : editing}
          onClose={() => setEditing(null)}
          onSave={(input) => editing === "new"
            ? save(() => customFieldsApi.add(key, input), "Field added")
            : save(() => customFieldsApi.change(key, editing.id, input), "Field saved")}
        />
      )}
    </div>
  );
}
