"use client";

import React, { useEffect, useState } from "react";
import { CheckCircle2, FileText, Upload, X } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { DateInput } from "@/components/ui/DateInput";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/ToastProvider";
import { errorText } from "@/features/batches/types";
import { invitationsApi } from "@/lib/api";
import { unwrapList } from "@/lib/api-client";
import { datesProblem, matchFile, STATUS_LABELS, type InvitationRow } from "./types";

const MAX_BYTES = 10 * 1024 * 1024;
const PAGE_SIZE = 100;

interface Item { key: string; file: File; applicationId: string; entryDate: string; expiryDate: string; matched: boolean; state: "ready" | "saving" | "saved"; error?: string }

/** Students still waiting for a letter. Those who have one are changed in View, so that a letter is not replaced by accident. */
const loadWaiting = async () => {
  const students: InvitationRow[] = [];
  for (const status of ["REQUESTED", "PENDING"] as const)
    for (let page = 1; ; page += 1) {
      const { items } = unwrapList<InvitationRow>(await invitationsApi.list({ status, page, pageSize: PAGE_SIZE }));
      students.push(...items);
      if (items.length < PAGE_SIZE) break;
    }
  return students;
};

/** The college sends many letters together. Each file is matched to a student by its name, and the user checks the result. */
export function BulkUploadModal({ onClose, onChanged }: { onClose: () => void; onChanged: () => void }) {
  const toast = useToast();
  const [students, setStudents] = useState<InvitationRow[] | null>(null);
  const [items, setItems] = useState<Item[]>([]);
  const [common, setCommon] = useState({ entryDate: "", expiryDate: "" });
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    let current = true;
    loadWaiting().then(
      (rows) => current && setStudents(rows),
      (error) => current && toast.error("Could not load the students", errorText(error)),
    );
    return () => { current = false; };
  }, [toast]);

  const add = (files: FileList | null) => {
    if (!files || !students) return;
    const taken = new Set(items.map(({ applicationId }) => applicationId).filter(Boolean));
    const added = [...files].map((file, index): Item => {
      const student = matchFile(file.name, students.filter(({ applicationId }) => !taken.has(applicationId)));
      if (student) taken.add(student.applicationId);
      return {
        key: `${Date.now()}-${index}`, file, applicationId: student?.applicationId ?? "", ...common, matched: Boolean(student), state: "ready",
        ...(file.size > MAX_BYTES ? { error: "Larger than 10 MB. Reduce the file and choose it again." } : {}),
      };
    });
    setItems((current) => [...current, ...added]);
  };
  const change = (key: string, values: Partial<Item>) => setItems((current) => current.map((item) => (item.key === key ? { ...item, ...values } : item)));

  /** The dates of a whole delivery are usually the same. A file can still get its own. */
  const changeCommon = (values: Partial<typeof common>) => {
    setCommon((current) => ({ ...current, ...values }));
    setItems((current) => current.map((item) => (item.state === "saved" ? item : { ...item, ...values })));
  };

  const count = new Map<string, number>();
  for (const { applicationId } of items) if (applicationId) count.set(applicationId, (count.get(applicationId) ?? 0) + 1);
  const waiting = items.filter(({ state }) => state !== "saved");
  const ready = waiting.filter(({ applicationId, file, entryDate, expiryDate }) => applicationId && count.get(applicationId) === 1 && file.size <= MAX_BYTES && !datesProblem(entryDate, expiryDate));
  const saved = items.length - waiting.length;

  const save = async () => {
    setBusy(true);
    let done = 0;
    // One after another: every file is made smaller on the server, and a failed one must not stop the rest.
    for (const { key, applicationId, file, entryDate, expiryDate } of ready) {
      change(key, { state: "saving", error: undefined });
      try {
        await invitationsApi.uploadFile(applicationId, file, { entryDate, expiryDate });
        change(key, { state: "saved" });
        done += 1;
      } catch (error) {
        change(key, { state: "ready", error: errorText(error) });
      }
    }
    setBusy(false);
    onChanged();
    if (done === ready.length) toast.success(done === 1 ? "1 invitation saved" : `${done} invitations saved`);
    else toast.error(`${ready.length - done} files were not saved`, "The reason is shown next to each file.");
  };

  return (
    <Modal
      open
      size="xl"
      title="Upload Invitations"
      subtitle="Choose all files from the college together. Check the student next to each file, then save."
      onClose={() => !busy && onClose()}
      footer={
        <>
          <span className="mr-auto text-sm text-ink-secondary">{items.length ? `${ready.length} ready, ${waiting.length - ready.length} need attention, ${saved} saved` : ""}</span>
          <Button variant="secondary" disabled={busy} onClick={onClose}>Close</Button>
          <Button loading={busy} disabled={!ready.length} onClick={() => void save()}>Save {ready.length || ""} and Mark Received</Button>
        </>
      }
    >
      <div className={busy ? "pointer-events-none mb-4 opacity-60" : "mb-4"}>
        <div className="grid gap-3 sm:grid-cols-2">
          <DateInput label="Entry Date for all" required value={common.entryDate} onChange={(entryDate) => changeCommon({ entryDate })} />
          <DateInput label="Expiry Date for all" required value={common.expiryDate} onChange={(expiryDate) => changeCommon({ expiryDate })} />
        </div>
        <p className="mt-1.5 text-xs text-ink-muted">If a student has other dates, change them next to that student&apos;s file.</p>
      </div>
      <label className={`flex flex-col items-center gap-1.5 rounded-xl border-2 border-dashed border-borderline p-6 text-center transition focus-within:border-brand hover:border-brand/50 hover:bg-brand-soft/30 ${students && !busy ? "cursor-pointer" : "pointer-events-none opacity-60"}`}>
        <Upload className="h-5 w-5 text-brand" />
        <span className="text-sm font-medium text-ink">{students ? "Choose files" : "Loading students…"}</span>
        <span className="text-xs text-ink-muted">PDF, JPG, PNG, DOC or DOCX, up to 10 MB each. A file named with the student&apos;s name or ID is matched automatically.</span>
        <input
          type="file"
          multiple
          className="sr-only"
          accept=".pdf,.jpg,.jpeg,.png,.doc,.docx"
          disabled={!students || busy}
          onChange={(event) => {
            add(event.target.files);
            event.target.value = "";
          }}
        />
      </label>
      {students && !students.length && <p className="mt-4 text-center text-sm text-ink-muted">No student is waiting for an invitation.</p>}
      {items.length > 0 && (
        <ul className="mt-4 divide-y divide-borderline rounded-xl border border-borderline">
          {items.map(({ key, file, applicationId, entryDate, expiryDate, matched, state, error }) => {
            const twice = (count.get(applicationId) ?? 0) > 1;
            const dateProblem = datesProblem(entryDate, expiryDate);
            return (
              <li key={key} className="grid items-center gap-3 p-3 sm:grid-cols-[1fr_1.2fr_auto]">
                <div className="flex min-w-0 items-center gap-2">
                  <FileText className="h-4 w-4 shrink-0 text-ink-muted" />
                  <span className="truncate text-sm text-ink" title={file.name}>{file.name}</span>
                </div>
                <div>
                  <select
                    aria-label={`Student for ${file.name}`}
                    disabled={busy || state === "saved"}
                    value={applicationId}
                    onChange={(event) => change(key, { applicationId: event.target.value, matched: false, error: undefined })}
                    className="h-9 w-full rounded-lg border border-borderline bg-white px-2 text-sm focus:border-brand focus:outline-none disabled:bg-subtle"
                  >
                    <option value="">Select student…</option>
                    {students?.map((student) => (
                      <option key={student.applicationId} value={student.applicationId}>
                        {student.fullName} ({student.registrationId}) - {student.college} - {STATUS_LABELS[student.status]}
                      </option>
                    ))}
                  </select>
                  <div className="mt-2 grid grid-cols-2 gap-2">
                    <DateInput aria-label={`Entry date for ${file.name}`} disabled={busy || state === "saved"} value={entryDate} onChange={(value) => change(key, { entryDate: value })} />
                    <DateInput aria-label={`Expiry date for ${file.name}`} disabled={busy || state === "saved"} value={expiryDate} onChange={(value) => change(key, { expiryDate: value })} />
                  </div>
                  {error || twice || dateProblem ? (
                    <p className="mt-1 text-xs text-rose-600">{error ?? (twice ? "This student is chosen for two files." : dateProblem)}</p>
                  ) : (
                    matched && state === "ready" && <p className="mt-1 text-xs text-ink-muted">Matched by file name. Please check.</p>
                  )}
                </div>
                {state === "saved" ? (
                  <span className="inline-flex items-center gap-1 text-xs font-medium text-emerald-700"><CheckCircle2 className="h-4 w-4" /> Saved</span>
                ) : (
                  <Button size="sm" variant="ghost" loading={state === "saving"} disabled={busy} aria-label={`Remove ${file.name}`} icon={<X className="h-4 w-4" />} onClick={() => setItems((current) => current.filter((item) => item.key !== key))} />
                )}
              </li>
            );
          })}
        </ul>
      )}
    </Modal>
  );
}
