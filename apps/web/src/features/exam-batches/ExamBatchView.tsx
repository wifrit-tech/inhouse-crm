"use client";

import React, { useCallback, useState } from "react";
import { Copy, Mail, MessageCircle, Pencil, Trash2, UserPlus } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/ToastProvider";
import { ConfirmModal } from "@/features/batches/ConfirmModal";
import { errorText } from "@/features/batches/types";
import { momentText } from "@/features/translations/types";
import { examBatchesApi } from "@/lib/api";
import { unwrapData } from "@/lib/api-client";
import { useLiveData, type LiveRun } from "@/lib/useLiveData";
import { ExamBatchForm } from "./ExamBatchForm";
import { MAX_STUDENTS, StudentPicker } from "./StudentPicker";
import { TYPE_LABELS, TYPE_TONES, type ExamBatchDetail, type ExamMember, type ExamResult } from "./types";

/** The API emails this many students per request. */
const EMAILS_AT_ONCE = 10;

export function ExamBatchView({ batchId, onClose, onChanged }: { batchId: string; onClose: () => void; onChanged: () => void }) {
  const toast = useToast();
  const [batch, setBatch] = useState<ExamBatchDetail | null>(null);
  const [mode, setMode] = useState<"view" | "edit" | "add">("view");
  const [picked, setPicked] = useState<string[]>([]);
  const [removing, setRemoving] = useState<ExamMember | "batch" | null>(null);
  const [busy, setBusy] = useState(false);
  const [sending, setSending] = useState<{ ids: string[]; done: number } | null>(null);

  const load = useCallback(async (run: LiveRun) => {
    try {
      const data = unwrapData<ExamBatchDetail>(await examBatchesApi.detail(batchId));
      if (run.isCurrent()) setBatch(data);
    } catch (error) {
      if (run.kind !== "background" && run.isCurrent()) toast.error("Could not load the exam batch", errorText(error));
    }
  }, [batchId, toast]);
  const reload = useLiveData(load);
  const refresh = () => {
    void reload();
    onChanged();
  };
  const run = async (failure: string, action: () => Promise<unknown>) => {
    setBusy(true);
    try {
      await action();
      return true;
    } catch (error) {
      toast.error(failure, errorText(error));
      return false;
    } finally {
      setBusy(false);
      refresh();
    }
  };

  const canSend = (member: ExamMember) => !batch?.sendBlocked && member.active && member.result === "PENDING";
  const toEmail = (batch?.students ?? []).filter((member) => canSend(member) && member.email && !member.emailSentAt);

  const sendEmails = async (members: ExamMember[]) => {
    const ids = members.map(({ id }) => id);
    const total = { sent: 0, failed: 0 };
    setSending({ ids, done: 0 });
    try {
      for (let start = 0; start < ids.length; start += EMAILS_AT_ONCE) {
        const result = unwrapData<{ sent: number; failed: number }>(await examBatchesApi.sendEmail(batchId, ids.slice(start, start + EMAILS_AT_ONCE)));
        total.sent += result.sent;
        total.failed += result.failed;
        setSending({ ids, done: Math.min(ids.length, start + EMAILS_AT_ONCE) });
      }
      if (total.failed) toast.error(total.failed === 1 ? "1 email was not sent" : `${total.failed} emails were not sent`, `${total.sent} were sent. Check the email addresses and try again.`);
      else toast.success(total.sent === 1 ? "Email sent" : `${total.sent} emails sent`);
    } catch (error) {
      toast.error("Emails were not sent", `${total.sent ? `${total.sent} were sent before the problem. ` : ""}${errorText(error)}`);
    } finally {
      setSending(null);
      refresh();
    }
  };

  if (mode === "edit" && batch)
    return <ExamBatchForm batch={batch} onClose={() => setMode("view")} onSaved={() => { setMode("view"); refresh(); }} />;
  if (mode === "add" && batch)
    return (
      <Modal
        open
        size="xl"
        title="Add Students"
        subtitle={`${batch.name} · ${TYPE_LABELS[batch.type]}`}
        onClose={() => setMode("view")}
        footer={
          <>
            <Button variant="secondary" disabled={busy} onClick={() => setMode("view")}>Cancel</Button>
            <Button loading={busy} disabled={!picked.length || picked.length > MAX_STUDENTS} onClick={async () => { if (await run("Students were not added", () => examBatchesApi.addStudents(batchId, picked))) setMode("view"); }}>Add Students</Button>
          </>
        }
      >
        <StudentPicker type={batch.type} onSelect={setPicked} />
      </Modal>
    );

  const columns: Column<ExamMember>[] = [
    {
      key: "student",
      header: "Student",
      render: (m) => (
        <div>
          <p className="font-medium text-ink">{m.fullName}</p>
          <p className="text-xs text-ink-muted">{m.registrationId} · {m.college}</p>
          {!m.active && <p className="text-xs text-rose-600">Registration or application cancelled</p>}
        </div>
      ),
    },
    { key: "contact", header: "Contact", render: (m) => <div><p>{m.phone}</p><p className="text-xs text-ink-muted">{m.email ?? "No email"}</p></div> },
    {
      key: "send",
      header: "Send Link",
      render: (m) => (
        <div className="flex gap-2">
          <div className="text-center">
            {m.whatsappUrl ? (
              <a
                href={m.whatsappUrl}
                target="_blank"
                rel="noopener noreferrer"
                aria-label={`Send to ${m.fullName} on WhatsApp`}
                onClick={() => void examBatchesApi.whatsappOpened(batchId, [m.id]).then(refresh, () => {})}
                className="inline-flex h-8 items-center gap-1.5 rounded-lg border border-emerald-200 bg-emerald-50 px-2.5 text-xs font-medium text-emerald-700 transition hover:bg-emerald-100"
              >
                <MessageCircle className="h-3.5 w-3.5" />WhatsApp
              </a>
            ) : (
              <Button size="sm" variant="secondary" disabled icon={<MessageCircle className="h-3.5 w-3.5" />}>WhatsApp</Button>
            )}
            {m.whatsappOpenedAt && <p className="mt-1 whitespace-nowrap text-[11px] text-ink-muted">Opened {momentText(m.whatsappOpenedAt)}</p>}
          </div>
          <div className="text-center">
            <Button size="sm" variant="soft" aria-label={`Email ${m.fullName}`} disabled={!canSend(m) || !m.email || Boolean(sending)} loading={sending?.ids.length === 1 && sending.ids[0] === m.id} icon={<Mail className="h-3.5 w-3.5" />} onClick={() => void sendEmails([m])}>Email</Button>
            {m.emailSentAt && <p className="mt-1 whitespace-nowrap text-[11px] text-ink-muted">Sent {momentText(m.emailSentAt)}</p>}
          </div>
        </div>
      ),
    },
    {
      key: "result",
      header: "Result",
      render: (m) => (
        <select
          aria-label={`Result of ${m.fullName}`}
          disabled={busy}
          value={m.result}
          onChange={(event) => void run("Result was not saved", () => examBatchesApi.setResult(batchId, m.id, event.target.value as ExamResult))}
          className="h-8 rounded-lg border border-borderline bg-white px-2 text-xs focus:border-brand focus:outline-none"
        >
          <option value="PENDING">Pending</option>
          <option value="PASSED">Passed</option>
          <option value="FAILED">Failed</option>
        </select>
      ),
    },
    {
      key: "remove",
      header: "",
      render: (m) => m.result === "PENDING" && <Button size="sm" variant="ghost" title="Remove from the batch" aria-label={`Remove ${m.fullName}`} icon={<Trash2 className="h-3.5 w-3.5" />} onClick={() => setRemoving(m)} />,
    },
  ];

  return (
    <>
      <Modal
        open
        size="xl"
        title={batch?.name ?? "Exam Batch"}
        subtitle={batch ? `${TYPE_LABELS[batch.type]} · ${momentText(batch.examAt)} (India time)` : "Loading…"}
        onClose={onClose}
        footer={<Button variant="secondary" onClick={onClose}>Close</Button>}
      >
        {batch && (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center gap-2">
              <Badge tone={TYPE_TONES[batch.type]}>{TYPE_LABELS[batch.type]}</Badge>
              {batch.meetingUrl
                ? <a href={batch.meetingUrl} target="_blank" rel="noopener noreferrer" className="min-w-0 max-w-sm truncate text-sm text-brand hover:underline">{batch.meetingUrl}</a>
                : <span className="text-sm text-ink-muted">No meeting link yet</span>}
              <div className="ml-auto flex flex-wrap gap-2">
                <Button size="sm" variant="secondary" icon={<Pencil className="h-3.5 w-3.5" />} onClick={() => setMode("edit")}>Edit</Button>
                <Button size="sm" variant="secondary" icon={<UserPlus className="h-3.5 w-3.5" />} onClick={() => setMode("add")}>Add Students</Button>
                {!batch.students.length && <Button size="sm" variant="danger" icon={<Trash2 className="h-3.5 w-3.5" />} onClick={() => setRemoving("batch")}>Delete</Button>}
              </div>
            </div>
            {batch.instructions && <p className="whitespace-pre-line text-sm text-ink-secondary">{batch.instructions}</p>}
            {batch.sendBlocked && <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">{batch.sendBlocked}</p>}
            <div className="flex flex-wrap items-center gap-2">
              <Button size="sm" disabled={!toEmail.length || Boolean(sending)} loading={Boolean(sending && sending.ids.length > 1)} icon={<Mail className="h-3.5 w-3.5" />} onClick={() => void sendEmails(toEmail)}>
                {sending && sending.ids.length > 1 ? `Sending ${sending.done}/${sending.ids.length}` : `Email All (${toEmail.length})`}
              </Button>
              <Button
                size="sm"
                variant="secondary"
                disabled={!batch.groupMessage}
                icon={<Copy className="h-3.5 w-3.5" />}
                onClick={() => void navigator.clipboard.writeText(batch.groupMessage!).then(() => toast.success("Message copied", "Paste it in your WhatsApp group."), () => toast.error("Could not copy the message"))}
              >
                Copy Message for Group
              </Button>
            </div>
            <DataTable columns={columns} rows={batch.students} rowKey={({ id }) => id} emptyTitle="No students in this batch" emptyDescription="Use Add Students." />
          </div>
        )}
      </Modal>
      {removing && batch && (
        <ConfirmModal
          title={removing === "batch" ? "Delete exam batch?" : "Remove student?"}
          confirmLabel={removing === "batch" ? "Delete" : "Remove"}
          busy={busy}
          onClose={() => setRemoving(null)}
          onConfirm={async () => {
            if (removing === "batch") {
              setBusy(true);
              try {
                await examBatchesApi.remove(batchId);
                toast.success("Exam batch deleted");
                onChanged();
                onClose();
              } catch (error) {
                toast.error("Exam batch was not deleted", errorText(error));
                setBusy(false);
              }
            } else {
              await run("Student was not removed", () => examBatchesApi.removeStudent(batchId, removing.id));
              setRemoving(null);
            }
          }}
        >
          {removing === "batch" ? `${batch.name} will be deleted.` : `${removing.fullName} goes back to Exam Pending and sees in the portal that this exam is cancelled.`}
        </ConfirmModal>
      )}
    </>
  );
}
