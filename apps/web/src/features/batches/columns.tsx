"use client";

import React from "react";
import { FileText } from "lucide-react";
import { Badge } from "@/components/ui/Badge";
import { useToast } from "@/components/ui/ToastProvider";
import { batchesApi } from "@/lib/api";
import { openBlob } from "@/lib/api-client";
import type { BatchRecord } from "@/lib/types";
import type { BatchColumn } from "./BatchTableToolbar";
import { batchLabel, calendarDay, errorText, momentDay, shortLeadId, type BatchStudentRow } from "./types";

const text = (value: string | null) => value || "—";

export const numberColumn = <T,>(page: number, pageSize: number): BatchColumn<T> => ({
  key: "#", header: "#", fixed: true, render: (_row, index) => (page - 1) * pageSize + index + 1,
});

export const batchColumns: BatchColumn<BatchRecord>[] = [
  { key: "batchNo", header: "Batch No", sortKey: "batchNo", render: (r) => <span className="font-medium">{text(r.batchNo)}</span> },
  { key: "name", header: "Batch Name", sortKey: "name", render: (r) => <span className="font-medium">{r.name}</span> },
  { key: "college", header: "University/College", sortKey: "college", render: (r) => text(r.college) },
  { key: "departureDate", header: "Batch Date", sortKey: "departureDate", className: "whitespace-nowrap", render: (r) => calendarDay(r.departureDate) },
  { key: "studentCount", header: "Total Students", sortKey: "studentCount", render: (r) => (r.capacity ? `${r.studentCount} / ${r.capacity}` : r.studentCount) },
  { key: "flyStatus", header: "Fly Status", sortKey: "flyStatus", render: (r) => <Badge tone={r.flyStatus === "FLY" ? "emerald" : "rose"}>{r.flyStatus === "FLY" ? "Fly" : "Not Fly"}</Badge> },
  { key: "managedBy", header: "Who Manage", sortKey: "managedBy", render: (r) => text(r.managedBy) },
];

const people: BatchColumn<BatchStudentRow>[] = [
  { key: "leadId", header: "Lead ID", sortKey: "leadId", render: (r) => (r.leadId ? <span title={r.leadId} className="font-mono text-xs">{shortLeadId(r.leadId)}</span> : "—") },
  { key: "counsellor", header: "Counsellor", sortKey: "counsellor", render: (r) => text(r.counsellor) },
  { key: "source", header: "Source", sortKey: "source", render: (r) => text(r.source) },
  { key: "branch", header: "Branch", sortKey: "branch", render: (r) => r.branch },
  { key: "registrationId", header: "Student ID", sortKey: "registrationId", render: (r) => <span className="font-mono text-xs">{r.registrationId}</span> },
];
const place: BatchColumn<BatchStudentRow>[] = [
  { key: "country", header: "Country", sortKey: "country", render: (r) => text(r.country) },
  { key: "college", header: "University/College", sortKey: "college", render: (r) => text(r.college) },
];
const batch = (header: string): BatchColumn<BatchStudentRow> => ({
  key: "batch", header, sortKey: "batch", render: (r) => (r.batchName ? batchLabel({ batchNo: r.batchNo, name: r.batchName }) : "—"),
});

export const applyColumns: BatchColumn<BatchStudentRow>[] = [
  ...people,
  { key: "fullName", header: "Student Name", sortKey: "fullName", render: (r) => <span className="font-medium">{r.fullName}</span> },
  { key: "fatherName", header: "Father Name", sortKey: "fatherName", render: (r) => text(r.fatherName) },
  { key: "phone", header: "Mobile No", render: (r) => r.phone },
  ...place,
  batch("Batch Name"),
  { key: "assignedAt", header: "Assigned Date", sortKey: "assignedAt", className: "whitespace-nowrap", render: (r) => momentDay(r.assignedAt) },
  { key: "status", header: "Status", sortKey: "status", render: (r) => <Badge tone={r.batchId ? "emerald" : "amber"}>{r.batchId ? "Assigned" : "Not Assigned"}</Badge> },
];

const travelBadge = (done: boolean, doneLabel: string) => <Badge tone={done ? "emerald" : "amber"}>{done ? doneLabel : "Pending"}</Badge>;

function TravelDetails({ studentId, kind, detail, hasFile }: {
  studentId: string;
  kind: "invitation" | "visa" | "ticket";
  detail: string;
  hasFile: boolean;
}) {
  const toast = useToast();
  return (
    <>
      <p>{detail}</p>
      {hasFile && (
        <button
          type="button"
          onClick={() => void openBlob(batchesApi.studentFilePath(studentId, kind)).catch((error) => toast.error("Could not open the file", errorText(error)))}
          className="flex items-center gap-1 font-medium text-brand hover:underline"
        >
          <FileText className="h-3 w-3" /> View file
        </button>
      )}
    </>
  );
}

const visaText = (r: BatchStudentRow) => r.visa?.text ?? (r.visaReceived ? "Entry: not set" : "Entry: —");

/** The visa of the batch's college, and why it stops the student from joining. */
export const eligibleVisaColumn: BatchColumn<BatchStudentRow> = {
  key: "visa",
  header: "Visa",
  className: "min-w-[220px]",
  render: (r) => (
    <>
      <p>{r.visaReceived ? visaText(r) : "Pending"}</p>
      {r.blockedReason && <p className="mt-0.5 text-xs text-rose-600">{r.blockedReason}</p>}
    </>
  ),
};

/** Batch Assign List and Batch Final List. `luggageButton` is drawn next to the name of each student who can fly. */
export const travelColumns = (luggageButton?: (row: BatchStudentRow) => React.ReactNode): BatchColumn<BatchStudentRow>[] => [
  ...people,
  {
    key: "fullName",
    header: "Student Name",
    sortKey: "fullName",
    exportKeys: ["fullName", "fatherName", "phone", "luggage"],
    render: (r) => (
      <div className="flex items-center gap-2">
        <span className="font-medium">{r.fullName}</span>
        {r.luggageAddedAt ? <Badge tone="emerald">Luggage Added</Badge> : r.canAddLuggage && luggageButton?.(r)}
      </div>
    ),
    details: (r) => (
      <>
        <p>Father: {text(r.fatherName)}</p>
        <p>{text(r.phone)}</p>
      </>
    ),
  },
  ...place,
  batch("Batch"),
  {
    key: "invitation",
    header: "Invitation",
    sortKey: "invitation",
    render: (r) => travelBadge(r.invitationReceived, "Received"),
    details: (r) => <TravelDetails studentId={r.studentId} kind="invitation" detail={`May enter from: ${calendarDay(r.entryDate)}`} hasFile={r.hasInvitationFile} />,
  },
  {
    key: "visa",
    header: "Visa",
    sortKey: "visa",
    render: (r) => travelBadge(r.visaReceived, "Received"),
    details: (r) => (
      <>
        <TravelDetails studentId={r.studentId} kind="visa" detail={visaText(r)} hasFile={r.hasVisaFile} />
        {r.visa && !r.visa.flownOn && (r.visa.canFly
          ? <p>Fly by: {calendarDay(r.visa.flyBy)}</p>
          : <p className="text-rose-600">Cannot fly now. Reapply for the visa.</p>)}
      </>
    ),
  },
  {
    key: "ticket",
    header: "Flight Ticket",
    sortKey: "ticket",
    render: (r) => travelBadge(r.ticketCompleted, "Completed"),
    details: (r) => <TravelDetails studentId={r.studentId} kind="ticket" detail={`Fly date: ${momentDay(r.flyDate)}`} hasFile={r.hasTicketFile} />,
  },
];
