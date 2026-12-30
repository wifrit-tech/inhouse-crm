import type { DocumentProgress, DocumentProgressStatus } from "@crm/shared/document-steps";
import type { BadgeTone } from "@/components/ui/Badge";
import type { ConsultancyPerson } from "@/features/consultancy/types";
import type { BatchQuery } from "@/lib/api";
import { apiRequest } from "@/lib/api-client";

export interface DocumentStudent extends ConsultancyPerson {
  college: string | null;
  progress: DocumentProgress;
  status: DocumentProgressStatus;
}

export interface StudentFile {
  id: string;
  name: string;
  isPhoto: boolean;
  fileName: string;
  uploadedAt: string;
  remarks: string | null;
  status: { code: string; label: string } | null;
  reviewedAt: string | null;
  reviewedBy: string | null;
  /** The browser can show PDF, JPG and PNG files. Others can only be downloaded. */
  canPreview: boolean;
}

export interface StudentDocuments {
  student: {
    studentId: string;
    registrationId: string;
    fullName: string;
    fatherName: string | null;
    country: string | null;
    college: string | null;
    phone: string;
    registeredAt: string;
    branch: string;
    counsellor: string | null;
  };
  steps: Array<{ id: string; label: string; documents: Array<{ typeId: string; name: string; document: StudentFile | null }> }>;
  others: StudentFile[];
}

export interface StepCounts { students: number; completed: number; partial: number; notUploaded: number }
export interface StepReportRow { id: string | null; name: string | null; steps: Record<string, StepCounts> }
export interface DocumentReportData {
  students: number;
  documents: Array<{ typeId: string; name: string; step: string | null; uploaded: number; verified: number; rejected: number; missing: number }>;
}

export const PROGRESS_STATUS: Record<DocumentProgressStatus, { label: string; tone: BadgeTone }> = {
  COMPLETED: { label: "Completed", tone: "emerald" },
  PARTIAL: { label: "Partial", tone: "amber" },
  NOT_UPLOADED: { label: "Not Uploaded", tone: "slate" },
};

const BASE = "/api/organization/documents";
const filePath = (studentId: string, documentId: string) => `${BASE}/students/${studentId}/files/${documentId}`;
export const documentsApi = {
  referenceData: () => apiRequest(`${BASE}/reference-data`),
  students: (query: BatchQuery) => apiRequest(`${BASE}/students`, { query }),
  student: (studentId: string) => apiRequest(`${BASE}/students/${studentId}`),
  review: (studentId: string, documentId: string, body: { decision: "VERIFIED" | "REJECTED"; remarks?: string }) =>
    apiRequest(`${filePath(studentId, documentId)}/review`, { method: "PATCH", body }),
  stepReport: (query: BatchQuery) => apiRequest(`${BASE}/reports/steps`, { query }),
  documentReport: (query: BatchQuery) => apiRequest(`${BASE}/reports/documents`, { query }),
  /** For openBlob and saveBlob. */
  viewPath: filePath,
  downloadPath: (studentId: string, documentId: string) => `${filePath(studentId, documentId)}?download=1`,
  exportPath: (query: BatchQuery) => {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(query)) if (value !== undefined && value !== "") params.set(key, String(value));
    return `${BASE}/export/students?${params}`;
  },
};
