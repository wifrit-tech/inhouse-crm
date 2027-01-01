"use client";

import React, { useCallback, useState } from "react";
import { CheckCheck } from "lucide-react";
import Link from "next/link";
import { ArrowLeft, Eye, Loader2, Printer, Undo2 } from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import { PageHeader } from "@/components/layout/PageHeader";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { useToast } from "@/components/ui/ToastProvider";
import { calendarDay, errorText } from "@/features/batches/types";
import { answerText } from "@/features/custom-fields/types";
import { formatDateTime } from "@/lib/cn";
import { openBlob, unwrapData } from "@/lib/api-client";
import { cn } from "@/lib/cn";
import { canUseConsultancy, hasAnyPermission } from "@/lib/nav-access";
import { useLiveData, type LiveRun } from "@/lib/useLiveData";
import { ChequeModal } from "./ChequeModal";
import { text } from "./columns";
import { printReceipt } from "./receipt";
import { ReverseModal } from "./ReverseModal";
import { StudentPhoto } from "./StudentPhoto";
import { CARD_TYPES, CHEQUE_STATUS, consultancyApi, PAYMENT_MODES, rupees, type Statement, type StatementLine } from "./types";

const MONEY = "whitespace-nowrap tabular-nums";
/** The list the statement was opened from. */
const LISTS = {
  receivables: { href: "/consultancy/receivables", label: "Fees Receivable" },
  cancelled: { href: "/consultancy/cancelled", label: "Cancelled Students" },
};

/** Fee changes and concessions are not money received, so their amount is shown under the name instead of in Dr or Cr. */
const underParticulars = ({ type, debit, credit, amount, cheque }: StatementLine) => {
  if (debit) return "Receive";
  // Not counted until it is cleared.
  if (cheque) return `Cheque of ${rupees(amount)}`;
  if (credit) return null;
  if (type !== "FEE") return rupees(amount);
  return Number(amount) < 0 ? `− ${rupees(amount.replace("-", ""))}` : `+ ${rupees(amount)}`;
};

function PayModeDetails({ line }: { line: StatementLine }) {
  if (line.type === "REFUND") return <><span className="font-medium">Refund paid by Accounts</span><span className="block text-xs text-ink-secondary">UTR No. {text(line.utr)}</span></>;
  if (line.type !== "PAYMENT" && line.type !== "REGISTRATION") return <>—</>;
  if (line.paidOnline)
    return <><span className="font-medium">Razorpay</span><span className="block text-xs text-ink-secondary">Payment ID: {text(line.utr)}</span></>;
  const { card, cheque, senderName, receivedBy, paidAt, customFields = [] } = line;
  const details = [
    senderName && `Sender: ${senderName}`,
    card && `${CARD_TYPES[card.type] ?? card.type} ending ${card.last4} · Approval ${card.approvalNumber}`,
    cheque && `Cheque ${cheque.number} · ${cheque.bank} · dated ${calendarDay(cheque.date)}`,
    receivedBy && `Taken by ${receivedBy}${paidAt ? `, ${formatDateTime(paidAt)}` : ""}`,
    ...customFields.map((answer) => `${answer.label}: ${answerText(answer)}`),
  ].filter((detail): detail is string => Boolean(detail));
  return (
    <>
      <span className="font-medium">{line.ledger?.name ?? "Ledger not recorded"}</span>
      {[line.ledger?.bankAccount, line.ledger?.company].filter(Boolean).map((detail, index) => <span key={index} className="block text-xs text-ink-secondary">{detail}</span>)}
      <span className="block text-xs text-ink-secondary">{[line.modeName ?? (line.mode && PAYMENT_MODES[line.mode]), line.utr && `UTR No. ${line.utr}`].filter(Boolean).join(" · ")}</span>
      {details.map((detail) => <span key={detail} className="block text-xs text-ink-secondary">{detail}</span>)}
    </>
  );
}

