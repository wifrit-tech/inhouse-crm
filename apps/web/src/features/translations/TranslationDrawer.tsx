"use client";

import React, { useCallback, useState } from "react";
import { CheckCircle2, FileText, Undo2 } from "lucide-react";
import { Badge, StatusBadge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Drawer } from "@/components/ui/Drawer";
import { useToast } from "@/components/ui/ToastProvider";
import { ConfirmModal } from "@/features/batches/ConfirmModal";
import { errorText } from "@/features/batches/types";
import { CollegeTypeBadge } from "@/features/colleges/CollegeTypeBadge";
import { translationsApi } from "@/lib/api";
import { openBlob, unwrapData } from "@/lib/api-client";
import { useLiveData, type LiveRun } from "@/lib/useLiveData";
import { momentText, STATUS_LABELS, STATUS_TONES, type TranslationDetail, type TranslationRow } from "./types";

const historyText = ({ action, metadata }: TranslationDetail["history"][number]) => {
  const translator = metadata?.translator || "the translator";
  if (action === "translation.applied") return `Sent to ${translator}`;
  if (action === "translation.received") return `Received from ${translator}`;
  return metadata?.to === "APPLIED" ? "Received was undone" : `Sending to ${translator} was undone`;
};

export function TranslationDrawer({ row, onClose, onChanged }: { row: TranslationRow; onClose: () => void; onChanged: () => void }) {
  const toast = useToast();
  const [detail, setDetail] = useState<TranslationDetail | null>(null);
  const [busy, setBusy] = useState(false);
  const [undoing, setUndoing] = useState(false);
  const { applicationId } = row;

  const load = useCallback(async (run: LiveRun) => {
    try {
      const data = unwrapData<TranslationDetail>(await translationsApi.detail(applicationId));
      if (run.isCurrent()) setDetail(data);
    } catch (error) {
      if (run.kind !== "background" && run.isCurrent()) toast.error("Could not load the student", errorText(error));
    }
  }, [applicationId, toast]);
  const reload = useLiveData(load);
  const shown = detail ?? row;

  const change = async (action: () => Promise<unknown>, done: string) => {
    setBusy(true);
    try {
      await action();
      toast.success(done);
    } catch (error) {
      toast.error("Nothing was saved", errorText(error));
    } finally {
      setBusy(false);
      setUndoing(false);
      void reload();
      onChanged();
    }
  };

  const facts: Array<[string, React.ReactNode]> = [
    ["Father Name", shown.fatherName || "—"], ["Mobile", shown.phone], ["Age", shown.age || "—"], ["Branch", shown.branch],
    ["Counsellor", shown.counsellor || "—"], ["Source", shown.source || "—"], ["Country", shown.country],
    ["College", <span key="college" className="inline-flex flex-wrap items-center gap-1.5">{shown.college} <CollegeTypeBadge type={shown.collegeType} /></span>],
    ["Translator", shown.translator || "—"], ["Applied", momentText(shown.appliedAt) || "—"], ["Received", momentText(shown.receivedAt) || "—"],
    ["Remarks", detail?.remarks || "—"],
  ];

  return (
    <>
      <Drawer open onClose={onClose} title={shown.fullName} subtitle={shown.registrationId} headerExtra={<Badge tone={STATUS_TONES[shown.status]}>{STATUS_LABELS[shown.status]}</Badge>}>
        <div className="space-y-6">
          {shown.status !== "PENDING" && (
            <div className="flex flex-wrap gap-2">
              {shown.status === "APPLIED" && (
                <Button size="sm" loading={busy} icon={<CheckCircle2 className="h-3.5 w-3.5" />} onClick={() => void change(() => translationsApi.receive([applicationId]), "Translation received")}>Mark Received</Button>
              )}
              <Button size="sm" variant="secondary" disabled={busy} icon={<Undo2 className="h-3.5 w-3.5" />} onClick={() => setUndoing(true)}>Undo {STATUS_LABELS[shown.status]}</Button>
            </div>
          )}
          <dl className="grid gap-x-6 gap-y-3 sm:grid-cols-2">
            {facts.map(([label, value]) => (
              <div key={label}>
                <dt className="text-xs text-ink-muted">{label}</dt>
                <dd className="mt-0.5 break-words text-sm text-ink">{value}</dd>
              </div>
            ))}
          </dl>
          <section>
            <h3 className="mb-2 text-sm font-semibold text-ink">Documents</h3>
            <div className="divide-y divide-borderline rounded-xl border border-borderline">
              {detail?.documents.map(({ id, fileName, type, version, status }) => (
                <div key={id} className="flex items-center justify-between gap-3 p-3">
                  <div className="min-w-0">
                    <p className="truncate text-sm font-medium text-ink">{type ?? fileName}</p>
                    <p className="truncate text-xs text-ink-muted">{fileName} · Version {version}</p>
                  </div>
                  <div className="flex shrink-0 items-center gap-2">
                    {status && <StatusBadge status={status} />}
                    <Button
                      size="sm"
                      variant="secondary"
                      icon={<FileText className="h-3.5 w-3.5" />}
                      onClick={() => void openBlob(translationsApi.documentPath(applicationId, id)).catch((error) => toast.error("Could not open the file", errorText(error)))}
                    >
                      View
                    </Button>
                  </div>
                </div>
              ))}
              {!detail?.documents.length && <p className="p-4 text-center text-xs text-ink-muted">{detail ? "No documents uploaded yet." : "Loading…"}</p>}
            </div>
          </section>
          <section>
            <h3 className="mb-2 text-sm font-semibold text-ink">History</h3>
            <ul className="space-y-2.5">
              {detail?.history.map((entry) => (
                <li key={entry.id} className="border-l-2 border-brand/30 pl-3">
                  <p className="text-sm text-ink">{historyText(entry)}</p>
                  <p className="text-xs text-ink-muted">{[momentText(entry.createdAt), entry.actor && `by ${entry.actor}`].filter(Boolean).join(" · ")}</p>
                </li>
              ))}
              {detail && !detail.history.length && <li className="text-xs text-ink-muted">Not sent to a translator yet.</li>}
            </ul>
          </section>
        </div>
      </Drawer>
      {undoing && shown.status !== "PENDING" && (
        <ConfirmModal
          title={`Undo ${STATUS_LABELS[shown.status]}?`}
          confirmLabel="Undo"
          busy={busy}
          onClose={() => setUndoing(false)}
          onConfirm={() => void change(() => translationsApi.undo(applicationId, shown.status as "APPLIED" | "RECEIVED"), "The last step was undone")}
        >
          {shown.fullName} goes back to {shown.status === "RECEIVED" ? "Applied" : "Pending Apply"}. The history keeps this change.
        </ConfirmModal>
      )}
    </>
  );
}
