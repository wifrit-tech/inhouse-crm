"use client";

import React, { useCallback, useEffect, useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { DOCUMENT_STEPS } from "@crm/shared/document-steps";
import { ArrowLeft, Download, Eye, FileCheck2, Loader2, UserRound } from "lucide-react";
import { useAuth } from "@/components/AuthProvider";
import { PageHeader } from "@/components/layout/PageHeader";
import { Badge, statusTone } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { useToast } from "@/components/ui/ToastProvider";
import { errorText, momentDay } from "@/features/batches/types";
import { text } from "@/features/consultancy/columns";
import { apiBlob, openBlob, saveBlob } from "@/lib/api-client";
import { canUseDocuments } from "@/lib/nav-access";
import { cameFromList } from "./list-return";
import { LoadError } from "./LoadError";
import { documentsBase } from "./nav";
import { ReviewModal } from "./ReviewModal";
import { documentsApi, type StudentDocuments, type StudentFile } from "./types";
import { useDocumentData } from "./useDocumentData";

const when = new Intl.DateTimeFormat("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" });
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

export function StudentDocumentsScreen({ studentId }: { studentId: string }) {
  const from = useSearchParams().get("from");
  const auth = useAuth(), toast = useToast(), router = useRouter(), base = documentsBase(usePathname());
  const fromStep = DOCUMENT_STEPS.find(({ id }) => id === from)?.id;
  const fetchStudent = useCallback(() => documentsApi.student(studentId), [studentId]);
  const { data, error, loading, reload } = useDocumentData<StudentDocuments>(fetchStudent);
  const [reviewing, setReviewing] = useState<StudentFile | null>(null);
  const [busy, setBusy] = useState("");
  const canReview = canUseDocuments(auth, "documents:manage");

  /** After a refresh or a pasted link there is no list to return to, so the list in the address is opened. */
  const goBack = () => (cameFromList() ? router.back() : router.push(fromStep ? `${base}/steps/${fromStep}` : `${base}/students`));
  const open = async (file: StudentFile, action: "view" | "download") => {
    setBusy(`${action}:${file.id}`);
    try {
      if (action === "view") await openBlob(documentsApi.viewPath(studentId, file.id));
      else await saveBlob(documentsApi.downloadPath(studentId, file.id), file.fileName);
    } catch (failure) {
      toast.error("Could not open the file", errorText(failure));
    } finally {
      setBusy("");
    }
  };
  const fileButton = (action: "view" | "download", label: string, Icon: typeof Eye) =>
    function FileButton({ file, name }: Row) {
      if (!file) return "—";
      const blocked = action === "view" && !file.canPreview;
      return (
        <Button
          size="sm"
          variant="secondary"
          icon={<Icon className="h-3.5 w-3.5" />}
          loading={busy === `${action}:${file.id}`}
          disabled={blocked || Boolean(busy)}
          title={blocked ? "This file type can only be downloaded" : undefined}
          aria-label={`${label} ${name}`}
          onClick={() => void open(file, action)}
        >
          {label}
        </Button>
      );
    };

  const columns: Column<Row>[] = [
    { key: "#", header: "#", render: (_row, i) => i + 1 },
    { key: "name", header: "File Name", render: ({ name, file }) => <div className="min-w-40"><p className="font-medium">{name}</p>{file && <p className="max-w-60 truncate text-xs text-ink-muted" title={file.fileName}>{file.fileName}</p>}</div> },
    { key: "uploadedAt", header: "Date Time", className: "whitespace-nowrap", render: ({ file }) => (file ? when.format(new Date(file.uploadedAt)) : "—") },
    { key: "remarks", header: "Remarks", render: ({ file }) => <span className="block min-w-32 max-w-64 whitespace-pre-wrap break-words">{text(file?.remarks ?? null)}</span> },
    {
      key: "status",
      header: "Status",
      render: ({ file }) =>
        file ? (
          <div>
            <Badge tone={statusTone(file.status)}>{file.status?.label ?? "Uploaded"}</Badge>
            {file.reviewedBy && file.reviewedAt && <p className="mt-1 whitespace-nowrap text-xs text-ink-muted">{file.reviewedBy}, {when.format(new Date(file.reviewedAt))}</p>}
          </div>
        ) : <Badge>Not Uploaded</Badge>,
    },
    { key: "view", header: "View", render: fileButton("view", "View", Eye) },
    { key: "download", header: "Download", render: fileButton("download", "Download", Download) },
    ...(canReview
      ? [{
          key: "verify",
          header: "Verify",
          render: ({ file, name }: Row) => (file ? <Button size="sm" variant="soft" icon={<FileCheck2 className="h-3.5 w-3.5" />} aria-label={`Verify ${name}`} onClick={() => setReviewing(file)}>Verify</Button> : "—"),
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

  const { student, steps, others } = data;
  const details = [
    ["Student Name", student.fullName], ["Father Name", student.fatherName], ["Student ID", student.registrationId], ["Mobile No", student.phone],
    ["Registration Date", momentDay(student.registeredAt)], ["Branch", student.branch], ["Counsellor", student.counsellor], ["Country", student.country], ["College", student.college],
  ] as const;
  const tables = [
    ...steps.map(({ id, label, documents }) => ({ id, title: label, rows: documents.map(({ typeId, name, document }): Row => ({ key: typeId, name, file: document })) })),
    ...(others.length ? [{ id: "others", title: "Other Documents", rows: others.map((file): Row => ({ key: file.id, name: file.name, file })) }] : []),
  ];
  return (
    <>
      {header}
      {error && <LoadError message={error} onRetry={() => void reload()} />}
      <Card className="mb-5 flex flex-col-reverse gap-4 p-4 sm:flex-row sm:justify-between sm:p-5">
        <dl className="grid flex-1 grid-cols-2 gap-x-6 gap-y-3 lg:grid-cols-3">
          {details.map(([label, value]) => (
            <div key={label} className="min-w-0">
              <dt className="text-xs text-ink-muted">{label}</dt>
              <dd className="break-words text-sm font-medium text-ink">{text(value)}</dd>
            </div>
          ))}
        </dl>
        <PhotoBox studentId={studentId} photo={[...steps.flatMap(({ documents }) => documents.map(({ document }) => document)), ...others].find((file) => file?.isPhoto) ?? undefined} />
      </Card>
      {tables.map(({ id, title, rows }) => (
        <section key={id} className="mb-6" aria-label={title}>
          <h2 className="mb-2 text-sm font-semibold text-ink">{title}</h2>
          <DataTable columns={columns} rows={rows} rowKey={({ key }) => key} emptyTitle="No documents in this step" emptyDescription="The document types of this step are switched off." />
        </section>
      ))}
      {reviewing && <ReviewModal studentId={studentId} file={reviewing} onClose={() => setReviewing(null)} onSaved={() => void reload()} />}
    </>
  );
}