/** Everything that happened to one student's fee, with receipts and corrections. */
export function StatementScreen({ studentId, from = "receivables" }: { studentId: string; from?: keyof typeof LISTS }) {
  const auth = useAuth(), toast = useToast();
  const canReverse = canUseConsultancy(auth, "consultancy:reverse");
  // Registration proofs belong to Payments and keep their own permission.
  const canOpenProofs = hasAnyPermission(auth, ["payments:read", "payments:verify"]);
  const [data, setData] = useState<Statement | null>(null);
  const [failure, setFailure] = useState("");
  const [reversing, setReversing] = useState<StatementLine | null>(null);
  const canDecideCheque = from === "receivables" && canUseConsultancy(auth, "consultancy:collect");
  const [cheque, setCheque] = useState<StatementLine | null>(null);
  const closeCheque = useCallback(() => setCheque(null), []);
  const closeReverse = useCallback(() => setReversing(null), []);

  const load = useCallback(async (run: LiveRun) => {
    try {
      const statement = unwrapData<Statement>(await consultancyApi.statement(studentId));
      if (!run.isCurrent()) return;
      setData(statement);
      setFailure("");
    } catch (error) {
      if (run.kind === "background" || !run.isCurrent()) return;
      setFailure(errorText(error));
      toast.error("Could not load the statement", errorText(error));
    }
  }, [studentId, toast]);
  const reload = useLiveData(load);

  const back = <Link href={LISTS[from].href} className="mb-2 inline-flex items-center gap-1.5 text-sm font-medium text-brand hover:underline"><ArrowLeft className="h-4 w-4" />{LISTS[from].label}</Link>;
  if (!data)
    return (
      <>
        {back}
        <PageHeader title="Consultancy Fee Statement" />
        <Card className="flex flex-col items-center gap-3 p-10 text-sm text-ink-secondary">
          {failure ? <>{failure}<Button size="sm" variant="secondary" onClick={() => void reload()}>Try Again</Button></> : <Loader2 className="h-5 w-5 animate-spin text-brand" />}
        </Card>
      </>
    );

  const { student, fee, lines } = data;
  const openFile = (line: StatementLine, index: number) => {
    const path = line.type === "REGISTRATION" ? consultancyApi.registrationProofPath(line.id) : consultancyApi.paymentFilePath(studentId, line.id, index);
    void openBlob(path).catch((error) => toast.error("The file could not be opened", errorText(error)));
  };
  const print = (line: StatementLine) => {
    try {
      printReceipt(auth.session?.user.organization?.name ?? "", student, line);
    } catch (error) {
      toast.error("Could not print", errorText(error));
    }
  };

  const isUndecided = (line: StatementLine) => canDecideCheque && !student.isCancelled && !line.reversedOn && line.cheque?.status === "PENDING";
  const columns: Column<StatementLine>[] = [
    { key: "number", header: "#", render: (_, index) => index + 1 },
    { key: "date", header: "Pay Date", className: "whitespace-nowrap", render: (line) => calendarDay(line.date) },
    {
      key: "particulars",
      header: "Particulars",
      render: (line) => (
        <>
          <span className="font-medium">{line.particulars}</span>
          <span className="block whitespace-nowrap text-xs text-ink-secondary">{underParticulars(line)}</span>
          {line.cheque && <Badge tone={CHEQUE_STATUS[line.cheque.status].tone} className="mt-1">{CHEQUE_STATUS[line.cheque.status].label}{line.cheque.statusOn && ` ${calendarDay(line.cheque.statusOn)}`}</Badge>}
          {line.reversedOn && <Badge tone="rose" className="mt-1">Reversed {calendarDay(line.reversedOn)}</Badge>}
        </>
      ),
    },
    { key: "debit", header: "Dr", className: MONEY, render: (line) => rupees(line.debit) },
    { key: "credit", header: "Cr", className: MONEY, render: (line) => rupees(line.credit) },
    { key: "balance", header: "Balance", className: MONEY, render: (line) => rupees(line.balance) },
    { key: "narration", header: "Narration", render: (line) => <span className="block min-w-24 max-w-56 break-words">{text(line.narration)}</span> },
    { key: "mode", header: "Pay Mode Details", render: (line) => <PayModeDetails line={line} /> },
    {
      key: "image",
      header: "Image",
      render: (line) =>
        line.fileCount && (line.type !== "REGISTRATION" || canOpenProofs) ? (
          <div className="flex gap-1">
            {Array.from({ length: line.fileCount }, (_, index) => (
              <Button key={index} size="sm" variant="secondary" className="px-2" title={`View file ${index + 1}`} aria-label={`View file ${index + 1} of ${line.particulars}, ${calendarDay(line.date)}`} icon={<Eye className="h-3.5 w-3.5" />} onClick={() => openFile(line, index)} />
            ))}
          </div>
        ) : "—",
    },
    { key: "transNo", header: "Trans No", className: "whitespace-nowrap", render: (line) => <span className="font-mono text-xs">{text(line.transNo)}</span> },
    { key: "createdBy", header: "Generated By", render: (line) => text(line.createdBy) },
    {
      key: "actions",
      header: "Actions",
      render: (line) => (
        <div className="flex w-fit flex-col gap-1">
          {line.debit && <Button size="sm" variant="soft" title="Print the receipt" aria-label={`Print receipt ${line.transNo ?? ""}`.trim()} icon={<Printer className="h-3.5 w-3.5" />} onClick={() => print(line)}>Print</Button>}
          {isUndecided(line) && <Button size="sm" variant="soft" aria-label={`Set the status of cheque ${line.cheque!.number}`} icon={<CheckCheck className="h-3.5 w-3.5" />} onClick={() => setCheque(line)}>Cheque Status</Button>}
          {canReverse && line.canBeReversed && <Button size="sm" variant="danger" aria-label={`Reverse ${line.transNo ?? line.particulars}`} icon={<Undo2 className="h-3.5 w-3.5" />} onClick={() => setReversing(line)}>Reverse</Button>}
          {!line.debit && !isUndecided(line) && !(canReverse && line.canBeReversed) && "—"}
        </div>
      ),
    },
  ];
  // A registration payment can be verified after everything was already paid.
  const excess = Number(fee.dues) < 0;
  const totals = [
    ["Total Consultancy Fee", rupees(fee.totalFee)],
    ["Balance (received)", rupees(lines.at(-1)?.balance ?? "0")],
    ["Concession", rupees(fee.concession)],
    [excess ? "Excess Received" : "Dues", rupees(excess ? fee.dues!.replace("-", "") : fee.dues)],
    ...(Number(fee.chequesPending) > 0 ? [["Cheques waiting to be cleared", rupees(fee.chequesPending)] as const] : []),
  ] as const;

  return (
    <>
      {back}
      <PageHeader title="Consultancy Fee Statement" subtitle={`${student.fullName} · ${student.registrationId}`} actions={student.isCancelled && <Badge tone="rose">Registration cancelled</Badge>} />
      <Card className="mb-4 flex flex-col gap-4 p-4 sm:flex-row sm:items-center">
        <dl className="grid flex-1 gap-x-8 gap-y-2 text-sm md:grid-cols-2">
          {([["Student's Name", student.fullName], ["Admission No", student.registrationId], ["Father's Name", student.fatherName], ["Country for MBBS", student.country], ["Date Of Birth", calendarDay(student.dateOfBirth)], ["College / University", student.college]] as const).map(([label, value]) => (
            <div key={label} className="grid grid-cols-[135px_minmax(0,1fr)] gap-2">
              <dt className="text-ink-muted">{label}</dt><dd className="break-words font-medium text-ink">{value || "—"}</dd>
            </div>
          ))}
        </dl>
        <div className="shrink-0"><StudentPhoto studentId={studentId} hasPhoto={student.hasPhoto} /></div>
      </Card>
      {/* Narrow cells, so that the buttons fit on a laptop screen without scrolling. */}
      <DataTable columns={columns.map((column) => ({ ...column, className: cn("px-2", column.className) }))} rows={lines} rowKey={({ id }) => id} emptyTitle="Nothing on this statement yet" emptyDescription="Lines appear when the total fee is added or a payment is received." />
      <Card className="mt-4">
        <dl className="grid grid-cols-2 gap-4 p-4 text-sm lg:grid-cols-4">
          {totals.map(([label, value]) => (
            <div key={label}><dt className="text-xs text-ink-muted">{label}</dt><dd className="text-base font-semibold tabular-nums text-ink">{value}</dd></div>
          ))}
        </dl>
      </Card>
      {cheque && (
        <ChequeModal
          studentId={studentId}
          line={cheque}
          onClose={closeCheque}
          onDone={() => {
            closeCheque();
            void reload();
          }}
        />
      )}
      {reversing && (
        <ReverseModal
          studentId={studentId}
          line={reversing}
          onClose={closeReverse}
          onDone={() => {
            closeReverse();
            void reload();
          }}
        />
      )}
    </>
  );
}
