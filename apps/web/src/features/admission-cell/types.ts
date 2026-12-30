import type { ConsultancyPerson } from "@/features/consultancy/types";
import type { BatchQuery } from "@/lib/api";
import { apiRequest } from "@/lib/api-client";

export type Choice = 1 | 2;

export interface AdmissionCellApplication extends ConsultancyPerson {
  applicationId: string;
  slug: string | null;
  appliedAt: string;
  college: string;
  /** The country of this college. */
  collegeCountry: string;
  status: string;
  examStatus: string;
  officer: string | null;
  /** The student's 1st choice, on the 2nd list only. */
  firstCollege: string | null;
  firstStatus: string | null;
}

export interface AdmissionCellReference {
  colleges: Array<{ id: string; name: string; country: string }>;
  branches: Array<{ id: string; name: string }>;
  counsellors: Array<{ id: string; name: string }>;
}

/** The same names as on the Applications page. */
export const APPLICATION_STATUSES = [
  { value: "CREATED", label: "Created" },
  { value: "DOCUMENTS_PENDING", label: "Documents Pending" },
  { value: "READY_FOR_SUBMISSION", label: "Ready for Submission" },
  { value: "APPLIED", label: "Applied" },
  { value: "UNDER_COLLEGE_REVIEW", label: "Under College Review" },
  { value: "ADMISSION_LETTER_RECEIVED", label: "Letter Received" },
  { value: "REJECTED", label: "Rejected" },
  { value: "ON_HOLD", label: "On Hold" },
];

const BASE = "/api/organization/admission-cell";
export const admissionCellApi = {
  referenceData: () => apiRequest(`${BASE}/reference-data`),
  applications: (choice: Choice, query: BatchQuery) => apiRequest(`${BASE}/applications`, { query: { ...query, choice } }),
};
