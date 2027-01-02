import type { HandoverRelation, HardCopyDocument } from "@crm/shared/hard-copies";
import type { BatchQuery } from "@/lib/api";
import { apiRequest } from "@/lib/api-client";

export interface HandoverStudent {
  student: { studentId: string; registrationId: string; fullName: string; fatherName: string | null; motherName: string | null; college: string | null; cancelled: boolean };
  rack: string | null;
  /** Only the documents that are with us now. */
  papers: Array<{ receiptId: string; document: HardCopyDocument; receivedOn: string; by: string }>;
}
export interface HandoverRow {
  handoverId: string;
  receiptNo: string;
  studentId: string;
  registrationId: string;
  studentName: string;
  branch: string;
  documents: HardCopyDocument[];
  handedOverOn: string;
  createdAt: string;
  staffName: string;
  parentName: string;
  parentRelation: HandoverRelation;
}
export interface SavedHandover { handoverId: string; receiptNo: string }
type Named = Array<{ id: string; name: string }>;
export interface HandoverReference { branches: Named; racks: Named }

/** All students this person sees, without filters. The days are those the numbers were counted for, in India. */
export interface HandoverStats {
  ready: number;
  /** Those in `ready` whose registration is cancelled. */
  cancelled: number;
  incomplete: number;
  handedOverToday: number;
  handedOverThisMonth: number;
  handedOverTotal: number;
  today: string;
  monthStart: string;
}

const BASE = "/api/organization/document-handovers";
const student = (studentId: string) => `${BASE}/students/${encodeURIComponent(studentId)}`;
export const handoverApi = {
  withUs: (query: BatchQuery) => apiRequest(BASE, { query }),
  stats: () => apiRequest(`${BASE}/stats`),
  history: (query: BatchQuery) => apiRequest(`${BASE}/history`, { query }),
  referenceData: () => apiRequest(`${BASE}/reference-data`),
  student: (studentId: string) => apiRequest(student(studentId)),
  give: (studentId: string, body: FormData) => apiRequest(student(studentId), { method: "POST", body }),
  receiptPath: (handoverId: string) => `${BASE}/${encodeURIComponent(handoverId)}/receipt`,
};
