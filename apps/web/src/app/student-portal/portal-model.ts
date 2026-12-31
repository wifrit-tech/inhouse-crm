import { statusCodeOf, statusLabelOf } from "@/lib/cn";
import type { StudentPortalData, StudentPortalPreference } from "@/lib/types";

export type PortalStage = { label: string; status: "Completed" | "In progress" | "Pending" | "Rejected" | "Failed"; detail: string };
type Step = { label: string; detail: string; done: boolean; started: boolean; stopped?: "Rejected" | "Failed" | false };

const examDone = (code: string) => ["COMPLETED", "PASSED", "NOT_REQUIRED"].includes(code);

/** The steps that belong to one college. */
function collegeSteps(preference: StudentPortalPreference | undefined): Step[] {
  const status = statusCodeOf(preference?.status);
  const exam = statusCodeOf(preference?.examStatus);
  const invitation = statusCodeOf(preference?.invitationStatus);
  const visa = statusCodeOf(preference?.visaStatus);
  return [
    {
      label: "Application",
      detail: statusLabelOf(preference?.status) || (preference ? "Created" : "Not started"),
      done: Boolean(preference?.isSubmitted) && status !== "REJECTED",
      started: Boolean(preference),
      stopped: status === "REJECTED" && "Rejected",
    },
    { label: "Exam / Interview", detail: statusLabelOf(preference?.examStatus) || "Not scheduled", done: examDone(exam), started: Boolean(exam), stopped: exam === "FAILED" && "Failed" },
    { label: "Invitation", detail: preference?.hasInvitationFile ? "Issued" : statusLabelOf(preference?.invitationStatus) || "Not started", done: Boolean(preference?.hasInvitationFile) || invitation === "RECEIVED", started: Boolean(invitation), stopped: invitation === "REJECTED" && "Rejected" },
    { label: "Visa", detail: preference?.hasVisaFile ? "Issued" : statusLabelOf(preference?.visaStatus) || "Not started", done: Boolean(preference?.hasVisaFile) || visa === "RECEIVED", started: Boolean(visa), stopped: visa === "REJECTED" && "Rejected" },
  ];
}

/** With two colleges, follows the one that is furthest along and was not rejected. */
function leadingPreference(preferences: StudentPortalPreference[]) {
  const open = preferences.filter(({ status }) => statusCodeOf(status) !== "REJECTED");
  const score = (preference: StudentPortalPreference) => {
    const steps = collegeSteps(preference);
    return steps.filter(({ done }) => done).length * 10 + steps.filter(({ started }) => started).length;
  };
  // Sorting keeps the student's own order when two colleges are equally far.
  return [...(open.length ? open : preferences)].sort((a, b) => score(b) - score(a))[0];
}

/** The tracker, the status list and the progress percentage all use these seven steps, in this order. */
export function portalStages(portal: StudentPortalData): PortalStage[] {
  const fees = (portal.payments || []).filter(({ stage }) => stage === "REGISTRATION");
  const feePaid = Boolean(portal.registrationConfirmed);
  const partPaid = fees.some(({ status }) => status === "VERIFIED");
  const feePending = fees.some(({ status }) => status === "PENDING");
  const feeRejected = !feePaid && !partPaid && !feePending && fees.length > 0;
  const batch = portal.profile?.batch;
  const ticket = portal.profile?.flightTicket;
  const ticketCode = statusCodeOf(ticket?.status);
  const steps: Step[] = [
    { label: "Fees", detail: feePaid ? "Paid" : feePending ? "Being checked" : partPaid ? "Partly paid" : feeRejected ? "Rejected. Pay again" : "Not paid", done: feePaid, started: true, stopped: feeRejected && "Rejected" },
    ...collegeSteps(leadingPreference(portal.preferences || [])),
    { label: "Batch", detail: batch?.name || "Not assigned", done: Boolean(batch), started: false },
    { label: "Flight Ticket", detail: ticket?.fileUrl ? "Issued" : statusLabelOf(ticket?.status) || "Not booked", done: Boolean(ticket?.fileUrl) || ticketCode === "BOOKED", started: Boolean(ticketCode) },
  ];
  const current = steps.findIndex(({ done, stopped }) => !done && !stopped);
  return steps.map(({ label, detail, done, started, stopped }, index) => ({
    label,
    detail,
    status: done ? "Completed" : stopped ? stopped : started || index === current ? "In progress" : "Pending",
  }));
}
