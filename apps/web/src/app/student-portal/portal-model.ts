import type { StudentPortalData } from "@/lib/types";

export type PortalStage = { label: string; status: "Completed" | "In progress" | "Pending" | "Not available"; detail: string };
const normalized = (value: unknown) => typeof value === "string" ? value.toUpperCase() : typeof value === "object" && value && "code" in value ? String((value as { code?: unknown }).code || "").toUpperCase() : "";
const display = (value: unknown) => typeof value === "string" ? value : typeof value === "object" && value && "label" in value ? String((value as { label?: unknown }).label || "Not available") : "Not available";
const complete = (value: unknown) => ["ISSUED", "COMPLETED", "APPROVED", "VERIFIED", "DONE", "RECEIVED", "DEPARTED"].includes(normalized(value));

export function portalStages(portal: StudentPortalData): PortalStage[] {
  const preference = portal.preferences?.[0];
  const invitation = preference?.invitationStatus;
  const visa = preference?.visaStatus;
  const payment = portal.payments?.find((item) => item.status === "VERIFIED");
  const ticket = portal.profile?.flightTicket;
  const batch = portal.profile?.batch;
  const steps: Array<{ label: string; source: unknown; detail: string; present: boolean; issued: boolean }> = [
    { label: "Invitation", source: invitation, detail: preference?.hasInvitationFile ? "Issued" : display(invitation), present: Boolean(invitation || preference?.hasInvitationFile), issued: Boolean(preference?.hasInvitationFile) },
    { label: "Visa", source: visa, detail: preference?.hasVisaFile ? "Issued" : display(visa), present: Boolean(visa || preference?.hasVisaFile), issued: Boolean(preference?.hasVisaFile) },
    { label: "Consultancy Fee", source: payment?.status ?? portal.payments?.[0]?.status, detail: payment ? "Verified" : portal.payments?.[0] ? String(portal.payments[0].status || "Pending") : "Not available", present: Boolean(portal.payments?.length), issued: false },
    { label: "Flight Ticket", source: ticket?.status, detail: ticket?.fileUrl ? "Issued" : display(ticket?.status), present: Boolean(ticket?.status || ticket?.fileUrl), issued: Boolean(ticket?.fileUrl) },
    { label: "Batch", source: batch?.status, detail: batch?.name ? `${batch.name} · ${display(batch.status)}` : "Not available", present: Boolean(batch), issued: false },
  ];
  let blocked = false;
  return steps.map((step) => {
    if (complete(step.source) || step.issued) return { label: step.label, status: "Completed", detail: step.detail };
    if (!step.present) return { label: step.label, status: "Not available", detail: step.detail };
    if (!blocked && step.present) { blocked = true; return { label: step.label, status: "In progress", detail: step.detail }; }
    blocked = true;
    return { label: step.label, status: "Pending", detail: step.detail };
  });
}

export const statusText = display;
