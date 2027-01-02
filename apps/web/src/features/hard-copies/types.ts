import type { HardCopyDocument, HardCopyRemoval } from "@crm/shared/hard-copies";
import type { ConsultancyPerson } from "@/features/consultancy/types";
import type { BatchQuery } from "@/lib/api";
import { apiRequest } from "@/lib/api-client";

export interface HardCopyRow extends ConsultancyPerson {
  college: string | null;
  cancelled: boolean;
  rack: string | null;
  /** False when the documents lie in the rack of a college the student no longer has. */
  rackMatches: boolean;
  /** The documents that are with us. */
  documents: Partial<Record<HardCopyDocument, { receivedOn: string; by: string | null }>>;
  received: number;
  lastReceivedOn: string | null;
  /** All mandatory documents went back to the student. */
  handoverComplete: boolean;
  /** The day of the last handover, when it was complete or no document is with us. */
  handedOverOn: string | null;
}
/** All students this person sees, without filters. */
export interface HardCopyStats {
  total: number;
  received: number;
  notReceived: number;
  /** Those in `notReceived` that show "Handed over on". */
  handedOver: number;
  cancelled: number;
}

export interface HardCopyStudent {
  student: { studentId: string; registrationId: string; fullName: string; fatherName: string | null; college: string | null; cancelled: boolean };
  /** False when the registration is cancelled. Documents can then only be returned. */
  canReceive: boolean;
  /** The colleges the student selected. */
  racks: Array<{ id: string; name: string }>;
  rack: { id: string; name: string; matches: boolean } | null;
  documents: Array<{
    document: HardCopyDocument;
    /** Why it cannot be received yet, such as "Passport Back: Pending V2". */
    blocked: string | null;
    received: { receivedOn: string; by: string; at: string } | null;
  }>;
  history: Array<{
    id: string;
    document: HardCopyDocument;
    receivedOn: string;
    receivedBy: string;
    removedAt: string;
    removedBy: string | null;
    removal: HardCopyRemoval;
    reason: string;
  }>;
}

export interface HardCopySummary {
  students: number;
  documents: Array<{ document: HardCopyDocument; received: number; notReceived: number }>;
}
type Named = Array<{ id: string; name: string }>;
export interface HardCopyReference { branches: Named; colleges: Named; racks: Named }

/** The filters besides search, branch and college. */
export const NO_PAPER_FILTERS = { rackIds: [] as string[], documents: [] as string[], from: "", to: "" };
export type PaperFilters = typeof NO_PAPER_FILTERS;
export const paperQuery = ({ rackIds, documents, from, to }: PaperFilters): BatchQuery => ({
  ...(rackIds.length ? { rackIds: rackIds.join(",") } : {}),
  ...(documents.length ? { documents: documents.join(",") } : {}),
  ...(from ? { from } : {}),
  ...(to ? { to } : {}),
});

const BASE = "/api/organization/hard-copies";
const student = (studentId: string) => `${BASE}/students/${encodeURIComponent(studentId)}`;
export const hardCopiesApi = {
  list: (query: BatchQuery) => apiRequest(BASE, { query }),
  stats: () => apiRequest(`${BASE}/stats`),
  summary: (query: BatchQuery) => apiRequest(`${BASE}/summary`, { query }),
  referenceData: () => apiRequest(`${BASE}/reference-data`),
  student: (studentId: string) => apiRequest(student(studentId)),
  receive: (studentId: string, body: { receivedOn?: string; rackCollegeId: string | null; documents: HardCopyDocument[] }) =>
    apiRequest(`${student(studentId)}/receive`, { method: "POST", body }),
  remove: (studentId: string, body: { document: HardCopyDocument; reason: string }) =>
    apiRequest(`${student(studentId)}/remove`, { method: "POST", body }),
  exportPath: (query: BatchQuery) => {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) if (value !== undefined && value !== "") params.set(key, String(value));
    return `${BASE}/export?${params}`;
  },
};
