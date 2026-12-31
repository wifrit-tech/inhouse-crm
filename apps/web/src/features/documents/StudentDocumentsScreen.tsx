"use client";

import React, { useCallback, useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { LEVEL_DOCUMENTS, OVERALL_STATUS_LABELS } from "@crm/shared/document-steps";
import { ArrowLeft, Check, Download, Eye, History, Loader2, UserRound, X } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Badge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { useToast } from "@/components/ui/ToastProvider";
import { errorText, momentDay } from "@/features/batches/types";
import { text } from "@/features/consultancy/columns";
import { apiBlob } from "@/lib/api-client";
import { HistoryModal } from "./HistoryModal";
import { cameFromList } from "./list-return";
import { LoadError } from "./LoadError";
import { documentsBase } from "./nav";
import { ReviewModal, type Review } from "./ReviewModal";
import { dateTime, documentsApi, OVERALL_TONE, type FileVersion, type StudentDocuments, type StudentFile } from "./types";
import { useDocumentData } from "./useDocumentData";
import { useFileActions } from "./useFileActions";
import { VerificationBadge } from "./VerificationBadge";

interface Row { key: string; name: string; file: StudentFile | null }

/** The photo is a private document like the others, so it is loaded only when somebody asks for it. */
function PhotoBox({ studentId, photo }: { studentId: string; photo: StudentFile | undefined }) {
  const toast = useToast();
  const [url, setUrl] = useState("");
  const [loading, setLoading] = useState(false);
  const photoId = photo?.id;
  useEffect(() => setUrl(""), [photoId]);
  useEffect(() => () => { if (url) URL.revokeObjectURL(url); }, [url]);

  const show = async () => {
    if (!photo) return;
    setLoading(true);
    try {
      setUrl((await apiBlob(documentsApi.viewPath(studentId, photo.id))).url);
    } catch (error) {
      toast.error("Could not open the photo", errorText(error));
    } finally {
      setLoading(false);
    }
  };
  return (
    <div className="flex h-32 w-28 shrink-0 flex-col items-center justify-center gap-2 overflow-hidden rounded-lg border border-borderline bg-subtle">
      {/* eslint-disable-next-line @next/next/no-img-element */}
      {url ? <img src={url} alt="Student" className="h-full w-full object-cover" /> : (
        <>
          <UserRound className="h-9 w-9 text-ink-muted" aria-hidden />
          {photo?.canPreview ? <Button size="sm" variant="ghost" loading={loading} onClick={() => void show()}>Show photo</Button> : <span className="text-xs text-ink-muted">No photo</span>}
        </>
      )}
    </div>
  );
}

/** File Verify: one student with every document, its history, and the decisions this person may make. */
export function StudentDocumentsScreen({ studentId }: { studentId: string }) {
  const router = useRouter(), base = documentsBase(usePathname());
  const fetchStudent = useCallback(() => documentsApi.student(studentId), [studentId]);
  const { data, error, loading, reload } = useDocumentData<StudentDocuments>(fetchStudent);
  const [review, setReview] = useState<Review | null>(null);
  const [historyOf, setHistoryOf] = useState<string | null>(null);
  const files = useFileActions();

  /** After a refresh or a pasted link there is no list to return to, so the first page of the module is opened. */
  const goBack = () => (cameFromList() ? router.back() : router.push(base));
  const open = (file: FileVersion, action: "view" | "download") => void files.open({ studentId, documentId: file.id, fileName: file.fileName }, action);
  const fileButton = (action: "view" | "download", label: string, Icon: typeof Eye) =>
    function FileButton({ file, name }: Row) {
      if (!file) return "—";
      const blocked = action === "view" && !file.canPreview;
      return (
        <Button
          size="sm"
          variant="secondary"
          icon={<Icon className="h-3.5 w-3.5" />}
          loading={files.busy === `${action}:${file.id}`}
          disabled={blocked || Boolean(files.busy)}
          title={blocked ? "This file type can only be downloaded" : undefined}
          aria-label={`${label} ${name}`}
          onClick={() => open(file, action)}
        >
          {label}
        </Button>
      );
    };
  const levels = data?.levels ?? [];

  const columns: Column<Row>[] = [
    { key: "#", header: "#", render: (_row, i) => i + 1 },
    { key: "name", header: "Document", render: ({ name, file }) => <div className="min-w-40"><p className="font-medium">{name}</p>{file && <p className="max-w-60 truncate text-xs text-ink-muted" title={file.fileName}>{file.fileName}</p>}</div> },
    { key: "uploadedAt", header: "Uploaded", className: "whitespace-nowrap", render: ({ file }) => dateTime(file?.uploadedAt ?? null) },
    {
      key: "status",
      header: "Status",
      render: ({ file }) => (
        <div>
          <VerificationBadge status={file?.verification ?? "NOT_UPLOADED"} />
          {file?.rejectReason && <p className="mt-1 max-w-64 whitespace-pre-wrap break-words text-xs text-rose-700">{file.rejectReason}</p>}
        </div>
      ),
    },
    { key: "view", header: "View", render: fileButton("view", "View", Eye) },
    { key: "download", header: "Download", render: fileButton("download", "Download", Download) },
    { key: "history", header: "History", render: ({ file, name }) => (file ? <Button size="sm" variant="ghost" icon={<History className="h-3.5 w-3.5" />} aria-label={`History of ${name}`} onClick={() => setHistoryOf(file.id)}>{file.older.length ? `${file.older.length + 1} versions` : "History"}</Button> : "—") },
    ...(levels.length
      ? [{
          key: "verify",
          header: "Verification",
          render: ({ file, name }: Row) => {
            const level = file && levels.find((item) => LEVEL_DOCUMENTS[item].PENDING.includes(file.verification));
            if (!file || !level) return "—";
            const decide = (decision: Review["decision"]) => setReview({ level, decision, documentId: file.id, name, student: data!.student.fullName });
            return (
              <div className="flex items-center gap-1.5">
                <span className="text-xs font-medium text-ink-secondary">V{level}</span>
                <Button size="sm" variant="soft" icon={<Check className="h-3.5 w-3.5" />} aria-label={`Approve ${name} in Verification ${level}`} onClick={() => decide("APPROVED")}>Approve</Button>
                <Button size="sm" variant="danger" icon={<X className="h-3.5 w-3.5" />} aria-label={`Reject ${name} in Verification ${level}`} onClick={() => decide("REJECTED")}>Reject</Button>
              </div>
            );
          },
        }]
      : []),
  ];

  const header = (
    <>
      <Button size="sm" variant="secondary" className="mb-3" icon={<ArrowLeft className="h-3.5 w-3.5" />} onClick={goBack}>Back</Button>
      <PageHeader title="File Verify" subtitle={data ? `${data.student.fullName} · ${data.student.registrationId}` : undefined} />
    </>
  );
  if (!data)
    return (
      <>
        {header}
        {loading || !error
          ? <p className="flex items-center justify-center gap-2 py-16 text-sm text-ink-secondary"><Loader2 className="h-4 w-4 animate-spin text-brand" /> Loading documents…</p>
          : <LoadError message={error} onRetry={() => void reload()} />}
      </>
    );

  const { student, overall, required, others } = data;
  const all = [...required.flatMap(({ document }) => document ?? []), ...others];
  const history = all.find(({ id }) => id === historyOf);
  const details = [
    ["Student Name", student.fullName], ["Father Name", student.fatherName], ["Student ID", student.registrationId], ["Mobile No", student.phone],
    ["Registration Date", momentDay(student.registeredAt)], ["Branch", student.branch], ["Counsellor", student.counsellor], ["Course", student.course], ["Country", student.country], ["College", student.college],
  ] as const;
  const tables = [
    { id: "required", title: "Required Documents", rows: required.map(({ typeId, name, document }): Row => ({ key: typeId, name, file: document })) },
    ...(others.length ? [{ id: "others", title: "Optional and Other Documents", rows: others.map((file): Row => ({ key: file.id, name: file.name, file })) }] : []),
  ];
  return (
    <>
      {header}
      {error && <LoadError message={error} onRetry={() => void reload()} />}
      <Card className="mb-5 flex flex-col-reverse gap-4 p-4 sm:flex-row sm:justify-between sm:p-5">
        <div className="flex-1">
          {overall && <p className="mb-3"><Badge tone={OVERALL_TONE[overall]}>{OVERALL_STATUS_LABELS[overall]}</Badge></p>}
          <dl className="grid grid-cols-2 gap-x-6 gap-y-3 lg:grid-cols-3">
            {details.map(([label, value]) => (
              <div key={label} className="min-w-0">
                <dt className="text-xs text-ink-muted">{label}</dt>
                <dd className="break-words text-sm font-medium text-ink">{text(value)}</dd>
              </div>
            ))}
          </dl>
        </div>
        <PhotoBox studentId={studentId} photo={all.find((file) => file.isPhoto)} />
      </Card>
      {tables.map(({ id, title, rows }) => (
        <section key={id} className="mb-6" aria-label={title}>
          <h2 className="mb-2 text-sm font-semibold text-ink">{title}</h2>
          <DataTable columns={columns} rows={rows} rowKey={({ key }) => key} emptyTitle="No documents to show" emptyDescription="Nothing here has reached your verification yet." />
        </section>
      ))}
      {review && <ReviewModal review={review} onClose={() => setReview(null)} onSaved={() => void reload()} />}
      {history && <HistoryModal file={history} busy={files.busy} onOpen={open} onClose={() => setHistoryOf(null)} />}
    </>
  );
}
