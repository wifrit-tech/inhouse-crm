import type { BatchQuery } from "@/lib/api";

export type ExamType = "WRITTEN" | "INTERVIEW";
export type ExamResult = "PENDING" | "PASSED" | "FAILED";
export type ExamStatus = "PENDING" | "SCHEDULED" | "PASSED" | "FAILED";

export interface ExamBatchRow {
  id: string;
  name: string;
  type: ExamType;
  examAt: string;
  meetingUrl: string | null;
  students: number;
  informed: number;
  passed: number;
  failed: number;
}
export interface ExamStudentRow {
  applicationId: string;
  registrationId: string;
  fullName: string;
  phone: string;
  email: string | null;
  college: string;
  status: ExamStatus;
  examBatchId: string | null;
  /** The student's place in that batch. */
  memberId: string | null;
  examName: string | null;
  examType: ExamType | null;
  examAt: string | null;
}
export interface ExamMember {
  id: string;
  applicationId: string;
  fullName: string;
  registrationId: string;
  phone: string;
  email: string | null;
  college: string;
  /** False after the registration was cancelled or the application withdrawn. */
  active: boolean;
  result: ExamResult;
  emailSentAt: string | null;
  whatsappOpenedAt: string | null;
  whatsappUrl: string | null;
}
export interface ExamBatchDetail {
  id: string;
  name: string;
  type: ExamType;
  examAt: string;
  meetingUrl: string | null;
  instructions: string | null;
  /** Why the details cannot be sent now. */
  sendBlocked: string | null;
  groupMessage: string | null;
  students: ExamMember[];
}
export interface ExamSummary { pending: number; scheduled: number; passed: number; failed: number }

export const TYPE_LABELS: Record<ExamType, string> = { WRITTEN: "Written", INTERVIEW: "Interview" };
export const TYPE_TONES = { WRITTEN: "indigo", INTERVIEW: "sky" } as const;
export const STATUS_LABELS: Record<ExamStatus, string> = { PENDING: "Exam Pending", SCHEDULED: "Scheduled", PASSED: "Passed", FAILED: "Failed" };
export const STATUS_TONES = { PENDING: "amber", SCHEDULED: "indigo", PASSED: "emerald", FAILED: "rose" } as const;

export const filterQuery = (values: Record<string, string>): BatchQuery =>
  Object.fromEntries(Object.entries(values).map(([key, value]) => [key, value.trim()]).filter(([, value]) => value));

/** The form works in India time, whatever the computer is set to. */
export const toExamAt = (date: string, time: string) => new Date(`${date}T${time}:00+05:30`).toISOString();
export const fromExamAt = (examAt: string) => {
  const india = new Date(new Date(examAt).getTime() + 330 * 60_000).toISOString();
  return { date: india.slice(0, 10), time: india.slice(11, 16) };
};
