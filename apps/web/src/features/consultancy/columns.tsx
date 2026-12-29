import React from "react";
import type { BatchColumn } from "@/features/batches/BatchTableToolbar";
import { momentDay, shortLeadId } from "@/features/batches/types";
import type { ConsultancyPerson } from "./types";

export const text = (value: string | null) => value || "—";

/** Columns that several Consultancy lists share. */
export const personColumns = {
  registeredAt: { key: "registeredAt", header: "Reg. Date", sortKey: "registeredAt", className: "whitespace-nowrap", render: (r) => momentDay(r.registeredAt) },
  leadId: { key: "leadId", header: "Lead ID", sortKey: "leadId", render: (r) => (r.leadId ? <span title={r.leadId} className="font-mono text-xs">{shortLeadId(r.leadId)}</span> : "—") },
  source: { key: "source", header: "Lead Source", sortKey: "source", render: (r) => text(r.source) },
  counsellor: { key: "counsellor", header: "Counsellor", sortKey: "counsellor", render: (r) => text(r.counsellor) },
  branch: { key: "branch", header: "Branch", sortKey: "branch", render: (r) => r.branch },
  registrationId: { key: "registrationId", header: "Student ID", sortKey: "registrationId", className: "whitespace-nowrap", render: (r) => <span className="font-mono text-xs">{r.registrationId}</span> },
  fullName: { key: "fullName", header: "Student Name", sortKey: "fullName", render: (r) => <span className="font-medium">{r.fullName}</span> },
  fatherName: { key: "fatherName", header: "Father Name", sortKey: "fatherName", render: (r) => text(r.fatherName) },
  phone: { key: "phone", header: "Mobile No", render: (r) => r.phone },
  country: { key: "country", header: "Country", sortKey: "country", render: (r) => text(r.country) },
} satisfies Record<string, BatchColumn<ConsultancyPerson>>;
