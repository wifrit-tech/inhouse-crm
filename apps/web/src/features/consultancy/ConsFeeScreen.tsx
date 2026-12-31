"use client";

import React, { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { ArrowLeft, CircleAlert, CircleCheck, Eye, Loader2 } from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import { PageHeader } from "@/components/layout/PageHeader";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { useToast } from "@/components/ui/ToastProvider";
import { errorText } from "@/features/batches/types";
import { openBlob, unwrapData } from "@/lib/api-client";
import { canUseConsultancy } from "@/lib/nav-access";
import { PaymentForm } from "./PaymentForm";
import { StudentPhoto } from "./StudentPhoto";
import { consultancyApi, rupees, type PaymentFormData, type SavedPayment } from "./types";

const LIST = "/consultancy/receivables";

function FeeDetails({ fee }: { fee: PaymentFormData["fee"] }) {
  const lines = [["Total Consultancy Fee", fee.totalFee], ["Registration Fee Received", fee.registration], ["Consultancy Fee Received", fee.paid], ["Concession", fee.concession]] as const;
  return (
    <table className="w-full text-sm">
      <thead>
        <tr className="border-b border-borderline text-left text-xs text-ink-muted">
          <th className="py-2 pr-2 font-medium">#</th><th className="py-2 pr-2 font-medium">Fee Name</th><th className="py-2 text-right font-medium">Amount</th>
        </tr>
      </thead>
      <tbody>
        {lines.map(([label, amount], index) => (
          <tr key={label} className="border-b border-borderline">
            <td className="py-2 pr-2 text-ink-muted">{index + 1}</td><td className="py-2 pr-2 text-ink">{label}</td><td className="whitespace-nowrap py-2 text-right tabular-nums text-ink">{rupees(amount)}</td>
          </tr>
        ))}
        <tr className="font-semibold text-ink">
          <td /><td className="py-2 pr-2">Total Due Balance</td><td className="whitespace-nowrap py-2 text-right tabular-nums">{rupees(fee.dues)}</td>
        </tr>
        {Number(fee.chequesPending) > 0 && (
          <tr className="text-xs text-amber-700">
            <td /><td className="pb-2 pr-2">Of this, cheques waiting to be cleared</td><td className="whitespace-nowrap pb-2 text-right tabular-nums">{rupees(fee.chequesPending)}</td>
          </tr>
        )}
      </tbody>
    </table>
  );
}

/** Records money that was already received for one student. */
export function ConsFeeScreen({ studentId }: { studentId: string }) {
  const auth = useAuth(), router = useRouter(), toast = useToast();
  const canSeeStatement = canUseConsultancy(auth, "consultancy:statement");
  const [data, setData] = useState<PaymentFormData | null>(null);
  const [failure, setFailure] = useState("");
  const [saved, setSaved] = useState<SavedPayment | null>(null);

  // No refresh in the background: when someone else adds a payment meanwhile, this user must be told and not saved over.
  const load = useCallback(async () => {
    try {
      setData(unwrapData<PaymentFormData>(await consultancyApi.paymentForm(studentId)));
      setFailure("");
    } catch (error) {
      setFailure(errorText(error));
      toast.error("Could not load the fee details", errorText(error));
    }
  }, [studentId, toast]);
  useEffect(() => {
    void load();
  }, [load]);

  const back = <Link href={LIST} className="mb-2 inline-flex items-center gap-1.5 text-sm font-medium text-brand hover:underline"><ArrowLeft className="h-4 w-4" />Fees Receivable</Link>;
  if (!data)
    return (
      <>
        {back}
        <PageHeader title="Fee Collection" />
        <Card className="flex flex-col items-center gap-3 p-10 text-sm text-ink-secondary">
          {failure ? <>{failure}<Button size="sm" variant="secondary" onClick={() => void load()}>Try Again</Button></> : <Loader2 className="h-5 w-5 animate-spin text-brand" />}
        </Card>
      </>
    );

  const { student, fee, blocked } = data;
  return (
    <>
      {back}
      <PageHeader title="Fee Collection" subtitle={`${student.fullName} · ${student.registrationId}`} />
      <div className="grid items-start gap-4 lg:grid-cols-[320px_minmax(0,1fr)]">
        <div className="space-y-4">
          <Card>
            <h2 className="border-b border-borderline px-4 py-3 text-sm font-semibold text-ink">Student Details</h2>
            <div className="space-y-4 p-4">
              <StudentPhoto studentId={studentId} hasPhoto={student.hasPhoto} />
              <dl className="space-y-2 text-sm">
                {([["Student's Name", student.fullName], ["Father's Name", student.fatherName], ["Admission No", student.registrationId], ["Country for MBBS", student.country], ["College / University", student.college]] as const).map(([label, value]) => (
                  <div key={label} className="grid grid-cols-[125px_minmax(0,1fr)] gap-2">
                    <dt className="text-ink-muted">{label}</dt><dd className="break-words font-medium text-ink">{value || "—"}</dd>
                  </div>
                ))}
              </dl>
            </div>
          </Card>
          <Card>
            <h2 className="border-b border-borderline px-4 py-3 text-sm font-semibold text-ink">Consultancy Fee Details</h2>
            <div className="px-4 py-2"><FeeDetails fee={fee} /></div>
          </Card>
        </div>

        <Card>
          <div className="flex flex-wrap items-center justify-between gap-2 border-b border-borderline px-4 py-2.5">
            <h2 className="text-sm font-semibold text-ink">Fee Collection</h2>
            {/* A new tab, so nothing typed in the form is lost. */}
            {canSeeStatement && <Link href={`${LIST}/statement/${studentId}`} target="_blank" className="inline-flex h-8 items-center rounded-lg border border-indigo-100 bg-brand-soft px-3 text-xs font-medium text-brand hover:bg-indigo-100">Last Statement View</Link>}
          </div>
          {saved ? (
            <div className="space-y-4 p-5" role="status">
              <p className="flex items-center gap-2 text-base font-semibold text-emerald-700"><CircleCheck className="h-5 w-5" />{saved.chequeStatus ? "Cheque saved" : "Payment saved"}</p>
              {saved.chequeStatus === "PENDING" && <p className="text-sm text-amber-700">The dues go down after the cheque is cleared. Mark it cleared or bounced on the statement.</p>}
              <dl className="grid grid-cols-2 gap-3 rounded-lg bg-subtle p-3 text-sm sm:grid-cols-4">
                {([["Receipt No", saved.receiptNo], ["Received", rupees(saved.amount)], ["Concession", rupees(saved.concession ?? "0")], ["Dues now", rupees(saved.dues)]] as const).map(([label, value]) => (
                  <div key={label}><dt className="text-xs text-ink-muted">{label}</dt><dd className="font-semibold tabular-nums text-ink">{value}</dd></div>
                ))}
              </dl>
              {canSeeStatement && saved.fileCount > 0 && (
                <div className="flex flex-wrap gap-2">
                  {Array.from({ length: saved.fileCount }, (_, index) => (
                    <Button key={index} size="sm" variant="secondary" icon={<Eye className="h-3.5 w-3.5" />} onClick={() => void openBlob(consultancyApi.paymentFilePath(studentId, saved.entryId, index)).catch((error) => toast.error("The file could not be opened", errorText(error)))}>
                      View file {index + 1}
                    </Button>
                  ))}
                </div>
              )}
              <div className="flex flex-wrap gap-2">
                {!blocked && <Button variant="secondary" onClick={() => setSaved(null)}>Add Another Payment</Button>}
                <Button onClick={() => router.push(LIST)}>Back to Fees Receivable</Button>
              </div>
            </div>
          ) : blocked ? (
            <div className="space-y-4 p-5">
              <p className="flex items-start gap-2 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800"><CircleAlert className="mt-0.5 h-4 w-4 shrink-0" />{blocked.message}</p>
              <Button variant="secondary" onClick={() => router.push(LIST)}>Back to Fees Receivable</Button>
            </div>
          ) : (
            <PaymentForm
              studentId={studentId}
              data={data}
              canGiveConcession={canUseConsultancy(auth, "consultancy:concession")}
              onCancel={() => router.push(LIST)}
              onStale={() => void load()}
              onSaved={(payment) => {
                setSaved(payment);
                void load();
              }}
            />
          )}
        </Card>
      </div>
    </>
  );
}
