"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams, useRouter, useSearchParams } from "next/navigation";
import { ArrowLeft, Plane, UserRound } from "lucide-react";
import Link from "next/link";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { PageHeader } from "@/components/layout/PageHeader";
import { ApplicationDrawer } from "@/features/admissions/ApplicationDrawer";
import { admissionsApi } from "@/lib/api";
import { ApiError, openBlob, unwrapData } from "@/lib/api-client";
import { useToast } from "@/components/ui/ToastProvider";
import { applicationListReturn, rememberApplicationList } from "@/features/admissions/application-list-return";
import { formatDateTime } from "@/lib/cn";
import type { AdmissionPortalDetail } from "@/lib/types";
import { useLiveData, type LiveRun } from "@/lib/useLiveData";

type Target = { address: string; id: string; studentId: string };
const isGone = (error: unknown) => error instanceof ApiError && [403, 404].includes(error.status);

/** The address holds the application's readable name. Older links held a student ID and ?applicationId=. */
export default function AdmissionPortalStudentPage() {
  const params = useParams<{ studentId: string }>();
  const address = decodeURIComponent(params.studentId);
  const router = useRouter();
  const toast = useToast();
  const [target, setTarget] = useState<Target | null>(null);
  const [detail, setDetail] = useState<AdmissionPortalDetail | null>(null);
  const searchParams = useSearchParams();
  const oldApplicationId = searchParams.get("applicationId");
  const oldBackHref = searchParams.get("from");
  const [backHref, setBackHref] = useState("/admission-portal/applications");
  useEffect(() => {
    if (oldBackHref) rememberApplicationList(oldBackHref);
    setBackHref(applicationListReturn());
  }, [oldBackHref]);
  const [loading, setLoading] = useState(true);

  const load = useCallback(async (run: LiveRun) => {
    if (run.kind === "load") setLoading(true);
    let redirecting = false;
    try {
      let found = target?.address === address ? target : null;
      if (!found)
        try {
          const { id, studentId } = unwrapData<{ id: string; studentId: string }>(await admissionsApi.applicationBySlug(address));
          found = { address, id, studentId };
        } catch (error) {
          if (!isGone(error)) throw error;
        }
      const data = unwrapData<AdmissionPortalDetail>(await admissionsApi.portalStudent(found?.studentId ?? address));
      if (!run.isCurrent()) return;
      if (!found) {
        // An older link. One without an application still opens when there is only one to choose from.
        const application = oldApplicationId
          ? data.applications.find(({ id }) => id === oldApplicationId)
          : data.applications.length === 1 ? data.applications[0] : undefined;
        if (application?.slug) {
          redirecting = true;
          router.replace(`/admission-portal/applications/${encodeURIComponent(application.slug)}`);
          return;
        }
        if (application) found = { address, id: application.id, studentId: address };
      }
      setTarget(found);
      setDetail(data);
    } catch (error) {
      // Keep what is on screen after a connection problem, but not after access has ended.
      if (run.isCurrent() && isGone(error)) setDetail(null);
    } finally {
      if (run.isCurrent() && !redirecting) setLoading(false);
    }
    // The lookup result is reused by later refreshes, and must not start a new load by itself.
  }, [address, oldApplicationId, router]); // eslint-disable-line react-hooks/exhaustive-deps

  const reload = useLiveData(load);

  const back = <Link href={backHref}><Button variant="secondary" icon={<ArrowLeft className="h-4 w-4" />}>Back</Button></Link>;
  const application = target?.address === address ? detail?.applications.find(({ id }) => id === target.id) : undefined;

  if (loading) return <><div className="mb-5">{back}</div><Card className="p-8 text-sm text-ink-muted">Loading assigned application…</Card></>;
  if (!detail || !application) return <><div className="mb-5">{back}</div><Card className="p-8 text-sm text-ink-muted">This application is not available. Go back to the list and choose View for a college.</Card></>;

  const studentName = detail.student.fullName || [detail.student.firstName, detail.student.lastName].filter(Boolean).join(" ") || "Student";

  return <>
    <PageHeader title={studentName} subtitle={detail.student.registrationId ? `Student ${detail.student.registrationId}` : "Student"} actions={back} />
    <div className="grid gap-4 xl:grid-cols-[1.2fr_1fr]">
      <Card className="p-5">
        <div className="mb-4 flex items-center gap-2"><UserRound className="h-4 w-4 text-brand" /><h2 className="text-sm font-semibold text-ink">Student Summary</h2></div>
        <div className="grid gap-4 sm:grid-cols-3">
          <div><p className="text-xs text-ink-muted">Name</p><p className="mt-1 text-sm font-medium text-ink">{studentName}</p></div>
          <div><p className="text-xs text-ink-muted">Registration ID</p><p className="mt-1 text-sm text-ink">{detail.student.registrationId || "—"}</p></div>
          <div><p className="text-xs text-ink-muted">Phone</p><p className="mt-1 text-sm text-ink">{detail.student.phone || "Not provided"}</p></div>
          <div><p className="text-xs text-ink-muted">Email</p><p className="mt-1 break-words text-sm text-ink">{detail.student.email || "Not provided"}</p></div>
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
        {detail.student.flightTicketUrl && <button type="button" className="mt-3 inline-block text-xs font-medium text-brand hover:underline" onClick={() => void openBlob(detail.student.flightTicketUrl!).catch((err) => toast.error("Preview failed", err instanceof Error ? err.message : "Please try again."))}>Preview flight ticket</button>}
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
