"use client";

import React, { useCallback, useState } from "react";
import { HARD_COPY_LABELS, HARD_COPY_REMOVAL_LABELS, hardCopyProgress, MANDATORY_HARD_COPIES, OPTIONAL_HARD_COPIES, type HardCopyDocument } from "@crm/shared/hard-copies";
import { istDay } from "@crm/shared/ist";
import { useAuth } from "@/components/AuthProvider";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { DateInput } from "@/components/ui/DateInput";
import { Select } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/ToastProvider";
import { calendarDay, errorText, momentDay } from "@/features/batches/types";
import { LoadError } from "@/features/documents/LoadError";
import { useDocumentData } from "@/features/documents/useDocumentData";
import { ApiError, unwrapData } from "@/lib/api-client";
import { canUseHardCopies } from "@/lib/nav-access";
import { RemoveForm } from "./RemoveForm";
import { hardCopiesApi, type HardCopyStudent } from "./types";

const GROUPS = [
  { title: "Mandatory", note: "needed for Received", documents: MANDATORY_HARD_COPIES, tone: "amber" },
  { title: "Optional", note: "can be added any time", documents: OPTIONAL_HARD_COPIES, tone: "slate" },
] as const;

function Detail({ label, value }: { label: string; value: string | null }) {
  return (
    <div className="min-w-0">
      <p className="text-xs text-ink-muted">{label}</p>
      <p className="break-words text-sm font-medium text-ink">{value || "—"}</p>
    </div>
  );
}

