"use client";

import React, { useCallback, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Field } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/ToastProvider";
import { errorText } from "@/features/batches/types";
import { unwrapData } from "@/lib/api-client";
import { useLiveData, type LiveRun } from "@/lib/useLiveData";
import { consultancyApi, type ConsultancyStudent, type Remark } from "./types";

const when = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" });

export function RemarksModal({ student, onClose, onAdded }: { student: ConsultancyStudent; onClose: () => void; onAdded: () => void }) {
  const toast = useToast();
  const [remarks, setRemarks] = useState<Remark[] | null>(null);
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);

  const load = useCallback(async (run: LiveRun) => {
    try {
      const data = unwrapData<Remark[]>(await consultancyApi.remarks(student.studentId));
      if (run.isCurrent()) setRemarks(data);
    } catch (error) {
      if (run.kind !== "background" && run.isCurrent()) toast.error("Could not load the remarks", errorText(error));
    }
  }, [student.studentId, toast]);
  const reload = useLiveData(load);

  const add = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!text.trim() || busy) return;
    setBusy(true);
    try {
      await consultancyApi.addRemark(student.studentId, text.trim());
      setText("");
      toast.success("Remark added");
      onAdded();
      await reload();
    } catch (error) {
      toast.error("The remark was not saved", errorText(error));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Modal open title="Remarks" subtitle={`${student.fullName} · ${student.registrationId}`} onClose={onClose}>
      <form onSubmit={add} className="mb-4 space-y-2">
        <Field label="New remark">
          <textarea
            rows={3}
            maxLength={1000}
            value={text}
            aria-label="New remark"
            onChange={(event) => setText(event.target.value)}
            className="w-full rounded-lg border border-borderline bg-white px-3 py-2 text-sm text-ink focus:border-brand focus:outline-none focus:ring-2 focus:ring-brand/15"
          />
        </Field>
        <div className="flex justify-end"><Button type="submit" size="sm" loading={busy} disabled={!text.trim()}>Add Remark</Button></div>
      </form>
      {remarks?.length === 0 && <p className="py-6 text-center text-sm text-ink-muted">No remarks yet.</p>}
      {!remarks && <p className="py-6 text-center text-sm text-ink-muted">Loading…</p>}
      <ul className="space-y-2">
        {remarks?.map(({ id, remark, author, createdAt }) => (
          <li key={id} className="rounded-lg border border-borderline p-3">
            <p className="whitespace-pre-wrap break-words text-sm text-ink">{remark}</p>
            <p className="mt-1 text-xs text-ink-muted">{author} · {when.format(new Date(createdAt))}</p>
          </li>
        ))}
      </ul>
    </Modal>
  );
}
