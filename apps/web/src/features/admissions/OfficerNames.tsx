import type { AdmissionApplication } from "@/lib/types";

/** The assigned officer, or everyone who can work on the application until one is assigned. */
export function OfficerNames({ application }: { application: Pick<AdmissionApplication, "assignedTo" | "assignee" | "eligibleOfficers"> }) {
  const assigned = application.assignedTo?.name || application.assignee?.name;
  if (assigned) return <>{assigned}</>;
  const eligible = (application.eligibleOfficers || []).map(({ name }) => name);
  if (!eligible.length) return <span className="text-ink-muted">Unassigned</span>;
  return <span>{eligible.join(", ")} <span className="whitespace-nowrap text-xs text-ink-muted">(not assigned yet)</span></span>;
}
