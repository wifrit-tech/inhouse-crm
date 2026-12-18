"use client";

import { useEffect, useState } from "react";
import Link from "next/link";
import { useParams } from "next/navigation";
import { workspaceApi } from "../../../../lib/crm-workspace";
import { StudentDocumentPreview } from "../../../../components/student-document-preview";

type DocumentItem = {
  id: string;
  fileName: string;
  version: number;
  rejectReason: string | null;
  docType: { label: string } | null;
  status: { label: string; code: string } | null;
};
type Detail = {
  id: string;
  fullName: string;
  registrationId: string;
  email: string | null;
  phone: string;
  course: string | null;
  createdAt: string;
  documents: DocumentItem[];
};
const ist = (value: string) =>
  new Intl.DateTimeFormat("en-IN", {
    timeZone: "Asia/Kolkata",
    dateStyle: "medium",
    timeStyle: "medium",
  }).format(new Date(value));
export default function StaffStudentDetailPage() {
  const params = useParams<{ id: string }>();
  const id = params.id;
  const [student, setStudent] = useState<Detail | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [preview, setPreview] = useState<{
    fileName: string;
    fileUrl: string;
  } | null>(null);
  useEffect(() => {
    let active = true;
    void workspaceApi
      .staffStudent(id)
      .then((r) => {
        if (active) setStudent(r.data as Detail);
      })
      .catch((e) => {
        if (active)
          setError(e instanceof Error ? e.message : "Could not load student.");
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [id]);
  if (loading)
    return (
      <main className="mx-auto max-w-5xl p-8" role="status">
        Loading student…
      </main>
    );
  if (error || !student)
    return (
      <main className="mx-auto max-w-5xl p-8">
        <Link className="text-teal-800 underline" href="/dashboard/students">
          Back to Students
        </Link>
        <p
          role="alert"
          className="mt-4 rounded-lg bg-rose-50 p-3 text-sm text-rose-800"
        >
          {error || "Student not found."}
        </p>
      </main>
    );
  return (
    <main className="mx-auto max-w-5xl p-4 md:p-8">
      <Link
        className="text-sm text-teal-800 underline"
        href="/dashboard/students"
      >
        ← Students
      </Link>
      <h1 className="mt-4 text-2xl font-semibold">{student.fullName}</h1>
      <dl className="mt-5 grid gap-4 rounded-xl border bg-white p-5 sm:grid-cols-2">
        <div>
          <dt className="text-xs text-slate-500">Student ID</dt>
          <dd>{student.registrationId}</dd>
        </div>
        <div>
          <dt className="text-xs text-slate-500">Phone</dt>
          <dd>{student.phone}</dd>
        </div>
        <div>
          <dt className="text-xs text-slate-500">Course</dt>
          <dd>{student.course || "—"}</dd>
        </div>
        <div>
          <dt className="text-xs text-slate-500">Registered</dt>
          <dd>{ist(student.createdAt)} IST</dd>
        </div>
        <div>
          <dt className="text-xs text-slate-500">Email</dt>
          <dd>{student.email || "—"}</dd>
        </div>
      </dl>
      <section className="mt-6 rounded-xl border bg-white p-5">
        <h2 className="text-lg font-semibold">Documents</h2>
        {student.documents.length === 0 ? (
          <p className="mt-3 text-sm text-slate-500">No documents available.</p>
        ) : (
          <ul className="mt-3 divide-y">
            {student.documents.map((doc) => (
              <li
                key={doc.id}
                className="flex items-center justify-between gap-3 py-3"
              >
                <span>
                  {doc.docType?.label ?? doc.fileName}{" "}
                  <span className="text-xs text-slate-500">
                    · {doc.status?.label ?? "Pending"} · version {doc.version}
                  </span>
                </span>
                <button
                  type="button"
                  className="text-sm text-teal-800 underline"
                  onClick={() =>
                    setPreview({
                      fileName: doc.fileName,
                      fileUrl: `/api/organization/students/${encodeURIComponent(student.id)}/documents/${encodeURIComponent(doc.id)}/file`,
                    })
                  }
                >
                  Open document
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>
      {preview && (
        <StudentDocumentPreview {...preview} onClose={() => setPreview(null)} />
      )}
    </main>
  );
}