/** One student's papers: what came and when, what can be received now, and why not. Without the permission it only shows them. */
export function ReceiveModal({ studentId, name, onClose, onChanged }: { studentId: string; name: string; onClose: () => void; onChanged: () => void }) {
  const auth = useAuth(), toast = useToast(), canManage = canUseHardCopies(auth, "hard-copies:manage");
  const fetch = useCallback(() => hardCopiesApi.student(studentId), [studentId]);
  const { data, error, reload } = useDocumentData<HardCopyStudent>(fetch);
  const [date, setDate] = useState(() => istDay(new Date()));
  // Empty until the user chooses, so the refresh in the background never changes a choice.
  const [chosenRack, setChosenRack] = useState<string | null>(null);
  const [ticked, setTicked] = useState<HardCopyDocument[]>([]);
  const [removing, setRemoving] = useState<HardCopyDocument | null>(null);
  const [asked, setAsked] = useState(false);
  const [saving, setSaving] = useState(false);

  const racks = data?.racks ?? [], current = data?.rack ?? null, editable = canManage && Boolean(data?.canReceive);
  const rack = chosenRack ?? (current?.matches ? current.id : racks.length === 1 ? racks[0]!.id : "");
  // Somebody else may have received one of them in the meantime.
  const documents = ticked.filter((document) => data?.documents.some((item) => item.document === document && !item.received && !item.blocked));
  const hasPapers = data?.documents.some(({ received }) => received) ?? false;
  const movesRack = hasPapers && (current?.id ?? "") !== rack;
  const dateError = !date ? "Choose the date." : date > istDay(new Date()) ? "The date cannot be in the future." : undefined;
  const rackError = racks.length && !rack ? "Choose a rack." : undefined;

  const refresh = () => {
    void reload();
    onChanged();
  };
  const save = async () => {
    setAsked(true);
    if (rackError || (documents.length && dateError)) return;
    setSaving(true);
    try {
      const wasComplete = hardCopyProgress(data!.documents.filter((item) => item.received).map(({ document }) => document)).complete;
      const { complete } = unwrapData<{ complete: boolean }>(await hardCopiesApi.receive(studentId, { ...(documents.length ? { receivedOn: date } : {}), rackCollegeId: rack || null, documents }));
      toast.success(documents.length ? `${documents.length} ${documents.length === 1 ? "document" : "documents"} received` : "Rack changed", complete && !wasComplete ? "Both mandatory documents are with us. The student is now in Received." : undefined);
      onChanged();
      onClose();
    } catch (failure) {
      toast.error("Nothing was saved", errorText(failure));
      // Somebody else changed something. The popup then shows the state of now.
      if (failure instanceof ApiError && failure.code !== "VALIDATION_ERROR") refresh();
      setSaving(false);
    }
  };

  const busy = saving || removing !== null;
  return (
    <Modal
      open
      size="lg"
      title={canManage ? "Receive Hard Copies" : "Hard Copies"}
      subtitle={name}
      onClose={() => !saving && onClose()}
      footer={
        <>
          <Button variant="secondary" disabled={saving} onClick={onClose}>Close</Button>
          {editable && <Button loading={saving} disabled={busy || (!documents.length && !movesRack)} onClick={() => void save()}>{documents.length || !movesRack ? "Save" : "Change Rack"}</Button>}
        </>
      }
    >
      {error && <LoadError message={error} onRetry={() => void reload()} />}
      {!data && !error && <p className="py-8 text-center text-sm text-ink-secondary">Loading…</p>}
      {data && (
        <div className="space-y-5">
          <div className="grid gap-3 rounded-lg bg-subtle p-3 sm:grid-cols-3">
            <Detail label="Student ID" value={data.student.registrationId} />
            <Detail label="Student Name" value={data.student.fullName} />
            <Detail label="Father Name" value={data.student.fatherName} />
          </div>
          {data.student.cancelled && <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">This registration is cancelled. No more documents can be received. Use Document Handover to give back the ones you have.</p>}

          {editable ? (
            <div className="grid gap-3 sm:grid-cols-2">
              <DateInput label="Date" required value={date} onChange={setDate} error={documents.length || date ? dateError : undefined} />
              {racks.length ? (
                <Select
                  label="Rack"
                  required
                  placeholder="Choose a rack"
                  options={racks.map(({ id, name: college }) => ({ value: id, label: college }))}
                  value={rack}
                  onChange={(event) => setChosenRack(event.target.value)}
                  error={asked ? rackError : undefined}
                  hint={movesRack && rack ? "All documents of this student move to this rack." : "The student's selected colleges."}
                />
              ) : (
                <Detail label="Rack" value="Rack not set. The student has not selected a college." />
              )}
            </div>
          ) : (
            <Detail label="Rack" value={current?.name ?? (hasPapers ? "Rack not set" : null)} />
          )}
          {current && !current.matches && !data.student.cancelled && (
            <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">The documents are in the rack of {current.name}, which is not a selected college any more.{editable && " Choose the new rack and save."}</p>
          )}

          {GROUPS.map((group) => {
            const received = data.documents.filter((item) => item.received && group.documents.includes(item.document)).length;
            return (
              <section key={group.title} aria-label={group.title}>
                <div className="mb-2 flex flex-wrap items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-ink">{group.title} <span className="font-normal text-ink-muted">{group.note}</span></h3>
                  <Badge tone={received === group.documents.length ? "emerald" : group.tone}>{received}/{group.documents.length} received</Badge>
                </div>
              <ul className="divide-y divide-borderline rounded-lg border border-borderline">
                {data.documents.filter(({ document }) => group.documents.includes(document)).map(({ document, blocked, received }) => {
                  const label = HARD_COPY_LABELS[document], id = `hard-copy-${document}`;
                  return (
                    <li key={document} className="p-3">
                      <div className="flex items-start gap-3">
                        <input
                          id={id}
                          type="checkbox"
                          checked={Boolean(received) || documents.includes(document)}
                          disabled={!editable || saving || Boolean(received) || Boolean(blocked)}
                          onChange={(event) => setTicked((items) => (event.target.checked ? [...items, document] : items.filter((item) => item !== document)))}
                          aria-describedby={`${id}-note`}
                          className="mt-0.5 h-5 w-5 rounded border-slate-300 text-brand focus:ring-brand/25 disabled:opacity-50"
                        />
                        <div className="min-w-0 flex-1">
                          <label htmlFor={id} className="text-sm font-medium text-ink">{label}</label>
                          <p id={`${id}-note`} className="mt-0.5 text-xs text-ink-muted">
                            {received ? `Received on ${calendarDay(received.receivedOn)} by ${received.by}` : blocked ? `Soft copy not verified. ${blocked}` : "Soft copy verified"}
                          </p>
                        </div>
                        {received ? (
                          canManage && removing !== document ? (
                            <Button size="sm" variant="ghost" disabled={busy} aria-label={`Remove ${label}`} onClick={() => setRemoving(document)}>Remove</Button>
                          ) : <Badge tone="emerald">Received</Badge>
                        ) : blocked && <Badge>Locked</Badge>}
                      </div>
                      {removing === document && received && (
                        <RemoveForm
                          studentId={studentId}
                          document={document}
                          onSaving={setSaving}
                          onCancel={() => setRemoving(null)}
                          onRemoved={() => {
                            setRemoving(null);
                            refresh();
                          }}
                        />
                      )}
                    </li>
                  );
                })}
              </ul>
              </section>
            );
          })}
          <p className="text-xs text-ink-muted">A student moves to Received when both mandatory documents are marked. Remove is only for a mark made by mistake. To return documents, use Document Handover.</p>

          {data.history.length > 0 && (
            <section>
              <h3 className="mb-2 text-sm font-semibold text-ink">History</h3>
              <ul className="space-y-2">
                {data.history.map((item) => (
                  <li key={item.id} className="rounded-lg bg-subtle p-3 text-xs text-ink-secondary">
                    <p className="font-medium text-ink">{HARD_COPY_LABELS[item.document]}: {HARD_COPY_REMOVAL_LABELS[item.removal]}</p>
                    <p className="mt-0.5">Received on {calendarDay(item.receivedOn)} by {item.receivedBy}. Removed on {momentDay(item.removedAt)} by {item.removedBy ?? "—"}.</p>
                    <p className="mt-0.5 break-words">Reason: {item.reason}</p>
                  </li>
                ))}
              </ul>
            </section>
          )}
        </div>
      )}
    </Modal>
  );
}
