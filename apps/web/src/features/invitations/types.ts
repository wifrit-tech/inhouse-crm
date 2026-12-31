export type InvitationStatus = "PENDING" | "REQUESTED" | "RECEIVED";

export interface InvitationRow {
  applicationId: string;
  studentId: string;
  registrationId: string;
  fullName: string;
  fatherName: string | null;
  phone: string;
  college: string;
  country: string;
  status: InvitationStatus;
  /** The college refused the last request. */
  rejected: boolean;
  statusAt: string | null;
  entryDate: string | null;
  expiryDate: string | null;
  hasFile: boolean;
}
interface Counts { eligible: number; pending: number; requested: number; received: number }
export interface InvitationSummary extends Counts {
  colleges: Array<Counts & { id: string; name: string; oldestRequestedAt: string | null }>;
  waiting: Array<Pick<InvitationRow, "applicationId" | "registrationId" | "fullName" | "college" | "statusAt">>;
  activity: Array<{ id: string; createdAt: string; actor: string; status: InvitationStatus; rejected: boolean; student: { fullName: string; registrationId: string } }>;
}

export const NO_FILTERS = { search: "", status: "", collegeId: "" };
/** The overview opens the list with these in the address. */
export const applyLink = (filters: { status?: InvitationStatus; college?: string } = {}) => {
  const params = new URLSearchParams(filters);
  return params.size ? `/invitations/apply?${params}` : "/invitations/apply";
};
export const filtersFromLink = ({ status, college }: Record<string, string | string[] | undefined>): typeof NO_FILTERS => ({
  ...NO_FILTERS,
  status: typeof status === "string" && status in STATUS_LABELS ? status : "",
  collegeId: typeof college === "string" ? college : "",
});

export const STATUS_LABELS: Record<InvitationStatus, string> = { PENDING: "Pending", REQUESTED: "Request Sent", RECEIVED: "Received" };
export const STATUS_TONES = { PENDING: "amber", REQUESTED: "indigo", RECEIVED: "emerald" } as const;

/** What is wrong with the dates, or null. The API has the same rule. Both are ISO days. */
export const datesProblem = (entryDate: string, expiryDate: string) =>
  !entryDate || !expiryDate ? "Enter both dates." : expiryDate <= entryDate ? "The expiry date must be after the entry date." : null;

const words = (text: string) => ` ${text.toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim()} `;

/**
 * Finds the student a file belongs to by its name: the student ID, or else every word of the student's name.
 * Returns null when nobody or more than one student fits, so that the user chooses.
 */
export const matchFile = <T extends { registrationId: string; fullName: string }>(fileName: string, students: T[]): T | null => {
  const name = words(fileName.replace(/\.[^.]+$/, ""));
  const byId = students.filter(({ registrationId }) => registrationId.trim() && name.includes(words(registrationId)));
  if (byId.length) return byId.length === 1 ? byId[0]! : null;
  const byName = students.filter(({ fullName }) => fullName.trim() && words(fullName).trim().split(" ").every((word) => name.includes(` ${word} `)));
  return byName.length === 1 ? byName[0]! : null;
};
