import type { DocumentStatus, DocumentVerification, LevelStatus, LevelTab, OverallStatus, StudentLevelStatus, VerificationLevel } from "@crm/shared/document-steps";
import type { BadgeTone } from "@/components/ui/Badge";
import type { ConsultancyPerson } from "@/features/consultancy/types";
import type { BatchQuery } from "@/lib/api";
import { apiRequest } from "@/lib/api-client";

/** One student in the list or the report of a level. */
export interface LevelStudent {
  studentId: string;
  registrationId: string;
  fullName: string;
  course: string | null;
  batch: string | null;
  branch: string;
  counsellor: string | null;
  /** The oldest upload that is waiting. When nothing waits, the newest upload. */
  uploadedAt: string;
  total: number;
  reviewed: number;
  approved: number;
  status: StudentLevelStatus;
}
/** Numbers of students. Verification 1 has no AWAITING_V1. */
export type LevelCounts = Partial<Record<LevelTab | "ALL", number>>;
/** The View All page. */
export interface LevelStudentDocuments {
  student: { studentId: string; fullName: string; registrationId: string };
  /** Null when none of the student's documents is in this level now. */
  summary: LevelStudent | null;
  documents: LevelDocument[];
}

/** One document of a student in a level. */
export interface LevelDocument {
  documentId: string;
  studentId: string;
  registrationId: string;
  fullName: string;
  branch: string;
  counsellor: string | null;
  course: string | null;
  batch: string | null;
  document: string;
  fileName: string;
  version: number;
  uploadedAt: string;
  verification: DocumentVerification;
  status: LevelStatus;
  firstBy: string | null;
  firstAt: string | null;
  secondBy: string | null;
  secondAt: string | null;
  reason: string | null;
  /** The browser can show PDF, JPG and PNG files. Others can only be downloaded. */
  canPreview: boolean;
}

export interface DocumentStudent extends ConsultancyPerson {
  college: string | null;
  course: string | null;
  batch: string | null;
  /** By document type ID. */
  documents: Record<string, DocumentStatus>;
  overall: OverallStatus;
}

export interface FileEvent {
  id: string;
  action: "UPLOADED" | "APPROVED" | "REJECTED";
  level: VerificationLevel | null;
  remarks: string | null;
  at: string;
  by: string | null;
}
export interface FileVersion {
  id: string;
  name: string;
  isPhoto: boolean;
  fileName: string;
  version: number;
  uploadedAt: string;
  verification: DocumentVerification;
  rejectedLevel: VerificationLevel | null;
  rejectReason: string | null;
  canPreview: boolean;
  events: FileEvent[];
}
export interface StudentFile extends FileVersion { older: FileVersion[] }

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
    course: string | null;
  };
  /** Empty for somebody who sees only the documents of Verification 2. */
  overall: OverallStatus | null;
  /** The levels this user may decide. */
  levels: VerificationLevel[];
  required: Array<{ typeId: string; name: string; document: StudentFile | null }>;
  others: StudentFile[];
}

export interface TypeRow { typeId: string; name: string; required: boolean; counts: Record<DocumentStatus, number> }
export interface TypeReport { students: number; documents: TypeRow[] }
export interface DocumentType { id: string; label: string; required: boolean }
export interface DocumentReference {
  branches: Array<{ id: string; name: string }>;
  courses: string[];
  batches: Array<{ id: string; name: string }>;
  types: DocumentType[];
}

export const STATUS_TONE: Record<DocumentStatus, BadgeTone> = {
  NOT_UPLOADED: "slate", PENDING_V1: "amber", REJECTED_V1: "rose", PENDING_V2: "sky", REJECTED_V2: "rose", VERIFIED: "emerald",
};
export const LEVEL_TONE: Record<LevelStatus, BadgeTone> = { PENDING: "amber", APPROVED: "emerald", REJECTED: "rose" };
export const STUDENT_LEVEL_TONE: Record<StudentLevelStatus, BadgeTone> = { PENDING: "amber", PARTIAL: "sky", APPROVED: "emerald", REJECTED: "rose", AWAITING_V1: "indigo" };
export const OVERALL_TONE: Record<OverallStatus, BadgeTone> = { DONE: "emerald", SECOND_NOT_DONE: "sky", FIRST_NOT_DONE: "amber" };

const moment = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" });
export const dateTime = (value: string | null) => (value ? moment.format(new Date(value)) : "—");

const BASE = "/api/organization/documents";
const filePath = (studentId: string, documentId: string) => `${BASE}/students/${studentId}/files/${documentId}`;
const exportPath = (name: string) => (query: BatchQuery) => {
  const params = new URLSearchParams();
  for (const [key, value] of Object.entries(query)) if (value !== undefined && value !== "") params.set(key, String(value));
  return `${BASE}/export/${name}?${params}`;
};
export const documentsApi = {
  referenceData: () => apiRequest(`${BASE}/reference-data`),
  level: (level: VerificationLevel, query: BatchQuery) => apiRequest(`${BASE}/verification/${level}`, { query }),
  levelStudent: (level: VerificationLevel, studentId: string) => apiRequest(`${BASE}/verification/${level}/students/${encodeURIComponent(studentId)}`),
  levelReport: (level: VerificationLevel, query: BatchQuery) => apiRequest(`${BASE}/reports/verification/${level}`, { query }),
  decide: (level: VerificationLevel, documentId: string, body: { decision: "APPROVED" | "REJECTED"; remarks?: string }) =>
    apiRequest(`${BASE}/verification/${level}/${documentId}`, { method: "PATCH", body }),
  students: (query: BatchQuery) => apiRequest(`${BASE}/students`, { query }),
  student: (studentId: string) => apiRequest(`${BASE}/students/${studentId}`),
  typeReport: (query: BatchQuery) => apiRequest(`${BASE}/reports/documents`, { query }),
  /** For openBlob and saveBlob. */
  viewPath: filePath,
  downloadPath: (studentId: string, documentId: string) => `${filePath(studentId, documentId)}?download=1`,
  levelExportPath: (level: VerificationLevel) => exportPath(`verification-${level}`),
  studentExportPath: exportPath("students"),
  typeExportPath: exportPath("documents"),
};
