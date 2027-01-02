"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import { CheckCircle2, PenLine } from "lucide-react";
import { HANDOVER_NAME, HANDOVER_RELATION_LABELS, HANDOVER_RELATIONS, HANDOVER_STATEMENT, HARD_COPY_LABELS, type HandoverRelation } from "@crm/shared/hard-copies";
import { istDay } from "@crm/shared/ist";
import { Button } from "@/components/ui/Button";
import { Input, RadioGroup } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/ToastProvider";
import { calendarDay, errorText } from "@/features/batches/types";
import { LoadError } from "@/features/documents/LoadError";
import { useDocumentData } from "@/features/documents/useDocumentData";
import { ApiError, unwrapData } from "@/lib/api-client";
import { ReceiptButton } from "./ReceiptButton";
import { SignaturePad } from "./SignaturePad";
import { isSigned, toPng, type Stroke } from "./strokes";
import { handoverApi, type HandoverStudent, type SavedHandover } from "./types";

const RELATIONS = HANDOVER_RELATIONS.map((value) => ({ value, label: HANDOVER_RELATION_LABELS[value] }));

function Detail({ label, value }: { label: string; value: string | null }) {
  return (
    <div className="min-w-0">
      <p className="text-xs text-ink-muted">{label}</p>
      <p className="break-words text-sm font-medium text-ink">{value || "—"}</p>
    </div>
  );
}

