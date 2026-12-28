"use client";

import { useCallback, useState } from "react";
import { useParams, useSearchParams } from "next/navigation";
import { ArrowLeft, Plane, UserRound } from "lucide-react";
import Link from "next/link";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { PageHeader } from "@/components/layout/PageHeader";
import { ApplicationDrawer } from "@/features/admissions/ApplicationDrawer";
import { admissionsApi } from "@/lib/api";
import { unwrapData } from "@/lib/api-client";
import { formatDateTime } from "@/lib/cn";
import type { AdmissionPortalDetail } from "@/lib/types";
import { useLiveData, type LiveRun } from "@/lib/useLiveData";

/** Back target from the list; only addresses inside the Admission portal are accepted. */
const backTarget = (from: string | null) =>
  from && /^\/admission-portal(\/applications)?(\?|$)/.test(from) ? from : "/admission-portal/applications";

export default function AdmissionPortalStudentPage() {
  const params = useParams<{ studentId: string }>();
  const studentId = params.studentId;
  const [detail, setDetail] = useState<AdmissionPortalDetail | null>(null);
  const searchParams = useSearchParams();
  const applicationId = searchParams.get("applicationId");
  const backHref = backTarget(searchParams.get("from"));
  const [loading, setLoading] = useState(true);

  const load = useCallback(async (run: LiveRun) => {
    try {
      const data = unwrapData<AdmissionPortalDetail>(await admissionsApi.portalStudent(studentId));
      if (run.isCurrent()) setDetail(data);
    } catch {
      // Keep what is on screen; a failed first load shows the unavailable message.
    } finally {
      if (run.isCurrent()) setLoading(false);
    }
  }, [studentId]);

  const reload = useLiveData(load);

  const back = <Link href={backHref}><Button variant="secondary" icon={<ArrowLeft className="h-4 w-4" />}>Back</Button></Link>;
  // Links without an application still open when there is only one to choose from.
  const application = applicationId
    ? detail?.applications.find((item) => item.id === applicationId)
    : detail?.applications.length === 1 ? detail.applications[0] : undefined;

  if (loading) return <><div className="mb-5">{back}</div><Card className="p-8 text-sm text-ink-muted">Loading assigned application…</Card></>;
  if (!detail || !application) return <><div className="mb-5">{back}</div><Card className="p-8 text-sm text-ink-muted">This application is not available. Go back to the list and choose View for a college.</Card></>;

  const studentName = detail.student.fullName || [detail.student.firstName, detail.student.lastName].filter(Boolean).join(" ") || "Student";

  return <>
    <PageHeader title={studentName} subtitle={`Student ${detail.student.registrationId || detail.student.id}`} actions={back} />
    <div className="grid gap-4 xl:grid-cols-[1.2fr_1fr]">
      <Card className="p-5">
        <div className="mb-4 flex items-center gap-2"><UserRound className="h-4 w-4 text-brand" /><h2 className="text-sm font-semibold text-ink">Student Summary</h2></div>
        <div className="grid gap-4 sm:grid-cols-3">
          <div><p className="text-xs text-ink-muted">Name</p><p className="mt-1 text-sm font-medium text-ink">{studentName}</p></div>
          <div><p className="text-xs text-ink-muted">Registration ID</p><p className="mt-1 text-sm text-ink">{detail.student.registrationId || "—"}</p></div>
          <div><p className="text-xs text-ink-muted">Phone</p><p className="mt-1 text-sm text-ink">{detail.student.phone || "—"}</p></div>
          <div><p className="text-xs text-ink-muted">Email</p><p className="mt-1 text-sm text-ink">{detail.student.email || "—"}</p></div>
          <div><p className="text-xs text-ink-muted">Address</p><p className="mt-1 text-sm text-ink">{detail.student.address || "—"}</p></div>
        </div>
      </Card>
      <Card className="p-5">
        <div className="mb-4 flex items-center gap-2"><Plane className="h-4 w-4 text-brand" /><h2 className="text-sm font-semibold text-ink">Flight Ticket</h2></div>
        <div className="grid gap-3 sm:grid-cols-2 text-sm text-ink">
          <p>{detail.student.airline || "Airline not set"}</p><p>{detail.student.flightNumber || "Flight number not set"}</p>
          <p>{[detail.student.fromAirport, detail.student.toAirport].filter(Boolean).join(" → ") || "Route not set"}</p>
          <p>{detail.student.departureAt ? formatDateTime(detail.student.departureAt) : "Departure not set"}</p>
        </div>
        {detail.flightTicketLastUpdated && <p className="mt-3 text-xs text-ink-muted">Last updated{detail.flightTicketLastUpdated.by?.name ? ` by ${detail.flightTicketLastUpdated.by.name}` : ""} · {formatDateTime(detail.flightTicketLastUpdated.at)}</p>}
        {detail.student.flightTicketUrl && <a className="mt-3 inline-block text-xs font-medium text-brand hover:underline" href={detail.student.flightTicketUrl} target="_blank" rel="noreferrer">Preview flight ticket</a>}
      </Card>
    </div>

    <div className="mt-5">
      <ApplicationDrawer
        key={application.id}
        applicationId={application.id}
        admissionPortalMode
        sharedDocuments={detail.student.documents}
        onClose={() => undefined}
        onChanged={reload}
      />
    </div>
  </>;
}
