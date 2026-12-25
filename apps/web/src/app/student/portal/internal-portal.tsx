"use client";

import { useEffect, useMemo, useState } from "react";
import { api } from "../../../lib/api";
import {
  workspaceApi,
  WorkspaceError,
  type StudentPortalData,
} from "../../../lib/crm-workspace";
import { StudentDocumentPreview } from "../../../components/student-document-preview";
import { NotificationBell } from "../../../components/notification-bell";

type Section =
  | "Dashboard"
  | "My Details"
  | "File Upload"
  | "Downloads"
  | "Updates"
  | "Help Desk";
const card = "rounded-2xl border border-slate-200 bg-white p-5 shadow-sm";
const field =
  "mt-1 min-h-11 w-full rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm outline-none focus:border-teal-600 focus:ring-2 focus:ring-teal-100";
const primary =
  "inline-flex min-h-11 items-center justify-center rounded-lg bg-[#167c78] px-4 py-2 text-sm font-semibold text-white disabled:opacity-50";

export default function InternalStudentPortal({
  initial,
}: {
  initial: StudentPortalData;
}) {
  const [data, setData] = useState(initial);
  const [section, setSection] = useState<Section>("Dashboard");
  const [drawer, setDrawer] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [saving, setSaving] = useState(false);
  const [uploading, setUploading] = useState<string | null>(null);
  const [preview, setPreview] = useState<{
    fileName: string;
    fileUrl: string;
  } | null>(null);
  const [form, setForm] = useState<Record<string, string>>({});
  const [collegeIds, setCollegeIds] = useState<string[]>([]);
  const [countryIds, setCountryIds] = useState<string[]>([]);
  const [paymentAmount, setPaymentAmount] = useState("");

  useEffect(() => {
    const p = data.profile;
    setForm({
      firstName: p?.firstName ?? "",
      middleName: p?.middleName ?? "",
      lastName: p?.lastName ?? "",
      gender: p?.gender ?? "",
      dob: p?.dob?.slice(0, 10) ?? "",
      fatherName: p?.fatherName ?? "",
      fatherMobile: p?.fatherMobile ?? "",
      motherName: p?.motherName ?? "",
      motherMobile: p?.motherMobile ?? "",
      address: p?.address ?? "",
      district: p?.district ?? "",
      pinCode: p?.pinCode ?? "",
      stateId: p?.stateId ?? "",
      hsPassYear: p?.hsPassYear == null ? "" : String(p.hsPassYear),
      hsMarks: p?.hsMarks == null ? "" : String(p.hsMarks),
      neetScore: p?.neetScore == null ? "" : String(p.neetScore),
    });
    const saved = [...(data.preferences ?? [])].sort(
      (a, b) => a.preference - b.preference,
    );
    setCollegeIds(saved.map((x) => x.collegeId));
    setCountryIds(
      saved.map(
        (x) =>
          x.college?.countryId ??
          data.countries?.find(
            (c) => c.name.toLowerCase() === x.college?.country.toLowerCase(),
          )?.id ??
          "",
      ),
    );
    setPaymentAmount(String(data.payments?.find((item) => item.stage === "REGISTRATION")?.amount ?? ""));
  }, [data]);

  const firstPreference = useMemo(
    () => data.preferences?.find((x) => x.preference === 1),
    [data.preferences],
  );
  const admissionLetter = data.documents?.find(
    (d) => d.docType?.code === "ADMISSION_LETTER",
  );
  const photo = data.documents?.find(
    (d) => d.docType?.code === "PASSPORT_SIZE_PHOTO",
  );
  const photoType = data.documentTypes?.find(
    (type) => type.code === "PASSPORT_SIZE_PHOTO",
  );
  const profileName =
    [data.profile?.firstName, data.profile?.middleName, data.profile?.lastName]
      .filter(Boolean)
      .join(" ") ||
    data.profile?.fullName ||
    "Not added";
  const initials =
    profileName
      .split(/\s+/)
      .filter(Boolean)
      .slice(0, 2)
      .map((part) => part[0]?.toUpperCase())
      .join("") || "?";
  const secondPreference = data.preferences?.find(
    (item) => item.preference === 2,
  );
  const requiredDocuments =
    data.documentTypes?.filter((type) => type.isRequired) ?? [];
  const uploadedRequiredCount = requiredDocuments.filter((type) =>
    data.documents?.some((document) => document.docType?.code === type.code),
  ).length;
  const detailsComplete = Boolean(
    data.profile?.firstName &&
    data.profile?.lastName &&
    data.profile?.gender &&
    data.profile?.dob &&
    data.profile?.fatherName &&
    data.profile?.address &&
    data.profile?.district &&
    data.profile?.pinCode &&
    data.profile?.stateId &&
    data.profile?.declarationAcceptedAt &&
    firstPreference,
  );
  const refresh = async () => {
    const result = await workspaceApi.studentPortal();
    if (result.data) setData(result.data);
  };
  const update = (key: string, value: string) =>
    setForm((current) => ({ ...current, [key]: value }));
  const chooseCollege = (index: number, value: string) =>
    setCollegeIds((current) => {
      const next = [...current];
      next[index] = value;
      if (next[1 - index] === value) next[1 - index] = "";
      return next.slice(0, 2);
    });
  const chooseCountry = (index: number, value: string) => {
    setCountryIds((current) => {
      const next = [...current];
      next[index] = value;
      return next.slice(0, 2);
    });
    setCollegeIds((current) => {
      const next = [...current];
      next[index] = "";
      return next.slice(0, 2);
    });
  };

  async function saveProfile(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setError("");
    setNotice("");
    setFieldErrors({});
    setSaving(true);
    const formData = new FormData(event.currentTarget);
    if (!formData.has("declarationAccepted")) {
      setError("Accept the declaration to save your details.");
      setSaving(false);
      return;
    }
    const errors: Record<string, string> = {};
    const year = form.hsPassYear ?? "";
    const marks = form.hsMarks ?? "";
    const neet = form.neetScore ?? "";
    if (
      year &&
      (!/^\d{4}$/.test(year) ||
        Number(year) < 1990 ||
        Number(year) > new Date().getFullYear())
    )
      errors.hsPassYear = `Enter a 4-digit year from 1990 to ${new Date().getFullYear()}.`;
    if (
      marks &&
      (!/^(?:100(?:\.0{1,2})?|(?:0|[1-9]\d?)(?:\.\d{1,2})?)$/.test(marks) ||
        Number(marks) < 0 ||
        Number(marks) > 100)
    )
      errors.hsMarks =
        "Enter a percentage from 0 to 100 with up to 2 decimals.";
    if (neet && (!/^\d{1,3}$/.test(neet) || Number(neet) > 720))
      errors.neetScore = "Enter a whole number from 0 to 720.";
    if (collegeIds[0] && collegeIds[0] === collegeIds[1])
      errors["collegeIds.1"] = "First and second college choices must differ.";
    if (Object.keys(errors).length) {
      setFieldErrors(errors);
      setSaving(false);
      return;
    }
    try {
      await workspaceApi.saveStudentProfile({
        ...form,
        dob: form.dob,
        hsPassYear: form.hsPassYear || null,
        hsMarks: form.hsMarks || null,
        neetScore: form.neetScore || null,
        collegeIds: collegeIds
          .map((id, i) => ({ id, countryId: countryIds[i] }))
          .filter((x) => x.id && x.countryId)
          .map((x) => x.id),
        countryIds: collegeIds
          .map((id, i) => ({ id, countryId: countryIds[i] }))
          .filter((x) => x.id && x.countryId)
          .map((x) => x.countryId),
        declarationAccepted: true,
      });
      await refresh();
      setNotice("Your details were saved.");
    } catch (e) {
      if (e instanceof WorkspaceError && e.issues?.length) {
        const next: Record<string, string> = {};
        for (const issue of e.issues)
          if (issue.field && issue.message) next[issue.field] = issue.message;
        setFieldErrors(next);
      }
      setError(e instanceof Error ? e.message : "Could not save details.");
    } finally {
      setSaving(false);
    }
  }

  async function upload(docTypeId: string, file?: File) {
    if (!file) return;
    setError("");
    setNotice("");
    if (file.size > 200 * 1024) {
      setError("Please reduce the file to 200 KB or less and upload it again.");
      return;
    }
    const allowed = [".pdf", ".jpg", ".png", ".doc", ".docx"];
    if (
      !allowed.includes(
        file.name.slice(file.name.lastIndexOf(".")).toLowerCase(),
      )
    ) {
      setError("Upload a PDF, JPG, PNG, DOC, or DOCX file.");
      return;
    }
    setUploading(docTypeId);
    try {
      await workspaceApi.uploadStudentDocument(file, "UPLOAD", docTypeId);
      await refresh();
      setNotice("File uploaded.");
    } catch (e) {
      setError(e instanceof Error ? e.message : "Upload failed.");
    } finally {
      setUploading(null);
    }
  }

  async function logout() {
    try {
      await workspaceApi.logout();
    } finally {
      window.location.assign("/login");
    }
  }

  const nav = [
    "Dashboard",
    "My Details",
    "File Upload",
    "Downloads",
    "Updates",
    "Help Desk",
  ] as Section[];
  const content = () => {
    if (section === "Updates")
      return (
        <section className={`${card} mx-auto max-w-3xl`}>
          <h2 className="font-semibold">Updates</h2>
          <p className="mt-1 text-sm text-slate-500">
            Recent application, exam, invitation, visa, and letter changes.
          </p>
          <div className="mt-4 space-y-2">{data.preferences?.map((preference) => <div key={preference.id} className="rounded-lg bg-slate-50 p-3 text-sm"><p className="font-medium">{preference.college?.name ?? "College application"}</p><p>Application: {preference.status?.label ?? "Created"}</p>{preference.statusReason && <p className="mt-1 text-rose-700">{preference.statusReason}</p>}<p className="mt-1">Invitation: {preference.invitationStatus?.label ?? "Pending"} · Visa: {preference.visaStatus?.label ?? "Pending"}</p><div className="mt-1 flex gap-3">{preference.letterFileUrl && <a className="font-semibold text-teal-800" href={`${api}${preference.letterFileUrl}?download=1`} download>Admission file</a>}{preference.invitationFileUrl && <a className="font-semibold text-teal-800" href={`${api}${preference.invitationFileUrl}?download=1`} download>Invitation file</a>}{preference.visaFileUrl && <a className="font-semibold text-teal-800" href={`${api}${preference.visaFileUrl}?download=1`} download>Visa file</a>}</div></div>)}{data.profile?.flightTicket?.status && <div className="rounded-lg bg-slate-50 p-3 text-sm"><p className="font-medium">Flight ticket · {data.profile.flightTicket.status.label}</p><p>{data.profile.flightTicket.airline} {data.profile.flightTicket.flightNumber} · {data.profile.flightTicket.fromAirport} → {data.profile.flightTicket.toAirport}</p>{data.profile.flightTicket.fileUrl && <a className="mt-1 inline-block font-semibold text-teal-800" href={`${api}${data.profile.flightTicket.fileUrl}?download=1`} download>Download flight ticket</a>}</div>}</div>
          {(data.updates ?? []).length === 0 ? (
            <p className="mt-5 rounded-lg bg-slate-50 p-4 text-sm text-slate-500">
              No updates yet.
            </p>
          ) : (
            <ol className="mt-4 divide-y divide-slate-100">
              {data.updates?.map((update) => (
                <li key={update.id} className="py-4">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <p className="font-medium">{update.collegeName || update.event}</p>
                    <time className="text-xs text-slate-500">
                      {new Intl.DateTimeFormat("en-IN", {
                        dateStyle: "medium",
                        timeStyle: "short",
                      }).format(new Date(update.createdAt))}
                    </time>
                  </div>
                  <p className="mt-1 text-sm text-slate-600">
                    {update.message}
                  </p>
                </li>
              ))}
            </ol>
          )}
        </section>
      );
    if (section === "Dashboard")
      return (
        <div className="mx-auto max-w-2xl space-y-5">
          <section className={`${card} overflow-hidden p-0`}>
            <div className="border-b border-slate-100 bg-gradient-to-r from-teal-50 to-white px-5 py-6 text-center sm:px-8">
              <p className="text-xs font-semibold uppercase tracking-[.16em] text-teal-700">
                Student Profile
              </p>
              <div className="relative mx-auto mt-4 h-32 w-32 overflow-hidden rounded-2xl border-4 border-white bg-teal-50 shadow-sm sm:h-36 sm:w-36">
                <div className="grid h-full w-full place-items-center text-4xl font-semibold text-teal-800">
                  {initials}
                </div>
                {photo && (
                  <img
                    key={photo.id}
                    className="absolute inset-0 h-full w-full object-cover"
                    src={`${api}${photo.fileUrl}`}
                    alt="Student profile"
                    onError={(event) => {
                      event.currentTarget.style.display = "none";
                    }}
                  />
                )}
                <label
                  title="Upload or change photo"
                  className="absolute bottom-2 right-2 grid h-10 w-10 cursor-pointer place-items-center rounded-full bg-[#167c78] text-white shadow hover:bg-[#126b68]"
                >
                  <svg
                    aria-hidden="true"
                    viewBox="0 0 24 24"
                    className="h-5 w-5"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.8"
                  >
                    <path d="M4 8h3l1.5-2h7L17 8h3v11H4z" />
                    <circle cx="12" cy="13" r="3.2" />
                  </svg>
                  <input
                    className="sr-only"
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    disabled={!photoType || uploading === photoType.id}
                    onChange={(event) =>
                      void upload(photoType?.id ?? "", event.target.files?.[0])
                    }
                  />
                </label>
              </div>
              <h1 className="mt-4 break-words text-2xl font-semibold tracking-tight text-slate-900">
                {profileName}
              </h1>
              <p className="mt-1 text-sm text-slate-500">
                {uploading === photoType?.id
                  ? "Uploading photo…"
                  : photo
                    ? "Use the camera button to change your photo"
                    : "Add a profile photo with the camera button"}
              </p>
            </div>
            <div className="divide-y divide-slate-100 px-5 sm:px-8">
              {[
                ["?", "Student ID", data.profile?.registrationId],
                ["?", "Country", firstPreference?.college?.country],
                ["¦", "College", firstPreference?.college?.name],
                ["?", "Branch", data.profile?.branch?.branchName],
                ["?", "Counsellor", data.counsellor?.name],
              ].map(([icon, labelText, value]) => (
                <div
                  key={labelText}
                  className="grid grid-cols-[2rem_minmax(6.5rem,.7fr)_minmax(0,1.3fr)] items-start gap-3 py-4 text-sm sm:grid-cols-[2.5rem_9rem_minmax(0,1fr)]"
                >
                  <span
                    aria-hidden="true"
                    className="grid h-8 w-8 place-items-center rounded-lg bg-teal-50 text-lg text-teal-700"
                  >
                    {icon}
                  </span>
                  <span className="pt-1 text-slate-500">{labelText}</span>
                  <span className="min-w-0 break-words pt-1 font-medium text-slate-900">
                    {value || "Not added"}
                  </span>
                </div>
              ))}
              {secondPreference &&
                [
                  ["?", "2nd Country", secondPreference.college?.country],
                  ["¦", "2nd College", secondPreference.college?.name],
                ].map(([icon, labelText, value]) => (
                  <div
                    key={labelText}
                    className="grid grid-cols-[2rem_minmax(6.5rem,.7fr)_minmax(0,1.3fr)] items-start gap-3 py-4 text-sm sm:grid-cols-[2.5rem_9rem_minmax(0,1fr)]"
                  >
                    <span
                      aria-hidden="true"
                      className="grid h-8 w-8 place-items-center rounded-lg bg-slate-50 text-lg text-slate-600"
                    >
                      {icon}
                    </span>
                    <span className="pt-1 text-slate-500">{labelText}</span>
                    <span className="min-w-0 break-words pt-1 font-medium text-slate-900">
                      {value || "Not added"}
                    </span>
                  </div>
                ))}
              <div className="grid grid-cols-[2rem_minmax(6.5rem,.7fr)_minmax(0,1.3fr)] items-center gap-3 py-4 text-sm sm:grid-cols-[2.5rem_9rem_minmax(0,1fr)]">
                <span
                  aria-hidden="true"
                  className="grid h-8 w-8 place-items-center rounded-lg bg-teal-50 text-lg text-teal-700"
                >
                  ?
                </span>
                <span className="text-slate-500">Registration Letter</span>
                <a
                  className="inline-flex min-h-10 items-center gap-2 font-semibold text-teal-700 hover:text-teal-900"
                  href={`${api}/api/student/me/registration-letter`}
                >
                  <svg
                    aria-hidden="true"
                    viewBox="0 0 24 24"
                    className="h-5 w-5"
                    fill="none"
                    stroke="currentColor"
                    strokeWidth="1.8"
                  >
                    <path d="M12 3v12m0 0 4-4m-4 4-4-4M5 17v4h14v-4" />
                  </svg>
                  Download PDF
                </a>
              </div>
            </div>
          </section>
          <section className={`${card} space-y-4`}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-teal-700">
                  Step 1 - File Upload
                </p>
                <p className="mt-1 text-sm text-slate-600">
                  {uploadedRequiredCount} / {requiredDocuments.length} required
                  documents uploaded
                </p>
              </div>
              <button
                className={primary}
                onClick={() => setSection("File Upload")}
              >
                Open File Upload
              </button>
            </div>
            <div className="border-t border-slate-100 pt-4">
              <div className="flex flex-wrap items-center justify-between gap-3">
                <div>
                  <p className="text-xs font-semibold uppercase tracking-wide text-teal-700">
                    Step 2 - My Details
                  </p>
                  <p
                    className={`mt-1 text-sm font-semibold ${detailsComplete ? "text-emerald-700" : "text-amber-700"}`}
                  >
                    {detailsComplete ? "Complete" : "Pending"}
                  </p>
                </div>
                <button
                  className="inline-flex min-h-10 items-center justify-center rounded-lg border border-slate-300 bg-white px-4 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-50"
                  onClick={() => setSection("My Details")}
                >
                  Open My Details
                </button>
              </div>
            </div>
          </section>
        </div>
      );
    if (section === "My Details")
      return (
        <form onSubmit={saveProfile} className="space-y-5">
          <section className={card}>
            <h2 className="font-semibold">Personal</h2>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              {[
                ["firstName", "First name *"],
                ["middleName", "Middle name"],
                ["lastName", "Last name *"],
              ].map(([k, l]) => (
                <label key={k} className="text-sm">
                  {l}
                  <input
                    required={k !== "middleName"}
                    className={field}
                    value={form[k] ?? ""}
                    onChange={(e) => update(k, e.target.value)}
                  />
                </label>
              ))}
              <label className="text-sm">
                Mobile *
                <input
                  className={field}
                  value={data.profile?.phone ?? ""}
                  readOnly
                />
              </label>
              <label className="text-sm">
                Email *
                <input
                  className={field}
                  value={data.profile?.email ?? ""}
                  readOnly
                />
              </label>
              <label className="text-sm">
                Gender *
                <select
                  required
                  className={field}
                  value={form.gender}
                  onChange={(e) => update("gender", e.target.value)}
                >
                  <option value="">Select</option>
                  {["Female", "Male", "Other"].map((x) => (
                    <option key={x}>{x}</option>
                  ))}
                </select>
              </label>
              <label className="text-sm">
                Date of birth *
                <input
                  required
                  type="date"
                  className={field}
                  value={form.dob}
                  onChange={(e) => update("dob", e.target.value)}
                />
              </label>
            </div>
          </section>
          <section className={card}>
            <h2 className="font-semibold">Family</h2>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              {[
                ["fatherName", "Father name *"],
                ["fatherMobile", "Father mobile"],
                ["motherName", "Mother name"],
                ["motherMobile", "Mother mobile"],
              ].map(([k, l]) => (
                <label key={k} className="text-sm">
                  {l}
                  <input
                    required={k === "fatherName"}
                    className={field}
                    value={form[k] ?? ""}
                    onChange={(e) => update(k, e.target.value)}
                  />
                </label>
              ))}
            </div>
          </section>
          <section className={card}>
            <h2 className="font-semibold">Address</h2>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              <label className="text-sm sm:col-span-2">
                Address *
                <textarea
                  required
                  className={field}
                  value={form.address}
                  onChange={(e) => update("address", e.target.value)}
                />
              </label>
              {[
                ["district", "District *"],
                ["pinCode", "Pin code *"],
              ].map(([k, l]) => (
                <label key={k} className="text-sm">
                  {l}
                  <input
                    required
                    className={field}
                    value={form[k] ?? ""}
                    onChange={(e) => update(k, e.target.value)}
                  />
                </label>
              ))}
              <label className="text-sm">
                State *
                <select
                  required
                  className={field}
                  value={form.stateId}
                  onChange={(e) => update("stateId", e.target.value)}
                >
                  <option value="">Select state</option>
                  {data.states?.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.name}
                    </option>
                  ))}
                </select>
              </label>
            </div>
          </section>
          <section className={card}>
            <h2 className="font-semibold">Education</h2>
            <div className="mt-4 grid gap-3 sm:grid-cols-3">
              {[
                ["hsPassYear", "12th passing year"],
                ["hsMarks", "12th marks (%)"],
                ["neetScore", "NEET score"],
              ].map(([k, l]) => (
                <label key={k} className="text-sm">
                  {l}
                  <input
                    type="text"
                    inputMode={k === "hsMarks" ? "decimal" : "numeric"}
                    maxLength={k === "hsPassYear" ? 4 : k === "hsMarks" ? 6 : 3}
                    className={field}
                    value={form[k] ?? ""}
                    onKeyDown={(e) => {
                      if (
                        ["e", "E", "-", "+"].includes(e.key) ||
                        (k !== "hsMarks" && e.key === ".")
                      )
                        e.preventDefault();
                    }}
                    onChange={(e) => update(k, e.target.value)}
                  />
                  {fieldErrors[k] && (
                    <span
                      className="mt-1 block text-xs text-rose-700"
                      role="alert"
                    >
                      {fieldErrors[k]}
                    </span>
                  )}
                </label>
              ))}
            </div>
            <p className="mt-2 text-xs text-slate-500">
              Passing year: 1990–{new Date().getFullYear()} · marks: 0–100, up
              to 2 decimals · NEET: whole number 0–720
            </p>
          </section>
          <section className={card}>
            <h2 className="font-semibold">College preferences</h2>
            <div className="mt-4 grid gap-3 sm:grid-cols-2">
              {[0, 1].map((i) => (
                <div key={i}>
                  <label className="text-sm">
                    {i === 0 ? "1st country *" : "2nd country"}
                    <select
                      required={i === 0}
                      className={field}
                      value={countryIds[i] ?? ""}
                      onChange={(e) => chooseCountry(i, e.target.value)}
                    >
                      <option value="">Select country</option>
                      {data.countries?.map((c) => (
                        <option key={c.id} value={c.id}>
                          {c.name}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label className="mt-3 block text-sm">
                    {i === 0 ? "1st college *" : "2nd college"}
                    <select
                      required={i === 0}
                      className={field}
                      value={collegeIds[i] ?? ""}
                      onChange={(e) => chooseCollege(i, e.target.value)}
                    >
                      <option value="">Select college</option>
                      {data.colleges
                        ?.filter(
                          (c) =>
                            countryIds[i] &&
                            c.id !== collegeIds[1 - i] &&
                            (c.countryId === countryIds[i] ||
                              c.country ===
                                data.countries?.find(
                                  (x) => x.id === countryIds[i],
                                )?.name),
                        )
                        .map((c) => (
                          <option key={c.id} value={c.id}>
                            {c.name}
                          </option>
                        ))}
                    </select>
                    {i === 1 && fieldErrors["collegeIds.1"] && (
                      <span
                        className="mt-1 block text-xs text-rose-700"
                        role="alert"
                      >
                        {fieldErrors["collegeIds.1"]}
                      </span>
                    )}
                  </label>
                </div>
              ))}
            </div>
          </section>
          <section className={card}>
            <label className="flex gap-3 text-sm">
              <input
                type="checkbox"
                name="declarationAccepted"
                required
                defaultChecked={Boolean(data.profile?.declarationAcceptedAt)}
              />
              I confirm that the details provided are accurate. *
            </label>
          </section>
          <button className={primary} disabled={saving}>
            {saving ? "Saving…" : "Save details"}
          </button>
        </form>
      );
    if (section === "File Upload")
      return (
        <section className={card}>
          <h2 className="font-semibold">File Upload</h2>
          <div className="my-4 rounded-xl border border-teal-200 bg-teal-50 p-4">
            <p className="font-medium">Payment Proof</p>
            <p className="mt-1 text-sm text-slate-600">JPG, PNG, or PDF up to 2 MB. Files are stored privately.</p>
            {(() => { const payment = data.payments?.find((item) => item.stage === "REGISTRATION"); const canUpload = !payment || payment.status === "REJECTED" || !payment.hasProof; return <div className="mt-2 flex flex-wrap items-center gap-3"><span className="text-sm">Status: {data.registrationConfirmed ? "Confirmed" : payment?.status ?? "Not submitted"}{payment?.remarks ? ` · ${payment.remarks}` : ""}</span>{payment?.proofUrl && <a className="text-sm text-teal-700" href={`${api}${payment.proofUrl}`} target="_blank" rel="noreferrer">View submitted proof</a>}{canUpload && <label className="text-sm">Amount paid<input aria-label="Registration amount paid" type="number" min="0.01" step="0.01" value={paymentAmount} onChange={(event) => setPaymentAmount(event.target.value)} className="ml-2 w-32 rounded border px-2 py-1" /></label>}{canUpload && <label className="text-sm text-teal-700">{uploading === "payment-proof" ? "Uploading…" : payment?.status === "REJECTED" ? "Upload again" : "Upload payment proof"}<input className="sr-only" type="file" accept=".jpg,.jpeg,.png,.pdf,image/jpeg,image/png,application/pdf" onChange={async (event) => { const file = event.target.files?.[0]; event.target.value = ""; if (!file) return; if (file.size > 2 * 1024 * 1024) { setError("Payment proof must be 2 MB or smaller."); return; } if (!paymentAmount || Number(paymentAmount) <= 0) { setError("Enter the amount paid before uploading proof."); return; } setUploading("payment-proof"); setError(""); setNotice(""); try { const result = await workspaceApi.uploadStudentPaymentProof(file, Number(paymentAmount)); setNotice("Payment proof submitted for verification."); if (result.data) setData((current) => ({ ...current, payments: [result.data as NonNullable<typeof current.payments>[number], ...(current.payments ?? []).filter((item) => item.stage !== "REGISTRATION")] })); else await refresh(); } catch (reason) { setError(reason instanceof Error ? reason.message : "Could not upload payment proof."); } finally { setUploading(null); } }} /></label>}</div>; })()}
          </div>
          <p className="mt-1 text-sm text-slate-500">
            PDF, JPG, PNG, DOC, or DOCX files up to 200 KB.
          </p>
          <p className="mt-1 text-sm text-slate-600">
            Please reduce the file to 200 KB or less and upload it again if it
            is too large.
          </p>
          <div className="mt-4 divide-y divide-slate-100">
            {data.documentTypes
              ?.filter((t) => t.code !== "ADMISSION_LETTER")
              .map((type) => {
                const doc = data.documents?.find(
                  (d) => d.docType?.code === type.code,
                );
                const canUpload = !doc || ["REJECTED", "RE_UPLOAD_REQUIRED"].includes(doc.statusCode ?? "");
                return (
                  <div
                    key={type.id}
                    className="flex flex-wrap items-center gap-3 py-4"
                  >
                    <div className="min-w-40 flex-1">
                      <p className="font-medium">
                        {type.label}{" "}
                        {type.isRequired && (
                          <span className="text-rose-600">*</span>
                        )}
                      </p>
                      <p className="text-xs text-slate-500">
                        {doc
                          ? `${doc.status ?? "Pending"} · v${doc.version}${doc.rejectReason ? ` · ${doc.rejectReason}` : ""}`
                          : "Not uploaded"}
                      </p>
                    </div>
                    {doc && (
                      <button
                        type="button"
                        className="text-sm text-teal-700"
                        onClick={() =>
                          setPreview({
                            fileName: doc.fileName,
                            fileUrl: doc.fileUrl,
                          })
                        }
                      >
                        View
                      </button>
                    )}
                    {doc && <a className="text-sm text-teal-700" href={`${api}${doc.fileUrl}?download=1`} download>Download</a>}
                    {canUpload && (
                      <label className="text-sm text-teal-700">
                        {uploading === type.id
                          ? "Uploading…"
                          : "Upload / Re-upload"}
                        <input
                          className="sr-only"
                          type="file"
                          accept=".pdf,.jpg,.png,.doc,.docx"
                          onChange={(e) =>
                            void upload(type.id, e.target.files?.[0])
                          }
                        />
                      </label>
                    )}
                  </div>
                );
              })}
          </div>
          {preview && (
            <StudentDocumentPreview
              {...preview}
              onClose={() => setPreview(null)}
            />
          )}
        </section>
      );
    if (section === "Downloads")
      return (
        <section className={card}>
          <h2 className="font-semibold">Downloads</h2>
          <div className="mt-4 flex flex-wrap gap-3">
            <a
              className={primary}
              href={`${api}/api/student/me/registration-letter`}
            >
              Registration Letter (PDF)
            </a>
            {admissionLetter ? (
              <a
                className="inline-flex min-h-11 items-center rounded-lg border px-4 text-sm font-semibold"
                href={`${api}${admissionLetter.fileUrl}`}
              >
                1st choice Admission Letter
              </a>
            ) : (
              <span className="self-center text-sm text-slate-500">
                Admission Letter appears after it is uploaded.
              </span>
            )}
          </div>
        </section>
      );
    return (
      <section className={card}>
        <h2 className="font-semibold">Help Desk</h2>
        <dl className="mt-4 space-y-2 text-sm">
          <div>
            <dt className="text-slate-500">Counsellor</dt>
            <dd>{data.counsellor?.name ?? "Not assigned"}</dd>
          </div>
          <div>
            <dt className="text-slate-500">Email</dt>
            <dd>{data.counsellor?.email ?? "—"}</dd>
          </div>
          <div>
            <dt className="text-slate-500">Phone</dt>
            <dd>{data.counsellor?.phone ?? "—"}</dd>
          </div>
        </dl>
      </section>
    );
  };

  return (
    <div className="min-h-screen bg-slate-100 text-slate-900">
      <header className="sticky top-0 z-20 flex h-16 items-center justify-between border-b bg-white px-4 md:px-8">
        <div className="flex items-center gap-3">
          <button
            className="rounded-lg border px-3 py-2 md:hidden"
            onClick={() => setDrawer(!drawer)}
            aria-label="Open navigation"
          >
            ☰
          </button>
          <span className="font-semibold">Student Portal</span>
        </div>
        <div className="flex items-center gap-3 text-sm">
          <NotificationBell fallbackHref="/student/portal" />
          <span className="hidden sm:inline">{data.profile?.fullName}</span>
          <button
            className="rounded-lg border px-3 py-2"
            onClick={() => void logout()}
          >
            Log out
          </button>
        </div>
      </header>
      <div className="mx-auto max-w-7xl md:flex">
        <aside
          className={`${drawer ? "block" : "hidden"} fixed inset-x-0 top-16 z-10 bg-white p-3 shadow md:sticky md:top-16 md:block md:h-[calc(100vh-4rem)] md:w-60 md:shrink-0 md:shadow-none`}
        >
          {nav.map((item) => (
            <button
              key={item}
              onClick={() => {
                setSection(item);
                setDrawer(false);
              }}
              className={`mb-1 block w-full rounded-lg px-4 py-3 text-left text-sm ${section === item ? "bg-teal-50 font-semibold text-teal-800" : "text-slate-600 hover:bg-slate-50"}`}
            >
              {item}
            </button>
          ))}
        </aside>
        <main className="min-w-0 flex-1 p-4 md:p-8">
          <div className="mb-5">
            <p className="text-xs font-semibold uppercase tracking-wider text-teal-700">
              Student Portal
            </p>
            <h1 className="mt-1 text-2xl font-semibold">{section}</h1>
          </div>
          {error && (
            <p
              role="alert"
              className="mb-4 rounded-lg bg-rose-50 p-3 text-sm text-rose-800"
            >
              {error}
            </p>
          )}
          {notice && (
            <p
              role="status"
              className="mb-4 rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800"
            >
              {notice}
            </p>
          )}
          {content()}
        </main>
      </div>
    </div>
  );
}
