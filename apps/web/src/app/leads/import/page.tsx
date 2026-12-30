"use client";

import React, { useCallback, useEffect, useState } from "react";
import { CheckCircle2, Download, FileSpreadsheet, UploadCloud } from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import { PageHeader } from "@/components/layout/PageHeader";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Badge, StatusBadge } from "@/components/ui/Badge";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { useToast } from "@/components/ui/ToastProvider";
import { useAuth } from "@/components/AuthProvider";
import { ImportReferenceTables } from "@/features/leads/ImportReferenceTables";
import { leadsApi } from "@/lib/api";
import { saveBlob, unwrapData, unwrapList } from "@/lib/api-client";
import { cn, formatDateTime } from "@/lib/cn";
import { useLiveData, type LiveRun } from "@/lib/useLiveData";

const ACTIVE_JOB_STATUSES = ["QUEUED", "PROCESSING"];

// Matches LEAD_IMPORT_MANDATORY_FIELDS in packages/shared/src/leads.ts.
const MANDATORY_FIELDS = [
  { value: "name", label: "Full Name" },
  { value: "phone", label: "Phone" },
  { value: "source", label: "Source" },
];

const missingMandatory = (targets: string[]) =>
  MANDATORY_FIELDS.filter((field) => !targets.includes(field.value)).map((field) => field.label);

// Branch is blank, so these rows import in any workspace.
const SAMPLE_CSV = [
  "Name,Phone,Email,State,Source,Branch,Course",
  "Sample Lead One,9000000901,sample.one@example.com,Delhi,Website,,MBBS",
  "Sample Lead Two,9000000902,,,Referral,,",
].join("\r\n");

