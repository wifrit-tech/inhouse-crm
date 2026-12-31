import type { BatchQuery } from "@/lib/api";
import type { CollegeRecord } from "@/lib/types";

export type TranslationStatus = "PENDING" | "APPLIED" | "RECEIVED";
export type CollegeType = NonNullable<CollegeRecord["collegeType"]>;

export interface TranslationRow {
  applicationId: string;
  studentId: string;
  leadId: string | null;
  counsellor: string | null;
  source: string | null;
  branch: string;
  age: string | null;
  registrationId: string;
  fullName: string;
  fatherName: string | null;
  phone: string;
  country: string;
  college: string;
  collegeType: CollegeType | null;
  translator: string | null;
  status: TranslationStatus;
  appliedAt: string | null;
  receivedAt: string | null;
}

export interface TranslationDetail extends TranslationRow {
  remarks: string | null;
  documents: Array<{ id: string; fileName: string; version: number; createdAt: string; type: string | null; status: { code: string; label: string } | null }>;
  history: Array<{ id: string; action: string; metadata: { translator?: string; to?: string } | null; createdAt: string; actor: string | null }>;
}

interface Counts { eligible: number; pending: number; applied: number; received: number }
export interface TranslationSummary extends Counts {
  colleges: Array<Counts & { id: string; name: string; collegeType: CollegeType | null }>;
  translators: Array<{ id: string; name: string; applied: number; received: number; oldestAppliedAt: string | null }>;
  activity: Array<{ id: string; createdAt: string; actor: string | null; change: "APPLIED" | "RECEIVED" | "UNDONE"; student: { fullName: string; registrationId: string } | null }>;
}

interface NamedOption { id: string; name: string }
export interface TranslationReference {
  translators: Array<NamedOption & { isActive: boolean }>;
  branches: NamedOption[];
  colleges: Array<NamedOption & { country: string; collegeType: CollegeType | null }>;
  counsellors: NamedOption[];
}
export const EMPTY_REFERENCE: TranslationReference = { translators: [], branches: [], colleges: [], counsellors: [] };

export const EMPTY_FILTERS = {
  search: "",
  dateFrom: "",
  dateTo: "",
  sourceTypes: "",
  counsellorIds: [] as string[],
  branchIds: [] as string[],
  countries: [] as string[],
  collegeIds: [] as string[],
  collegeType: "",
  statuses: [] as string[],
  translatorIds: [] as string[],
};
export type TranslationFilterValues = typeof EMPTY_FILTERS;

export const filterQuery = (values: TranslationFilterValues): BatchQuery =>
  Object.fromEntries(
    Object.entries(values)
      .map(([key, value]) => [key, Array.isArray(value) ? value.join(",") : value.trim()] as const)
      .filter(([, value]) => value),
  );

const STATUSES: readonly string[] = ["PENDING", "APPLIED", "RECEIVED"];
export const filtersFromLink = (params: Record<string, string | string[] | undefined>): TranslationFilterValues => {
  const one = (name: string) => (typeof params[name] === "string" && params[name] ? [params[name] as string] : []);
  return { ...EMPTY_FILTERS, statuses: one("status").filter((status) => STATUSES.includes(status)), collegeIds: one("college"), translatorIds: one("translator") };
};
export const sendLink = (filters: { status?: TranslationStatus; college?: string; translator?: string } = {}) => {
  const params = new URLSearchParams(filters);
  return params.size ? `/translations/send?${params}` : "/translations/send";
};

export const STATUS_LABELS: Record<TranslationStatus, string> = { PENDING: "Pending Apply", APPLIED: "Applied", RECEIVED: "Received" };
export const STATUS_TONES = { PENDING: "amber", APPLIED: "emerald", RECEIVED: "sky" } as const;

/** Such as 16-12-2026 02:58 AM, in India time. The export does the same. */
export const momentText = (value: string | null) => {
  if (!value) return "";
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit", hour12: true, timeZone: "Asia/Kolkata" })
      .formatToParts(new Date(value)).map(({ type, value: text }) => [type, text]),
  );
  return `${parts.day}-${parts.month}-${parts.year} ${parts.hour}:${parts.minute} ${parts.dayPeriod}`;
};
