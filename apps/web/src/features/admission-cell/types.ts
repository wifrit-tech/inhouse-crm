import type { ConsultancyPerson } from "@/features/consultancy/types";
import type { BatchQuery } from "@/lib/api";
import { apiRequest } from "@/lib/api-client";
import type { FormOption } from "@/lib/types";

export type Choice = 1 | 2;

export interface AdmissionCellApplication extends ConsultancyPerson {
  applicationId: string;
  slug: string | null;
  appliedAt: string;
  college: string;
  /** The country of this college. */
  collegeCountry: string;
  /** The built-in code of the status, and the name of the chosen option. */
  status: string;
  statusLabel: string | null;
  examStatus: string;
  examStatusLabel: string | null;
  officer: string | null;
  /** The student's 1st choice, on the 2nd list only. */
  firstCollege: string | null;
  firstStatus: string | null;
  firstStatusLabel: string | null;
}

export interface AdmissionCellReference {
  colleges: Array<{ id: string; name: string; country: string }>;
  branches: Array<{ id: string; name: string }>;
  counsellors: Array<{ id: string; name: string }>;
  statuses: FormOption[];
}

const BASE = "/api/organization/admission-cell";
export const admissionCellApi = {
  referenceData: () => apiRequest(`${BASE}/reference-data`),
  applications: (choice: Choice, query: BatchQuery) => apiRequest(`${BASE}/applications`, { query: { ...query, choice } }),
};
