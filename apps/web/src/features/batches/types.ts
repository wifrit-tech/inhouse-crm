import type { BatchQuery } from "@/lib/api";
import type { BatchRecord, VisaCountdown } from "@/lib/types";

export type StudentListName = "apply" | "assigned" | "final";

export interface BatchStudentRow {
  studentId: string;
  leadId: string | null;
  counsellor: string | null;
  source: string | null;
  branch: string;
  registrationId: string;
  fullName: string;
  fatherName: string | null;
  phone: string;
  country: string | null;
  college: string | null;
  /** Colleges the student has an active application to. */
  collegeIds: string[];
  batchId: string | null;
  batchNo: string | null;
  batchName: string | null;
  assignedAt: string | null;
  invitationReceived: boolean;
  entryDate: string | null;
  hasInvitationFile: boolean;
  visaReceived: boolean;
  /** Null until the visa is received and has its entry date. */
  visa: VisaCountdown | null;
  hasVisaFile: boolean;
  ticketCompleted: boolean;
  flyDate: string | null;
  hasTicketFile: boolean;
  luggageAddedAt: string | null;
  canAddLuggage: boolean;
  /** Add Students only: why the visa does not allow this student to join the batch. */
  blockedReason: string | null;
}

export type BatchOption = Pick<BatchRecord, "id" | "batchNo" | "name" | "collegeId" | "departureDate" | "capacity" | "studentCount">;
export interface NamedOption { id: string; name: string }
export interface BatchReference {
  colleges: Array<NamedOption & { country: string; isActive: boolean }>;
  batches: BatchOption[];
  branches: NamedOption[];
  counsellors: NamedOption[];
  managers: NamedOption[];
  /** Filled for an Organization Admin only. */
  employees: Array<NamedOption & { role: string }>;
}
export const EMPTY_REFERENCE: BatchReference = { colleges: [], batches: [], branches: [], counsellors: [], managers: [], employees: [] };

export interface BatchSummary { totalBatches: number; fly: number; notFly: number; assignedStudents: number; finalStudents: number }

export const EMPTY_FILTERS = {
  search: "",
  batchIds: [] as string[],
  collegeIds: [] as string[],
  countries: [] as string[],
  branchIds: [] as string[],
  counsellorIds: [] as string[],
  managerIds: [] as string[],
  sourceTypes: [] as string[],
  batchDateFrom: "",
  batchDateTo: "",
  flyDateFrom: "",
  flyDateTo: "",
  assignedFrom: "",
  assignedTo: "",
  flyStatus: "",
  assignment: "",
  invitation: "",
  visa: "",
  ticket: "",
  withStudents: "",
};
export type FilterValues = typeof EMPTY_FILTERS;

/** Choosing both source types is the same as choosing none. */
export const filterQuery = ({ sourceTypes, ...values }: FilterValues): BatchQuery => ({
  ...Object.fromEntries(
    Object.entries(values)
      .map(([key, value]) => [key, Array.isArray(value) ? value.join(",") : value.trim()] as const)
      .filter(([, value]) => value),
  ),
  ...(sourceTypes.length === 1 ? { sourceTypes: sourceTypes[0] } : {}),
});

export const batchLabel = (batch: { batchNo: string | null; name: string }) => (batch.batchNo ? `${batch.batchNo} - ${batch.name}` : batch.name);
/** Leads have no short number, so the end of the internal ID is shown. The full ID is in the tooltip. */
export const shortLeadId = (id: string) => id.slice(-8).toUpperCase();

/** Calendar dates have no time zone, so the stored day is shown as it is. */
export const calendarDay = (value: string | null | undefined) => (value ? value.slice(0, 10).split("-").reverse().join("-") : "—");
/** Moments, such as a departure, are shown on their day in India. The exports do the same. */
export const momentDay = (value: string | null | undefined) =>
  value
    ? new Intl.DateTimeFormat("en-GB", { day: "2-digit", month: "2-digit", year: "numeric", timeZone: "Asia/Kolkata" }).format(new Date(value)).replaceAll("/", "-")
    : "—";

export const errorText = (error: unknown) => (error instanceof Error ? error.message : "Please try again.");
