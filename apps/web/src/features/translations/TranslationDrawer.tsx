"use client";

import React, { useCallback, useState } from "react";
import { FileText, Loader2 } from "lucide-react";
import { Badge, StatusBadge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Drawer } from "@/components/ui/Drawer";
import { Input } from "@/components/ui/Input";
import { useToast } from "@/components/ui/ToastProvider";
import { errorText } from "@/features/batches/types";
import { CollegeTypeBadge } from "@/features/colleges/CollegeTypeBadge";
import { translationsApi } from "@/lib/api";
import { openBlob, unwrapData } from "@/lib/api-client";
import { cn } from "@/lib/cn";
import { useLiveData, type LiveRun } from "@/lib/useLiveData";
import { momentText, STATUS_LABELS, STATUS_TONES, type TranslationDetail, type TranslationReference, type TranslationRow } from "./types";
import { TranslatorSelect, useTranslator } from "./TranslatorSelect";

type SentStatus = "APPLIED" | "RECEIVED";
const STATUSES: Array<{ value: SentStatus; label: string; active: string }> = [
  { value: "APPLIED", label: "Applied", active: "bg-emerald-700 text-white" },
  { value: "RECEIVED", label: "Received", active: "bg-sky-700 text-white" },
];

const historyText = ({ action, metadata }: TranslationDetail["history"][number]) => {
  const translator = metadata?.translator || "the translator";
  if (action === "translation.applied") return `Sent to ${translator}`;
  if (action === "translation.received") return `Received from ${translator}`;
  return metadata?.to === "APPLIED" ? "Received was undone" : `Sending to ${translator} was undone`;
};

export function TranslationDrawer({ row, translators, onClose, onChanged }: { row: TranslationRow; translators: TranslationReference["translators"]; onClose: () => void; onChanged: () => void }) {
  const toast = useToast();
  const [detail, setDetail] = useState<TranslationDetail | null>(null);
  const [saving, setSaving] = useState<SentStatus | null>(null);
  const [remarks, setRemarks] = useState("");
  const translator = useTranslator(translators);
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
  const pending = shown.status === "PENDING";

  const setStatus = async (to: SentStatus) => {
    setSaving(to);
    try {
      // A pending student is first recorded as sent, so that the history shows the translator.
      if (pending) await translationsApi.apply({ applicationIds: [applicationId], translatorId: translator.translatorId, remarks: remarks.trim() || null });
      if (to === "RECEIVED") await translationsApi.receive([applicationId]);
      else if (!pending) await translationsApi.undo(applicationId, "RECEIVED");
      toast.success(`Status changed to ${STATUS_LABELS[to]}`);
    } catch (error) {
      toast.error("Could not change the status", errorText(error));
    } finally {
      await reload();
      setSaving(null);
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
          {detail && (
            <section className="rounded-xl border border-borderline bg-subtle/60 p-4">
              {pending && (
                <div className="mb-4 space-y-4">
                  <TranslatorSelect choice={translator} onAdded={onChanged} />
                  <Input label="Remarks (Optional)" maxLength={500} value={remarks} onChange={(event) => setRemarks(event.target.value)} />
                </div>
              )}
              <p id="translation-status" className="mb-1.5 text-xs font-medium text-ink">Translation Status</p>
              <div role="group" aria-labelledby="translation-status" className="grid grid-cols-2 gap-1 rounded-xl border border-borderline bg-white p-1">
                {STATUSES.map(({ value, label, active }) => {
                  const current = shown.status === value;
                  return (
                    <button
                      key={value}
                      type="button"
                      aria-pressed={current}
                      disabled={current || saving !== null || (pending && !translator.translatorId)}
                      onClick={() => void setStatus(value)}
                      className={cn(
                        "flex h-9 items-center justify-center gap-1.5 rounded-lg text-sm font-medium transition-colors focus:outline-none focus:ring-2 focus:ring-brand/25",
                        current ? active : "text-ink-secondary enabled:hover:bg-subtle enabled:hover:text-ink disabled:opacity-50",
                      )}
                    >
                      {saving === value && <Loader2 className="h-3.5 w-3.5 animate-spin" />}
                      {label}
                    </button>
                  );
                })}
              </div>
              {pending && <p className="mt-2 text-xs text-ink-muted">{translator.translatorId ? "Now Pending. Click the new status to save it." : "Choose a translator first."}</p>}
            </section>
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
    </>
  );
}