function downloadSampleCsv() {
  const url = URL.createObjectURL(new Blob([SAMPLE_CSV], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "lead-import-sample.csv";
  link.click();
  URL.revokeObjectURL(url);
}

interface PreviewSummary {
  totalRows: number;
  valid: number;
  errors: number;
  errorRows: Array<{ rowNumber: number; message: string }>;
}

function RowErrors({ summary }: { summary: PreviewSummary }) {
  if (!summary.errors) return null;
  return (
    <div className="rounded-xl border border-rose-200 p-4">
      <p className="text-xs font-semibold text-rose-700">
        {summary.valid ? "Rows with errors will be left out:" : "No row can be imported. Fix the file and upload it again."}
      </p>
      <ul className="mt-2 max-h-64 space-y-1 overflow-y-auto text-xs text-ink-secondary">
        {summary.errorRows.map((row) => (
          <li key={row.rowNumber}>Row {row.rowNumber}: {row.message}</li>
        ))}
      </ul>
      {summary.errors > summary.errorRows.length && (
        <p className="mt-2 text-xs text-ink-muted">Showing the first {summary.errorRows.length} of {summary.errors} rows with errors.</p>
      )}
    </div>
  );
}

const STEPS = [
  "1. Upload CSV",
  "2. Map Columns",
  "3. Preview & Validate",
  "4. Confirm Import",
];

// Backend LEAD_IMPORT_TARGET_FIELDS (packages/shared/src/leads.ts)
const CRM_FIELDS = [
  { value: "", label: "Ignore column" },
  { value: "phone", label: "Phone" },
  { value: "name", label: "Full Name" },
  { value: "email", label: "Email" },
  { value: "course", label: "Course" },
  { value: "campaign", label: "Campaign" },
  { value: "parentName", label: "Parent Name" },
  { value: "dateOfBirth", label: "Date of Birth" },
  { value: "gender", label: "Gender" },
  { value: "neetScore", label: "NEET Score" },
  { value: "hsScore", label: "HS Score" },
  { value: "hsPassYear", label: "HS Pass Year" },
  { value: "address", label: "Address" },
  { value: "alternatePhone", label: "Alternate Phone" },
  { value: "enquiryDate", label: "Enquiry Date" },
  { value: "state", label: "State" },
  { value: "source", label: "Source" },
  { value: "branch", label: "Branch" },
  { value: "areaName", label: "Area" },
  { value: "pincode", label: "Pincode" },
  { value: "status", label: "Status" },
  { value: "youTuber", label: "YouTuber" },
  { value: "owner", label: "Owner" },
  { value: "assignedTo", label: "Assigned To" },
  { value: "nextFollowUpAt", label: "Next Follow-up" },
];

/** The headers the import maps on its own. Keep them equal to LEAD_IMPORT_HEADERS in the API's import-csv.ts. */
const FORMAT_HEADERS = [
  "Phone Number", "Lead Source", "State", "Branch", "Full Name", "Parent Name", "Date of Birth", "Gender",
  "Neet Score", "H.S Score", "H.S PassYear", "Address", "Alternative No.", "Email", "Enquiry Date",
];

/** An empty file to fill in. It is a CSV because the import accepts only CSV; the first character lets Excel read it as UTF-8. */
function downloadFormat() {
  const url = URL.createObjectURL(new Blob([`\uFEFF${FORMAT_HEADERS.join(",")}\r\n`], { type: "text/csv;charset=utf-8" }));
  const link = document.createElement("a");
  link.href = url;
  link.download = "lead-upload-format.csv";
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export default function LeadImportPage() {
  const toast = useToast();
  const isInternal = useAuth().session?.workspaceType === "INTERNAL";
  const [step, setStep] = useState(0);
  const [file, setFile] = useState<File | null>(null);
  const [jobId, setJobId] = useState<string | null>(null);
  const [headerCols, setHeaderCols] = useState<Array<{ index: number; label: string }>>([]);
  const [matchByTarget, setMatchByTarget] = useState<Record<string, string>>({});
  const [importDefaults, setImportDefaults] = useState<{ duplicateMode?: string }>({});
  const [mapping, setMapping] = useState<Record<string, string>>({});
  const headers = headerCols.map((h) => h.label);
  const missingFields = missingMandatory(Object.values(mapping));
  const [previewSummary, setPreviewSummary] = useState<PreviewSummary | null>(null);
  const [jobs, setJobs] = useState<Array<Record<string, unknown>>>([]);
  const [busy, setBusy] = useState(false);

  const reloadJobs = useLiveData(useCallback(async (run: LiveRun) => {
    try {
      const res = await leadsApi.listImportJobs({ page: 1, limit: 15 });
      if (run.isCurrent()) setJobs(unwrapList<Record<string, unknown>>(res).items);
    } catch {
      // ignore
    }
  }, []));

  // Keep the history up to date while an import is running.
  useEffect(() => {
    if (!jobs.some((job) => ACTIVE_JOB_STATUSES.includes(String(job.status)))) return;
    const timer = setTimeout(reloadJobs, 3000);
    return () => clearTimeout(timer);
  }, [jobs, reloadJobs]);

  const handleAnalyze = async () => {
    if (!file) {
      toast.error("Please select a CSV file");
      return;
    }
    setBusy(true);
    try {
      const res = await leadsApi.analyzeImport(file);
      const data = unwrapData<Record<string, unknown>>(res);
      setJobId(String(data.jobId || data.id || ""));
      const cols = (Array.isArray(data.headers) ? data.headers : [])
        .map((h) => (h && typeof h === "object" ? h as { index: number; label: string } : { index: 0, label: String(h) }))
        .sort((a, b) => a.index - b.index);
      setHeaderCols(cols);
      setImportDefaults((data.defaults as typeof importDefaults) || {});
      // Backend suggestedMapping: { [target]: { column, match } } — invert to headerLabel -> target.
      const suggested = (data.suggestedMapping || {}) as Record<string, { column: number; match?: string }>;
      const autoMap: Record<string, string> = {};
      const matchMap: Record<string, string> = {};
      Object.entries(suggested).forEach(([target, entry]) => {
        const col = cols.find((c) => c.index === entry.column);
        if (col) {
          autoMap[col.label] = target;
          matchMap[target] = entry.match || "name";
        }
      });
      setMatchByTarget(matchMap);
      setMapping(autoMap);
      setPreviewSummary(null);
      setStep(1);
      if (missingMandatory(Object.values(autoMap)).length) {
        toast.warning("Some columns need matching", "Name, Phone and Source are required.");
        return;
      }
      // Check every row straight after the upload, using the columns matched by name.
      const uploadedJobId = String(data.jobId || data.id || "");
      const body = Object.fromEntries(
        Object.entries(suggested).map(([target, entry]) => [target, { column: entry.column, match: entry.match || "name" }]),
      );
      await leadsApi.saveImportMapping(uploadedJobId, { mapping: body });
      const checked = unwrapData<PreviewSummary>(await leadsApi.previewImport(uploadedJobId));
      setPreviewSummary(checked);
      if (checked.errors) toast.warning("Some rows have errors", `${checked.errors} of ${checked.totalRows} rows need fixing.`);
      else toast.success("File checked", `All ${checked.totalRows} rows are ready to import.`);
    } catch (err) {
      toast.error("Analysis failed", err instanceof Error ? err.message : "Error");
    } finally {
      setBusy(false);
    }
  };

  const buildMappingBody = (): Record<string, unknown> | null => {
    const targets = Object.values(mapping).filter(Boolean);
    if (new Set(targets).size !== targets.length) {
      toast.error("Each CRM field can be mapped only once");
      return null;
    }
    const mappingBody: Record<string, { column: number; match: string }> = {};
    Object.entries(mapping).forEach(([label, target]) => {
      if (!target) return;
      const col = headerCols.find((c) => c.label === label);
      if (col) mappingBody[target] = { column: col.index, match: matchByTarget[target] || "name" };
    });
    return {
      mapping: mappingBody,
      ...(importDefaults.duplicateMode ? { duplicateMode: importDefaults.duplicateMode } : {}),
    };
  };

  const handleSaveDraft = async () => {
    if (!jobId) return;
    const body = buildMappingBody();
    if (!body) return;
    setBusy(true);
    try {
      await leadsApi.saveImportMapping(jobId, body);
      toast.success("Draft mapping saved", "Mapping saved for this draft import.");
    } catch (err) {
      toast.error("Could not save draft", err instanceof Error ? err.message : "Error");
    } finally {
      setBusy(false);
    }
  };

  const handlePreview = async () => {
    if (!jobId) return;
    if (missingFields.length) {
      toast.error("Required columns missing", `Match a column to: ${missingFields.join(", ")}.`);
      return;
    }
    const body = buildMappingBody();
    if (!body) return;
    setBusy(true);
    try {
      await leadsApi.saveImportMapping(jobId, body);
      const res = await leadsApi.previewImport(jobId);
      setPreviewSummary(unwrapData<PreviewSummary>(res));
      setStep(2);
    } catch (err) {
      toast.error("Preview failed", err instanceof Error ? err.message : "Error");
    } finally {
      setBusy(false);
    }
  };

  const handleConfirm = async () => {
    if (!jobId) return;
    setBusy(true);
    try {
      await leadsApi.confirmImport(jobId);
      setStep(3);
      toast.success("Import confirmed", "Rows are being imported in the background.");
      void reloadJobs();
    } catch (err) {
      toast.error("Confirm failed", err instanceof Error ? err.message : "Error");
    } finally {
      setBusy(false);
    }
  };

  const jobColumns: Column<Record<string, unknown>>[] = [
    { key: "id", header: "Job ID", render: (r) => <span className="font-mono text-xs">{String(r.id || "").slice(0, 10)}</span> },
    { key: "file", header: "File", render: (r) => String(r.sourceFileName || r.fileName || r.originalName || "leads.csv") },
    { key: "status", header: "Status", render: (r) => <StatusBadge status={String(r.status || "PENDING")} /> },
    {
      key: "result",
      header: "Result",
      render: (r) => {
        const skipped = Number(r.skipped ?? 0);
        const clashed = Number(r.clashed ?? 0);
        return (
          <span className="text-xs text-ink-secondary">
            {Number(r.created ?? 0)} added · {Number(r.updated ?? 0)} updated ·{" "}
            {/* Skipped rows include clashes; the rest are rows repeated inside the file itself. */}
            {isInternal ? `${clashed} clashed · ${Math.max(0, skipped - clashed)} repeated in file` : `${skipped} skipped`} · {Number(r.failed ?? 0)} failed
          </span>
        );
      },
    },
    { key: "created", header: "Created", render: (r) => formatDateTime(String(r.createdAt || "")) },
    {
      key: "report",
      header: "Report",
      render: (r) => (
        <a
          href={`/api/crm/leads/import/jobs/${String(r.id)}?format=csv`}
          onClick={async (e) => {
            e.preventDefault();
            try {
              await saveBlob(`/api/crm/leads/import/jobs/${String(r.id)}?format=csv`, "lead-import-report.csv");
            } catch (err) {
              toast.error("Download failed", err instanceof Error ? err.message : "Error");
            }
          }}
          className="inline-flex items-center gap-1 text-xs font-medium text-brand hover:underline"
        >
          <Download className="h-3.5 w-3.5" /> CSV
        </a>
      ),
    },
  ];

  const referenceButton = (
    <Button
      variant="secondary"
      icon={<Download className="h-4 w-4" />}
      onClick={async () => {
        try {
          await saveBlob("/api/crm/leads/import/reference-data", "lead-import-reference-data.csv");
        } catch (err) {
          toast.error("Download failed", err instanceof Error ? err.message : "Error");
        }
      }}
    >
      Reference CSV
    </Button>
  );
  // INTERNAL workspaces choose the file in the top card, so the steps appear only after Import.
  const showSteps = !isInternal || step > 0;

  return (
    <AppShell>
      {isInternal ? (
        <Card className="mb-6">
          <h1 className="border-b border-borderline px-5 py-4 text-xl font-semibold tracking-tight text-ink">Upload Leads</h1>
          <div className="flex flex-col gap-4 p-5 lg:flex-row lg:items-center lg:justify-between">
            <div className="flex flex-col gap-3 sm:flex-row sm:items-center">
              <span className="text-sm font-medium text-ink">Select File</span>
              <label className="relative flex h-9 min-w-0 cursor-pointer items-center gap-3 rounded-lg border border-borderline bg-white pr-3 text-sm focus-within:border-brand focus-within:ring-2 focus-within:ring-brand/15 sm:w-80">
                <span className="flex h-full shrink-0 items-center rounded-l-lg border-r border-borderline bg-subtle px-3 font-medium text-ink">Choose File</span>
                <span className={cn("truncate", file ? "text-ink" : "text-ink-muted")}>{file?.name ?? "No file chosen"}</span>
                <input
                  type="file"
                  accept=".csv,text/csv"
                  aria-label="Select File"
                  className="sr-only"
                  onChange={(e) => {
                    setFile(e.target.files?.[0] || null);
                    // Lets the user pick the same file again after correcting it.
                    e.target.value = "";
                  }}
                />
              </label>
              <Button icon={<UploadCloud className="h-4 w-4" />} loading={busy && step === 0} disabled={!file || busy} onClick={handleAnalyze}>
                Import
              </Button>
            </div>
            <div className="flex flex-wrap gap-2">
              {referenceButton}
              <Button variant="soft" icon={<FileSpreadsheet className="h-4 w-4" />} onClick={downloadFormat}>
                Download Excel Format
              </Button>
            </div>
          </div>
          <p className="border-t border-borderline px-5 py-3 text-xs text-ink-muted">
            CSV files only, up to 5 MB. Fill in the format in Excel and save it as &quot;CSV UTF-8&quot;.
          </p>
        </Card>
      ) : (
        <PageHeader
          title="CSV Lead Import Wizard"
          subtitle="Upload your CSV, map columns to CRM fields, preview validation, and confirm import."
          actions={
            <>
              <Button variant="secondary" icon={<Download className="h-4 w-4" />} onClick={downloadSampleCsv}>
                Sample CSV
              </Button>
              {referenceButton}
            </>
          }
        />
      )}

      {showSteps && (<>
      {/* Stepper */}
      <div className="mb-5 grid grid-cols-2 gap-2 sm:grid-cols-4">
        {STEPS.map((label, idx) => (
          <div
            key={label}
            className={cn(
              "flex items-center gap-2 rounded-xl border px-3 py-2.5 text-xs font-semibold",
              idx < step
                ? "border-emerald-200 bg-emerald-50 text-emerald-700"
                : idx === step
                  ? "border-brand bg-brand-soft text-brand"
                  : "border-borderline bg-white text-ink-muted",
            )}
          >
            {idx < step && <CheckCircle2 className="h-4 w-4 shrink-0" />}
            <span className="truncate">{label}</span>
          </div>
        ))}
      </div>

      <Card className="mb-6 p-6">
        {step === 0 && (
          <div className="flex flex-col items-center justify-center rounded-xl border-2 border-dashed border-borderline bg-slate-50/60 px-6 py-12 text-center">
            <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-brand-soft text-brand">
              <UploadCloud className="h-6 w-6" />
            </div>
            <p className="text-sm font-semibold text-ink">Select a CSV file (max 5 MB)</p>
            <p className="mt-1 text-xs text-ink-secondary">
              Name, Phone and Source are required for every lead. Other columns such as Email, State and Branch can be blank.
            </p>
            <p className="mt-1 text-xs text-ink-secondary">
              Start from the Sample CSV. The Reference CSV only lists the names allowed for Source, State and Branch; do not upload it.
            </p>
            <input
              type="file"
              accept=".csv,text/csv"
              className="mt-4 text-xs"
              onChange={(e) => setFile(e.target.files?.[0] || null)}
            />
            <Button className="mt-5" loading={busy} disabled={!file} onClick={handleAnalyze}>
              Analyze CSV →
            </Button>
          </div>
        )}

        {step === 1 && (
          <div className="space-y-4">
            <div className="flex items-center justify-between">
              <p className="text-sm font-semibold text-ink">Map CSV Headers to CRM Fields</p>
              <Badge tone="sky">{headers.length} columns</Badge>
            </div>
            <div className="divide-y divide-borderline rounded-xl border border-borderline">
              {headers.map((h, hi) => (
                <div key={`${hi}-${h}`} className="flex flex-col gap-2 p-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex items-center gap-2 text-sm font-medium text-ink">
                    <FileSpreadsheet className="h-4 w-4 text-ink-muted" />
                    {h}
                  </div>
                  <select
                    value={mapping[h] || ""}
                    onChange={(e) => {
                      setMapping((prev) => ({ ...prev, [h]: e.target.value }));
                      setPreviewSummary(null);
                    }}
                    className="h-9 w-full rounded-lg border border-borderline bg-white px-3 text-sm sm:w-56"
                  >
                    {CRM_FIELDS.map((f) => (
                      <option key={f.value} value={f.value}>
                        {f.label}{MANDATORY_FIELDS.some((field) => field.value === f.value) ? " *" : ""}
                      </option>
                    ))}
                  </select>
                </div>
              ))}
            </div>
            {missingFields.length > 0 && (
              <p className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-xs text-rose-700">
                Match a column to: {missingFields.join(", ")}. If your file does not have these columns, go back and use the Sample CSV format.
              </p>
            )}
            {previewSummary && (
              <div className="space-y-3">
                <p className="text-xs font-semibold text-ink">
                  File check: {previewSummary.valid} of {previewSummary.totalRows} rows are ready to import.
                </p>
                <RowErrors summary={previewSummary} />
              </div>
            )}
            <div className="flex flex-wrap justify-between gap-2 pt-2">
              <Button variant="secondary" onClick={() => setStep(0)}>
                Back
              </Button>
              <div className="flex gap-2">
                <Button variant="soft" loading={busy} onClick={handleSaveDraft}>
                  Save Draft
                </Button>
                <Button loading={busy} onClick={handlePreview}>
                  Preview Rows →
                </Button>
              </div>
            </div>
          </div>
        )}

        {step === 2 && (
          <div className="space-y-4">
            <p className="text-sm font-semibold text-ink">Preview & Validation Summary</p>
            <div className="grid gap-3 sm:grid-cols-3">
              <div className="rounded-xl border border-emerald-200 bg-emerald-50 p-4">
                <p className="text-xs font-medium text-emerald-700">Ready to Import</p>
                <p className="mt-1 text-2xl font-bold text-emerald-800">
                  {previewSummary?.valid ?? "—"}
                </p>
              </div>
              <div className="rounded-xl border border-rose-200 bg-rose-50 p-4">
                <p className="text-xs font-medium text-rose-700">Invalid Rows</p>
                <p className="mt-1 text-2xl font-bold text-rose-800">
                  {previewSummary?.errors ?? 0}
                </p>
              </div>
              <div className="rounded-xl border border-amber-200 bg-amber-50 p-4">
                <p className="text-xs font-medium text-amber-700">Total Rows</p>
                <p className="mt-1 text-2xl font-bold text-amber-800">
                  {previewSummary?.totalRows ?? 0}
                </p>
              </div>
            </div>
            {previewSummary && <RowErrors summary={previewSummary} />}
            <div className="flex justify-between pt-2">
              <Button variant="secondary" onClick={() => setStep(1)}>Back</Button>
              <Button loading={busy} disabled={!previewSummary?.valid} onClick={handleConfirm}>Confirm Import</Button>
            </div>
          </div>
        )}

        {step === 3 && (
          <div className="py-8 text-center">
            <CheckCircle2 className="mx-auto h-12 w-12 text-emerald-500" />
            <h3 className="mt-3 text-base font-semibold text-ink">Import started successfully</h3>
            <p className="mt-1 text-sm text-ink-secondary">Track progress in the Job History table below.</p>
            <Button className="mt-4" variant="secondary" onClick={() => { setStep(0); setFile(null); }}>
              Import Another CSV
            </Button>
          </div>
        )}
      </Card>
      </>)}

      {isInternal && <ImportReferenceTables />}

      <h2 className="mb-3 text-sm font-semibold text-ink">Import Job History</h2>
      <DataTable columns={jobColumns} rows={jobs} rowKey={(r) => String(r.id || Math.random())} />
    </AppShell>
  );
}
