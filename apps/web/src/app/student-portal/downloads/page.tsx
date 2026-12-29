"use client";

import { useCallback, useState } from "react";
import { Download, FileText } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { useToast } from "@/components/ui/ToastProvider";
import { studentsApi } from "@/lib/api";
import { saveBlob, unwrapData } from "@/lib/api-client";
import type { StudentPortalData } from "@/lib/types";
import { useLiveData, type LiveRun } from "@/lib/useLiveData";

export default function DownloadsPage() {
  const [portal, setPortal] = useState<StudentPortalData | null>(null);
  const toast = useToast();
  useLiveData(useCallback(async (run: LiveRun) => {
    try {
      const data = unwrapData<StudentPortalData>(await studentsApi.portalMe());
      if (run.isCurrent()) setPortal(data);
    } catch { if (run.kind !== "background" && run.isCurrent()) toast.error("Could not load your downloads"); }
  }, [toast]));
  const files: Array<{ label: string; url: string }> = [];
  if (portal?.profile?.id) files.push({ label: "Registration Letter", url: "/api/student/me/registration-letter" });
  for (const preference of portal?.preferences || []) {
    const college = preference.college?.name || "College";
    if (preference.letterFileUrl) files.push({ label: `${college} Admission Letter`, url: `${preference.letterFileUrl}?download=1` });
    if (preference.invitationFileUrl) files.push({ label: `${college} Invitation`, url: `${preference.invitationFileUrl}?download=1` });
    if (preference.visaFileUrl) files.push({ label: `${college} Visa`, url: `${preference.visaFileUrl}?download=1` });
  }
  const ticket = portal?.profile?.flightTicket;
  if (ticket?.fileUrl) files.push({ label: "Flight Ticket", url: `${ticket.fileUrl}?download=1` });
  return <div className="space-y-5"><div><h2 className="text-2xl font-semibold text-ink">All Downloads List</h2><p className="mt-1 text-sm text-ink-secondary">Issued letters and travel documents are available here.</p></div>
    <div className="space-y-4">{files.length ? files.map((file) => <Card key={file.url} className="flex items-center justify-between gap-4 p-5"><div className="flex min-w-0 items-center gap-4"><span className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-brand-soft text-brand"><FileText className="h-6 w-6" /></span><div className="min-w-0"><h3 className="truncate font-semibold text-ink">Download the {file.label}</h3><p className="mt-1 text-sm text-ink-muted">Issued</p></div></div><Button icon={<Download className="h-4 w-4" />} onClick={() => void saveBlob(file.url, file.label)}>Download</Button></Card>) : <Card className="p-8 text-center text-sm text-ink-muted">No issued downloads are available yet.</Card>}</div>
  </div>;
}
