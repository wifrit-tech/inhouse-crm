"use client";

import React, { useCallback, useState } from "react";
import Link from "next/link";
import { useParams, usePathname, useRouter } from "next/navigation";
import { ArrowLeft, Check, Download, Eye, X } from "lucide-react";
import { LEVEL_STATUS_LABELS, type VerificationLevel } from "@crm/shared/document-steps";
import { PageHeader } from "@/components/layout/PageHeader";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { DataTable } from "@/components/ui/DataTable";
import { BatchTableToolbar, type BatchColumn } from "@/features/batches/BatchTableToolbar";
import { text } from "@/features/consultancy/columns";
import { cn } from "@/lib/cn";
import { reviewedText, StudentLevelBadge, useLevel } from "./LevelList";
import { cameFromList } from "./list-return";
import { LoadError } from "./LoadError";
import { documentsBase } from "./nav";
import { ReviewModal, type Review } from "./ReviewModal";
import { dateTime, documentsApi, LEVEL_TONE, type LevelDocument, type LevelStudentDocuments } from "./types";
import { useDocumentData } from "./useDocumentData";
import { useFileActions } from "./useFileActions";
import { VerificationBadge } from "./VerificationBadge";

const by = (name: string | null, at: string | null) =>
  at ? <span className="block whitespace-nowrap">{name ?? "Not recorded"}<span className="block text-xs text-ink-muted">{dateTime(at)}</span></span> : "—";

const columnsFor = (level: VerificationLevel, base: string): BatchColumn<LevelDocument>[] => [
  { key: "#", header: "#", fixed: true, render: (_row, i) => i + 1 },
  { key: "uploadedAt", header: "Uploaded", className: "whitespace-nowrap", render: (r) => dateTime(r.uploadedAt) },
  { key: "registrationId", header: "Student ID", className: "whitespace-nowrap", render: (r) => <span className="font-mono text-xs">{r.registrationId}</span> },
  { key: "fullName", header: "Student Name", render: (r) => <Link href={`${base}/students/${encodeURIComponent(r.studentId)}`} className="font-medium text-brand hover:underline">{r.fullName}</Link> },
  { key: "course", header: "Course", render: (r) => text(r.course) },
  { key: "batch", header: "Batch", render: (r) => text(r.batch) },
  { key: "branch", header: "Branch", render: (r) => r.branch },
  { key: "counsellor", header: "Counsellor", render: (r) => text(r.counsellor) },
  {
    key: "document",
    header: "Document",
    render: (r) => <span className="block min-w-36 font-medium">{r.document}{r.version > 1 && <span className="ml-1.5 text-xs font-normal text-ink-muted">Version {r.version}</span>}</span>,
  },
  { key: "status", header: "Status", render: (r) => <Badge tone={LEVEL_TONE[r.status]}>{LEVEL_STATUS_LABELS[r.status]}</Badge> },
  // In Verification 2 this would repeat the status.
  ...(level === 1 ? [{ key: "verification", header: "Now", render: (r: LevelDocument) => <VerificationBadge status={r.verification} /> }] : []),
  { key: "firstBy", header: "Verification 1 By", render: (r) => by(r.firstBy, r.firstAt) },
  ...(level === 2 ? [{ key: "secondBy", header: "Verification 2 By", render: (r: LevelDocument) => by(r.secondBy, r.secondAt) }] : []),
  { key: "reason", header: "Reason", render: (r) => <span className="block max-w-56 whitespace-pre-wrap break-words">{text(r.reason)}</span> },
];

/** View All: the documents of one student in one level, with Preview, Approve and Reject. */
function StudentLevelDocuments({ level, studentId }: { level: VerificationLevel; studentId: string }) {
  const router = useRouter(), base = documentsBase(usePathname());
  const fetchStudent = useCallback(() => documentsApi.levelStudent(level, studentId), [level, studentId]);
  const { data, error, loading, reload } = useDocumentData<LevelStudentDocuments>(fetchStudent);
  const [hidden, setHidden] = useState(["firstBy", "secondBy", "reason", "counsellor"]);
  const [review, setReview] = useState<Review | null>(null);
  const files = useFileActions();
  /** After a refresh or a pasted link there is no list to return to. */
  const goBack = () => (cameFromList() ? router.back() : router.push(`${base}/verification/${level}`));

  const columns: BatchColumn<LevelDocument>[] = [
    ...columnsFor(level, base),
    {
      key: "actions",
      header: "Actions",
      fixed: true,
      render: (r) => {
        const action = r.canPreview ? "view" : "download", decide = (decision: Review["decision"]) => setReview({ level, decision, documentId: r.documentId, name: r.document, student: r.fullName });
        return (
          <div className="flex items-center gap-1.5">
            <Button
              size="sm"
              variant="secondary"
              icon={r.canPreview ? <Eye className="h-3.5 w-3.5" /> : <Download className="h-3.5 w-3.5" />}
              loading={files.busy === `${action}:${r.documentId}`}
              disabled={Boolean(files.busy)}
              aria-label={`${r.canPreview ? "Preview" : "Download"} ${r.document}`}
              onClick={() => void files.open(r, action)}
            >
              {r.canPreview ? "Preview" : "Download"}
            </Button>
            {r.status === "PENDING" && (
              <>
                <Button size="sm" variant="soft" icon={<Check className="h-3.5 w-3.5" />} aria-label={`Approve ${r.document}`} onClick={() => decide("APPROVED")}>Approve</Button>
                <Button size="sm" variant="danger" icon={<X className="h-3.5 w-3.5" />} aria-label={`Reject ${r.document}`} onClick={() => decide("REJECTED")}>Reject</Button>
              </>
            )}
          </div>
        );
      },
    },
  ];

  return (
    <>
      <Button size="sm" variant="secondary" className="mb-3" icon={<ArrowLeft className="h-3.5 w-3.5" />} onClick={goBack}>Back</Button>
      <PageHeader title={`Document Verification ${level}`} subtitle={data ? `${data.student.fullName} · ${data.student.registrationId}` : undefined} />
      {error && <LoadError message={error} onRetry={() => void reload()} />}
      {(data || !error) && (
        <>
          {data?.summary && (
            <div className="mb-3 flex flex-wrap items-start gap-3">
              <StudentLevelBadge student={data.summary} />
              <span className="text-sm text-ink-secondary">{reviewedText(data.summary)}</span>
            </div>
          )}
          <BatchTableToolbar columns={columns} hidden={hidden} onHidden={setHidden} conditions={{}} total={data?.documents.length ?? 0} canExport={false} />
          <DataTable
            columns={columns.filter(({ key }) => !hidden.includes(key)).map((column) => ({ ...column, className: cn("px-2.5", column.className) }))}
            rows={data?.documents ?? []}
            rowKey={({ documentId }) => documentId}
            loading={loading && !data}
            emptyTitle="No documents to show"
            emptyDescription={`None of this student's documents is in Verification ${level} now.`}
          />
        </>
      )}
      {review && <ReviewModal review={review} onClose={() => setReview(null)} onSaved={() => void reload()} />}
    </>
  );
}

/** The level and the student in the address. */
export function StudentLevelPage() {
  const level = useLevel(), { studentId } = useParams<{ studentId: string }>();
  return <StudentLevelDocuments key={`${level}:${studentId}`} level={level} studentId={studentId} />;
}
