"use client";
import { useEffect, useState } from "react";
import { workspaceApi, type AccountPayment } from "../../../lib/crm-workspace";
import { Button, ConfirmDialog, Input, safeUserMessage, useToast } from "../../../components/ui";

export default function PaymentsPage() {
  const [tab, setTab] = useState("PENDING"); const [rows, setRows] = useState<AccountPayment[]>([]); const [error, setError] = useState(""); const [canDecide, setCanDecide] = useState(false);
  const load = () => void workspaceApi.accountPayments(tab).then((r) => { setRows(r.data?.payments ?? []); setCanDecide(r.data?.canDecide ?? false); setError(""); }).catch((e) => setError(safeUserMessage(e instanceof Error ? e.message : undefined, "Could not load payments.")));
  useEffect(load, [tab]);
  return <main className="mx-auto max-w-6xl p-5 md:p-9"><h1 className="text-3xl font-semibold">Payments</h1><nav className="mt-6 flex gap-2">{["OVERVIEW", "PENDING", "NOT_SUBMITTED", "VERIFIED", "REJECTED"].map((item) => <button key={item} onClick={() => setTab(item === "OVERVIEW" ? "" : item)} className={`rounded-lg px-4 py-2 text-sm ${tab === (item === "OVERVIEW" ? "" : item) ? "bg-teal-700 text-white" : "border"}`}>{item === "PENDING" ? "Pending Verification" : item === "NOT_SUBMITTED" ? "Not submitted" : item[0] + item.slice(1).toLowerCase()}</button>)}</nav>{error && <p role="alert" className="mt-4 text-rose-700">{error}</p>}<section className="mt-6 space-y-3">{rows.map((p) => <PaymentRow key={p.id} payment={p} canDecide={canDecide} onSaved={load} />)}{!rows.length && <p className="text-slate-500">No payments found.</p>}</section></main>;
}

function PaymentRow({ payment, canDecide, onSaved }: { payment: AccountPayment; canDecide: boolean; onSaved: () => void }) {
  const [utr, setUtr] = useState(payment.utr ?? ""); const [amountPaid, setAmountPaid] = useState(""); const [reason, setReason] = useState(""); const [error, setError] = useState(""); const [busy, setBusy] = useState(false); const [proofViewed, setProofViewed] = useState(false); const [confirmReject, setConfirmReject] = useState(false); const toast = useToast();
  const review = async (decision: "VERIFIED" | "REJECTED") => {
    if (busy) return;
    if (decision === "REJECTED" && !reason.trim()) { setError("Enter a rejection reason."); return; }
    if (decision === "VERIFIED" && !proofViewed) { setError("View the payment proof before approval."); return; }
    if (decision === "VERIFIED" && (!utr.trim() || Number(amountPaid) <= 0 || !amountPaid)) { setError("Enter a real UTR and amount received greater than zero."); return; }
    if (decision === "VERIFIED" && Number(amountPaid) !== payment.amount && !reason.trim()) { setError("Explain why the received amount differs from the submitted amount."); return; }
    setBusy(true); setError("");
    try { await workspaceApi.reviewAccountPayment(payment.id, { decision, utr, amountPaid: decision === "VERIFIED" ? Number(amountPaid) : undefined, reason }); toast({ title: decision === "VERIFIED" ? "Payment approved." : "Payment rejected.", tone: "success" }); onSaved(); }
    catch (e) { const message = safeUserMessage(e instanceof Error ? e.message : undefined, "Could not save payment review."); setError(message); toast({ title: message, tone: "error" }); }
    finally { setBusy(false); }
  };
  const placeholder = payment.amount <= 0 || !payment.hasProof;
  return <article className="rounded-xl border bg-white p-4 shadow-sm"><div className="flex flex-wrap justify-between gap-2"><div><p className="font-semibold">{payment.student.fullName}</p><p className="text-sm text-slate-600">{payment.student.registrationId} · {new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeZone: "Asia/Kolkata" }).format(new Date(payment.createdAt))} · Submitted ₹{payment.amount}{payment.amountPaid !== null && ` · Received ₹${payment.amountPaid}`} · {placeholder ? "Not submitted" : payment.status}</p></div>{!placeholder && payment.hasProof && <a className="text-sm font-semibold text-teal-700" href={workspaceApi.accountPaymentProof(payment.id)} target="_blank" rel="noreferrer" onClick={() => setProofViewed(true)}>View proof</a>}</div>
    {!placeholder && payment.status === "PENDING" && (canDecide ? <div className="mt-3 grid gap-3 sm:grid-cols-2"><Input label="UTR / reference" required value={utr} onChange={(e) => setUtr(e.target.value)} /><Input label="Amount received" required type="number" min="0.01" step="0.01" value={amountPaid} onChange={(e) => setAmountPaid(e.target.value)} /><Input label="Rejection reason / difference remarks" required value={reason} onChange={(e) => setReason(e.target.value)} /><div className="flex items-end gap-2"><Button type="button" loading={busy} disabled={!proofViewed} onClick={() => void review("VERIFIED")}>Verify and approve</Button><Button type="button" variant="danger" disabled={busy} onClick={() => setConfirmReject(true)}>Reject</Button></div></div> : <p className="mt-2 text-sm text-slate-600">You need the payments:verify permission to decide this payment.</p>)}
    {error && <p role="alert" className="mt-2 text-sm text-rose-700">{error}</p>}{payment.amountPaid !== null && payment.amountPaid !== payment.amount && <p className="mt-2 text-sm font-medium text-amber-800">Received amount differs from submitted amount. {payment.remarks}</p>}
    <ConfirmDialog open={confirmReject} onClose={() => setConfirmReject(false)} onConfirm={() => { setConfirmReject(false); void review("REJECTED"); }} title="Reject payment" description="Reject this payment using the reason entered above?" loading={busy} />
  </article>;
}
