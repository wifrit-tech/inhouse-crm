"use client";

import React from "react";
import { Modal } from "@/components/ui/Modal";
import { calendarDay, momentDay, shortLeadId } from "@/features/batches/types";
import { text } from "./columns";
import { rupees, type Receivable } from "./types";

/** Opened by the info icon beside the name. Shows what the table has no room for. */
export function StudentInfoModal({ student, onClose }: { student: Receivable; onClose: () => void }) {
  const groups: Array<[string, Array<[string, string]>]> = [
    ["Student", [
      ["Student ID", student.registrationId],
      ["Father's Name", text(student.fatherName)],
      ["Mobile No", student.phone],
      ["Registration Date", momentDay(student.registeredAt)],
      ["Lead ID", student.leadId ? shortLeadId(student.leadId) : "—"],
      ["Source", text(student.source)],
      ["Counsellor", text(student.counsellor)],
      ["Branch", student.branch],
      ["Country", text(student.country)],
      ["1st College", text(student.firstCollege)],
      ["2nd College", text(student.secondCollege)],
    ]],
    ["Fee", [
      ["Total Consultancy Fee", rupees(student.totalFee)],
      ["Registration Fee Received", rupees(student.registration)],
      // Both amounts have at most two decimals, so this cannot show a rounding error.
      ["Consultancy Fee Received", rupees((Number(student.paid) - Number(student.registration)).toFixed(2))],
      ["Concession", rupees(student.concession)],
      ["Dues", rupees(student.dues)],
      ["First Payment Date", calendarDay(student.firstPaymentOn)],
    ]],
  ];
  return (
    <Modal open title={student.fullName} subtitle={student.registrationId} onClose={onClose}>
      <div className="space-y-4">
        {groups.map(([title, items]) => (
          <section key={title}>
            <h3 className="mb-2 text-xs font-semibold uppercase tracking-wide text-ink-secondary">{title}</h3>
            <dl className="grid grid-cols-2 gap-3 rounded-lg bg-subtle p-3 text-sm sm:grid-cols-3">
              {items.map(([label, value]) => (
                <div key={label} className="min-w-0">
                  <dt className="text-xs text-ink-muted">{label}</dt>
                  <dd className="break-words font-medium text-ink">{value}</dd>
                </div>
              ))}
            </dl>
          </section>
        ))}
      </div>
    </Modal>
  );
}
