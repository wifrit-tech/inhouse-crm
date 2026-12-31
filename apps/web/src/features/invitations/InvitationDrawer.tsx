"use client";

import React, { useState } from "react";
import { Loader2 } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { DateInput } from "@/components/ui/DateInput";
import { Drawer } from "@/components/ui/Drawer";
import { useToast } from "@/components/ui/ToastProvider";
import { ConfirmModal } from "@/features/batches/ConfirmModal";
import { errorText } from "@/features/batches/types";
import { DOCUMENT_UPLOAD_HINT, DocumentPreviewButton, DocumentUploadButton, useDocumentUpload } from "@/features/students/DocumentUploadButton";
import { momentText } from "@/features/translations/types";
import { invitationsApi } from "@/lib/api";
import { openBlob } from "@/lib/api-client";
import { cn } from "@/lib/cn";
import { datesProblem, STATUS_LABELS, STATUS_TONES, type InvitationRow, type InvitationStatus } from "./types";

const ACTIVE = { PENDING: "bg-amber-600 text-white", REQUESTED: "bg-brand text-white", RECEIVED: "bg-emerald-700 text-white" } as const;

/** `row` must be the newest copy of the student, because the status is shown from it. */
export function InvitationDrawer({ row, onClose, onChanged }: { row: InvitationRow; onClose: () => void; onChanged: (row: InvitationRow) => void }) {
  const toast = useToast();
  const [saving, setSaving] = useState<InvitationStatus | null>(null);
  const [leaving, setLeaving] = useState<InvitationStatus | null>(null);
  const [entryDate, setEntryDate] = useState(row.entryDate ?? "");
  const [expiryDate, setExpiryDate] = useState(row.expiryDate ?? "");
  const [savingDates, setSavingDates] = useState(false);
  const { applicationId, status } = row;
  const dates = { entryDate, expiryDate };
  const problem = datesProblem(entryDate, expiryDate);
  const datesChanged = entryDate !== (row.entryDate ?? "") || expiryDate !== (row.expiryDate ?? "");
  const now = () => new Date().toISOString();

  const setStatus = async (to: InvitationStatus) => {
    setSaving(to);
    try {
      await invitationsApi.setStatus([applicationId], status, to, to === "RECEIVED" ? dates : undefined);
      toast.success(`Status changed to ${STATUS_LABELS[to]}`);
      onChanged({ ...row, status: to, statusAt: now(), rejected: false, hasFile: status === "RECEIVED" ? false : row.hasFile, ...(to === "RECEIVED" ? dates : { entryDate: null, expiryDate: null }) });
      if (status === "RECEIVED") {
        setEntryDate("");
        setExpiryDate("");
      }
    } catch (error) {
      toast.error("Could not change the status", errorText(error));
    } finally {
      setSaving(null);
      setLeaving(null);
    }
  };
  const uploads = useDocumentUpload((_, file, onProgress) => invitationsApi.uploadFile(applicationId, file, dates, onProgress), {
    successText: "The invitation is Received, and the student can see it.",
    onUploaded: () => onChanged({ ...row, status: "RECEIVED", statusAt: now(), rejected: false, hasFile: true, ...dates }),
  });
  const saveDates = async () => {
    setSavingDates(true);
    try {
      await invitationsApi.setDates(applicationId, dates);
      toast.success("Dates saved");
      onChanged({ ...row, ...dates });
    } catch (error) {
      toast.error("Dates were not saved", errorText(error));
    } finally {
      setSavingDates(false);
    }
  };

  const facts: Array<[string, string]> = [
    ["Father Name", row.fatherName || "—"], ["Mobile", row.phone], ["College", row.college], ["Country", row.country],
    ["Last Change", momentText(row.statusAt) || "—"],
  ];

  return (
    <>
      <Drawer open onClose={onClose} title={row.fullName} subtitle={row.registrationId} headerExtra={<Badge tone={STATUS_TONES[status]}>{STATUS_LABELS[status]}</Badge>}>
        <div className="space-y-6">
          <section className="space-y-4 rounded-xl border border-borderline bg-subtle/60 p-4">
            <div>
              <div className="grid gap-3 sm:grid-cols-2">
                <DateInput label="Entry Date" required value={entryDate} onChange={setEntryDate} />
                <DateInput label="Expiry Date" required value={expiryDate} onChange={setExpiryDate} />
              </div>
              {problem ? (
                <p className={cn("mt-2 text-xs", entryDate && expiryDate ? "text-rose-600" : "text-ink-muted")}>
                  {entryDate && expiryDate ? problem : "Both dates are needed before you upload the letter or choose Received."}
                </p>
              ) : (
                status === "RECEIVED" && datesChanged && <Button size="sm" className="mt-2" loading={savingDates} onClick={() => void saveDates()}>Save Dates</Button>
              )}
            </div>
            <div>
              <p id="invitation-status" className="mb-1.5 text-xs font-medium text-ink">Invitation Status</p>
              <div role="group" aria-labelledby="invitation-status" className="grid grid-cols-3 gap-1 rounded-xl border border-borderline bg-white p-1">
                {(Object.keys(STATUS_LABELS) as InvitationStatus[]).map((value) => (
                  <button
                    key={value}
                    type="button"
                    aria-pressed={status === value}
                    disabled={status === value || saving !== null || uploads.busy || (value === "RECEIVED" && problem !== null)}
                    onClick={() => (status === "RECEIVED" ? setLeaving(value) : void setStatus(value))}
                    className={cn(
                      "flex h-9 items-center justify-center gap-1.5 rounded-lg text-sm font-medium transition-colors focus:outline-none focus:ring-2 focus:ring-brand/25",
                      status === value ? ACTIVE[value] : "text-ink-secondary enabled:hover:bg-subtle enabled:hover:text-ink disabled:opacity-50",
                    )}
                  >
                    {saving === value && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                    {STATUS_LABELS[value]}
                  </button>
                ))}
              </div>
              {row.rejected && <p className="mt-2 text-xs text-rose-600">The college refused the last request.</p>}
            </div>
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <p className="text-sm font-medium text-ink">Invitation Letter</p>
                <p className="text-xs text-ink-muted">{row.hasFile ? "Uploaded. The student can see it in the portal." : "Uploading it marks the status Received."}</p>
              </div>
              <div className="flex shrink-0 items-center gap-2">
                {row.hasFile && <DocumentPreviewButton label="Invitation Letter" onOpen={() => openBlob(invitationsApi.filePath(applicationId))} />}
                <DocumentUploadButton label="Invitation Letter" replace={row.hasFile} percent={uploads.percentOf(applicationId)} done={uploads.isDone(applicationId)} disabled={uploads.busy || saving !== null || problem !== null} onFile={(file) => void uploads.upload(applicationId, file)} />
              </div>
            </div>
            <p className="text-xs text-ink-muted">{DOCUMENT_UPLOAD_HINT}</p>
          </section>
          <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
            {facts.map(([label, value]) => (
              <div key={label}>
                <dt className="text-xs text-ink-muted">{label}</dt>
                <dd className="mt-0.5 break-words text-sm text-ink">{value}</dd>
              </div>
            ))}
          </dl>
        </div>
      </Drawer>
      {leaving && (
        <ConfirmModal title="Remove the invitation details?" confirmLabel="Remove and Change" busy={saving !== null} onClose={() => setLeaving(null)} onConfirm={() => void setStatus(leaving)}>
          The status changes to {STATUS_LABELS[leaving]}. The dates{row.hasFile ? " and the uploaded letter are deleted, and the student will no longer see the letter." : " are deleted."}
        </ConfirmModal>
      )}
    </>
  );
}