/** Gives all documents of a student back. Both people sign for exactly the ticked documents, so any change clears the signatures. */
export function GiveModal({ studentId, name, canGive, onClose, onSaved }: { studentId: string; name: string; canGive: boolean; onClose: () => void; onSaved: () => void }) {
  const toast = useToast();
  const fetch = useCallback(() => handoverApi.student(studentId), [studentId]);
  const { data, error, reload } = useDocumentData<HandoverStudent>(fetch);
  const [requestId] = useState(() => crypto.randomUUID());
  const [ticked, setTicked] = useState<string[]>([]);
  const [signing, setSigning] = useState(false);
  const [studentStrokes, setStudentStrokes] = useState<Stroke[]>([]);
  const [parentStrokes, setParentStrokes] = useState<Stroke[]>([]);
  const [relation, setRelation] = useState<HandoverRelation | "">("");
  const [parentName, setParentName] = useState("");
  const [asked, setAsked] = useState(false);
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState<SavedHandover | null>(null);

  const papers = data?.papers ?? [], allTicked = papers.length > 0 && papers.every(({ receiptId }) => ticked.includes(receiptId));
  const hasSignature = studentStrokes.length > 0 || parentStrokes.length > 0;

  const clearSignatures = useCallback(() => {
    setSigning(false);
    setStudentStrokes([]);
    setParentStrokes([]);
    setAsked(false);
  }, []);
  // Somebody else may receive or hand over a document while this is open. The signatures would then be for another list.
  const papersKey = data ? papers.map(({ receiptId }) => receiptId).join() : null, seen = useRef<string | null>(null);
  const isBusy = saving || saved !== null;
  useEffect(() => {
    if (papersKey === null || isBusy || seen.current === papersKey) return;
    if (seen.current !== null) {
      setTicked([]);
      clearSignatures();
      toast.error("The documents have changed", "Check the list and tick the documents again.");
    }
    seen.current = papersKey;
  }, [clearSignatures, isBusy, papersKey, toast]);

  const toggle = (receiptId: string, isTicked: boolean) => {
    setTicked((items) => (isTicked ? [...items, receiptId] : items.filter((item) => item !== receiptId)));
    if (!isTicked) clearSignatures();
  };
  const chooseRelation = (value: string) => {
    if (value === relation) return;
    const known = value === "FATHER" ? data?.student.fatherName : data?.student.motherName;
    setRelation(value as HandoverRelation);
    setParentName(known?.trim() ?? "");
    // The signature belongs to the other parent.
    setParentStrokes([]);
  };

  const problems = {
    relation: relation ? undefined : "Choose who signs.",
    parentName: !parentName.trim() ? "Write the parent's name." : HANDOVER_NAME.test(parentName.trim()) ? undefined : "Use English letters only.",
    student: isSigned(studentStrokes) ? undefined : studentStrokes.length ? "This is too small. Clear it and sign again." : "The student must sign.",
    parent: isSigned(parentStrokes) ? undefined : parentStrokes.length ? "This is too small. Clear it and sign again." : "The parent must sign.",
  };
  const isReady = allTicked && signing && !Object.values(problems).some(Boolean);

  const submit = async () => {
    setAsked(true);
    if (!isReady) return;
    setSaving(true);
    try {
      const form = new FormData();
      for (const [key, value] of Object.entries({ requestId, receiptIds: ticked.join(","), parentName: parentName.trim(), parentRelation: relation })) form.append(key, value);
      form.append("studentSignature", await toPng(studentStrokes), "student.png");
      form.append("parentSignature", await toPng(parentStrokes), "parent.png");
      setSaved(unwrapData<SavedHandover>(await handoverApi.give(studentId, form)));
      toast.success("Documents handed over");
      onSaved();
    } catch (failure) {
      toast.error("Nothing was handed over", errorText(failure));
      // The popup and the list then show the state of now. The signatures stay when only the connection failed.
      if (failure instanceof ApiError && [403, 404, 409].includes(failure.status)) {
        void reload();
        onSaved();
      }
    } finally {
      setSaving(false);
    }
  };
  const close = () => {
    if (saving) return;
    if (!saved && hasSignature && !window.confirm("Close without saving? The signatures will be lost.")) return;
    onClose();
  };

  return (
    <Modal
      open
      size="lg"
      title={saved ? "Documents Handed Over" : canGive ? "Give Documents" : "Documents With Us"}
      subtitle={name}
      onClose={close}
      footer={
        <>
          <Button variant="secondary" disabled={saving} onClick={close}>Close</Button>
          {saved ? <ReceiptButton handover={saved} label="Download Receipt" size="md" /> : canGive && signing && allTicked && <Button loading={saving} disabled={asked && !isReady} onClick={() => void submit()}>Submit Handover</Button>}
        </>
      }
    >
      {saved ? (
        <div className="py-8 text-center">
          <CheckCircle2 className="mx-auto h-10 w-10 text-emerald-600" />
          <p className="mt-3 text-sm font-medium text-ink">All documents were given to {name}.</p>
          <p className="mt-1 text-sm text-ink-secondary">Receipt No <span className="font-mono">{saved.receiptNo}</span></p>
        </div>
      ) : (
        <>
          {error && <LoadError message={error} onRetry={() => void reload()} />}
          {!data && !error && <p className="py-8 text-center text-sm text-ink-secondary">Loading…</p>}
          {data && (
            <div className="space-y-5">
              <div className="grid grid-cols-2 gap-3 rounded-lg bg-subtle p-3 sm:grid-cols-3">
                <Detail label="Student ID" value={data.student.registrationId} />
                <Detail label="Student Name" value={data.student.fullName} />
                <Detail label="Father Name" value={data.student.fatherName} />
                <Detail label="Date" value={calendarDay(istDay(new Date()))} />
                <Detail label="Rack" value={data.rack ?? "Rack not set"} />
              </div>
              {data.student.cancelled && <p className="rounded-lg bg-rose-50 px-3 py-2 text-sm text-rose-700">This registration is cancelled. The documents can be given back.</p>}

              {papers.length ? (
                <ul className="divide-y divide-borderline rounded-lg border border-borderline">
                  {papers.map(({ receiptId, document, receivedOn, by }) => (
                    <li key={receiptId}>
                      <label className="flex cursor-pointer items-start gap-3 p-3">
                        {canGive && (
                          <input
                            type="checkbox"
                            checked={ticked.includes(receiptId)}
                            disabled={saving}
                            onChange={(event) => toggle(receiptId, event.target.checked)}
                            className="mt-0.5 h-5 w-5 rounded border-slate-300 text-brand focus:ring-brand/25 disabled:opacity-50"
                          />
                        )}
                        <span className="min-w-0">
                          <span className="block text-sm font-medium text-ink">{HARD_COPY_LABELS[document]}</span>
                          <span className="mt-0.5 block text-xs text-ink-muted">Received on {calendarDay(receivedOn)} by {by}</span>
                        </span>
                      </label>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="rounded-lg border border-borderline px-3 py-6 text-center text-sm text-ink-secondary">No document of this student is with us any more. See the Handover History.</p>
              )}

              {canGive && papers.length > 0 && !allTicked && <p className="text-xs text-ink-muted">Tick all documents to open the signatures. All of them are given back together.</p>}
              {canGive && allTicked && !signing && <Button variant="soft" size="lg" className="w-full sm:w-auto" icon={<PenLine className="h-4 w-4" />} onClick={() => setSigning(true)}>Signature</Button>}
              {canGive && allTicked && signing && (
                <section className="space-y-4 rounded-lg border border-borderline p-3 sm:p-4" aria-label="Signatures">
                  <p className="text-sm font-semibold text-ink">{HANDOVER_STATEMENT}</p>
                  <SignaturePad label={`Student's Signature: ${data.student.fullName}`} strokes={studentStrokes} onChange={setStudentStrokes} disabled={saving} error={asked ? problems.student : undefined} />
                  <div className="grid gap-3 sm:grid-cols-2">
                    <RadioGroup label="Parent" required options={RELATIONS} value={relation} onChange={chooseRelation} error={asked ? problems.relation : undefined} />
                    <Input label="Parent's Name" required maxLength={100} disabled={saving} autoComplete="off" value={parentName} onChange={(event) => setParentName(event.target.value)} error={asked || parentName ? problems.parentName : undefined} />
                  </div>
                  <SignaturePad label="Parent's Signature" strokes={parentStrokes} onChange={setParentStrokes} disabled={saving || !relation} error={asked ? problems.parent : undefined} />
                  {!relation && <p className="text-xs text-ink-muted">Choose Father or Mother first, then the parent signs.</p>}
                </section>
              )}
            </div>
          )}
        </>
      )}
    </Modal>
  );
}
