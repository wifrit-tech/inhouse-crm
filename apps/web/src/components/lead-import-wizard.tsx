"use client";

import { useState, useRef, useCallback, useEffect } from "react";
import {
  workspaceApi,
  type DynamicImportFormValues,
  type DynamicImportWizardStep,
} from "../lib/crm-workspace";

export type LeadImportWizardProps = {
  step: DynamicImportWizardStep;
  setStep: (step: DynamicImportWizardStep) => void;
  form: DynamicImportFormValues;
  setForm: React.Dispatch<React.SetStateAction<DynamicImportFormValues>>;
  error: string;
  setError: (error: string) => void;
  notice: string;
  setNotice: (notice: string) => void;
  jobId: string;
  onJobIdChange: (jobId: string) => void;
};

export const LeadImportWizard = (props: LeadImportWizardProps) => {
  const {
    step,
    setStep,
    form,
    setForm,
    error,
    setError,
    notice,
    setNotice,
    jobId,
    onJobIdChange,
  } = props;
  const [jobResult, setJobResult] = useState<Record<string, unknown> | null>(
    null,
  );

  const fileInputRef = useRef<HTMLInputElement>(null);
  const [fileSelected, setFileSelected] = useState(false);

  const handleFileChange = useCallback(
    async (event: React.ChangeEvent<HTMLInputElement>) => {
      const file = event.target.files?.[0];
      if (!file) return;
      setFileSelected(true);
      setError("");
      setNotice("");
      setJobResult(null);
      onJobIdChange("");
      try {
        const analyzed = await workspaceApi.analyzeDynamicCsv(file);
        const mapping = analyzed.suggestedMapping ?? {};
        setForm((prev) => ({
          ...prev,
          headers: analyzed.headers,
          rows: [],
          mapping,
          requiredFields: analyzed.defaults.requiredFields ?? [
            "phone",
            "source",
            "branch",
          ],
          phoneValidation:
            analyzed.defaults.phoneValidation ?? "INDIAN_STANDARD",
          duplicateMode: analyzed.defaults.duplicateMode ?? "SKIP",
          defaultAssignedToId: analyzed.defaults.defaultAssignedToId ?? null,
          dryRun: analyzed.defaults.dryRun ?? false,
          warnings: analyzed.warnings,
        }));
        onJobIdChange(analyzed.jobId);
        setJobResult(null);
        setStep("mapping");
        setNotice("CSV analyzed. Map columns to continue.");
      } catch (err: unknown) {
        setError(
          err instanceof Error
            ? err.message
            : "CSV analysis failed. Please check the file and try again.",
        );
      }
    },
    [onJobIdChange, setError, setForm, setJobResult, setNotice, setStep],
  );

  const saveMapping = useCallback(
    async (
      newMapping: Record<string, { column: number; match: "id" | "name" }>,
    ) => {
      try {
        const config = {
          mapping: newMapping,
          requiredFields: form.requiredFields,
          phoneValidation: form.phoneValidation,
          duplicateMode: form.duplicateMode,
          defaultAssignedToId: form.defaultAssignedToId,
          dryRun: form.dryRun,
        };
        const data = await workspaceApi.saveDynamicMapping(jobId || "", config);
        if (!data) {
          setError("Failed to save mapping: no data returned");
          return;
        }
        setForm((prev) => ({ ...prev, mapping: newMapping }));
        onJobIdChange(data.jobId ?? jobId);
        const preview = await workspaceApi.previewDynamicImport(
          data.jobId ?? jobId,
        );
        if (!preview)
          throw new Error(
            "Preview returned no data. Please retry the mapping step.",
          );
        setForm((prev) => ({
          ...prev,
          rows: preview.rows.map((row) => ({
            rowNumber: row.rowNumber,
            values: {
              ...row.fields,
              ...row.resolved,
              status: row.status,
              reason: "message" in row ? String(row.message ?? "") : "",
            },
          })),
        }));
        setStep("preview");
        setNotice(
          `Preview: ${preview.valid} valid, ${preview.errors} errors out of ${preview.totalRows} rows`,
        );
      } catch (err: unknown) {
        setError(err instanceof Error ? err.message : "Failed to save mapping");
      }
    },
    [form, jobId, onJobIdChange, setError, setForm, setNotice, setStep],
  );

  const confirmImport = useCallback(async () => {
    try {
      const data = await workspaceApi.confirmDynamicImport(jobId || "");
      if (!data) {
        setError("Confirm failed: no data returned");
        return;
      }
      setStep("confirm");
      setNotice(
        `Import started. ${data.totalRows} rows queued for processing.`,
      );
      onJobIdChange(data.jobId ?? jobId);
      setForm((prev) => ({ ...prev, stage: "queued" }));
      setJobResult({
        status: data.status,
        totalRows: data.totalRows,
        created: 0,
        updated: 0,
        skipped: 0,
        failed: 0,
      });
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : "Confirm failed");
    }
  }, [
    jobId,
    onJobIdChange,
    setError,
    setForm,
    setJobResult,
    setNotice,
    setStep,
  ]);

  useEffect(() => {
    if (
      !jobId ||
      !["QUEUED", "PROCESSING"].includes(String(form.stage).toUpperCase())
    )
      return;
    let active = true;
    const refresh = async () => {
      try {
        const response = await workspaceApi.importJob(jobId);
        if (!active) return;
        const result = response.data as Record<string, unknown>;
        setJobResult(result);
        const status = String(result.status ?? "").toUpperCase();
        setForm((previous) => ({
          ...previous,
          stage: status as DynamicImportFormValues["stage"],
        }));
        if (["COMPLETED", "COMPLETED_WITH_ERRORS", "FAILED"].includes(status)) {
          const created = Number(result.created ?? 0);
          const updated = Number(result.updated ?? 0);
          const skipped = Number(result.skipped ?? 0);
          const failed = Number(result.failed ?? 0);
          setNotice(
            status === "FAILED"
              ? "Import failed. Review the job result and row errors."
              : `Import complete: ${created} created, ${updated} updated, ${skipped} skipped, ${failed} failed.`,
          );
          setStep("confirm");
        }
      } catch (reason) {
        if (active)
          setError(
            reason instanceof Error
              ? reason.message
              : "Could not load import results.",
          );
      }
    };
    void refresh();
    const timer = window.setInterval(() => void refresh(), 1500);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [jobId, form.stage, setError, setForm, setNotice, setStep]);

  const goBack = useCallback(() => {
    if (step === "upload") return;
    const steps: DynamicImportWizardStep[] = [
      "upload",
      "mapping",
      "preview",
      "confirm",
    ];
    const currentIndex = steps.indexOf(step);
    if (currentIndex > 0) {
      setStep(steps[currentIndex - 1]);
      setNotice("");
    }
  }, [step, setNotice, setStep]);

  const renderStep = useCallback(() => {
    switch (step) {
      case "upload": {
        return (
          <div className="p-6 bg-white rounded-xl shadow-sm">
            <h2 className="font-semibold mb-4">Dynamic CSV Import</h2>
            <p className="text-slate-600 mb-6">
              Upload a CSV file to analyze its structure. The dynamic import
              wizard will guide you through mapping columns to organization
              records (status, source, branch, YouTuber) and required fields.
            </p>
            <label className="block text-sm font-medium mb-2">
              CSV file
              <input
                ref={fileInputRef}
                type="file"
                accept=".csv"
                className="mt-2 w-full rounded-lg border border-slate-300 p-2 text-sm"
                onChange={handleFileChange}
              />
            </label>
            {error && (
              <div
                role="alert"
                className="mb-4 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
              >
                {error}
              </div>
            )}
            {notice && (
              <div
                role="status"
                className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"
              >
                {notice}
              </div>
            )}
            <div className="mt-6">
              <button
                disabled={!fileSelected || form.headers.length === 0}
                className="btn-primary w-full"
                onClick={() => fileInputRef.current?.click()}
              >
                {!fileSelected ? "Select CSV file" : "Start mapping"}
              </button>
            </div>
          </div>
        );
      }

      case "mapping": {
        return (
          <div className="p-6 bg-white rounded-xl shadow-sm">
            <h2 className="font-semibold mb-4">Map Columns</h2>
            <p className="text-slate-600 mb-6">
              Map CSV columns to import fields. Required fields:{" "}
              <strong>{form.requiredFields.join(", ")}</strong>. Phone
              validation: <strong>{form.phoneValidation}</strong>.
            </p>
            <div className="space-y-3 mb-6">
              {form.headers.map((header) => (
                <div key={header.index} className="p-3 border rounded-lg">
                  <label className="font-medium text-sm mb-1">
                    {header.label} (column {header.index + 1})
                  </label>
                  <select
                    className="w-full rounded-lg border border-slate-300 p-2 text-sm"
                    value={
                      Object.entries(form.mapping ?? {}).find(
                        ([, entry]) => entry.column === header.index,
                      )?.[0] ?? ""
                    }
                    onChange={(e) => {
                      const selected = e.target.value as string | null;
                      const newMapping: Record<
                        string,
                        { column: number; match: "id" | "name" }
                      > = {
                        ...form.mapping,
                      };
                      for (const [field, entry] of Object.entries(newMapping))
                        if (entry.column === header.index)
                          delete newMapping[field];
                      if (selected)
                        newMapping[selected] = {
                          column: header.index,
                          match: "name",
                        };
                      setForm((prev) => ({ ...prev, mapping: newMapping }));
                    }}
                  >
                    <option value="">-- map to --</option>
                    {[
                      "phone",
                      "name",
                      "email",
                      "course",
                      "campaign",
                      "parentName",
                      "dateOfBirth",
                      "gender",
                      "neetScore",
                      "hsScore",
                      "hsPassYear",
                      "address",
                      "alternatePhone",
                      "enquiryDate",
                      "state",
                      "source",
                      "branch",
                      "status",
                      "youTuber",
                      "owner",
                      "assignedTo",
                      "nextFollowUpAt",
                    ].map((field) => (
                      <option key={field} value={field}>
                        {field}
                      </option>
                    ))}
                    {form.mapping
                      ? Object.entries(form.mapping)
                          .filter(
                            ([key]) => key !== "assignedTo" && key !== "owner",
                          )
                          .map(([key, entry]) => (
                            <option
                              key={`mapped-${key}-${entry.column}`}
                              value={key}
                            >
                              {key} (col {entry.column + 1})
                            </option>
                          ))
                      : null}
                  </select>
                </div>
              ))}
            </div>
            {form.mapping && Object.keys(form.mapping).length > 0 && (
              <div>
                <p className="text-sm text-slate-500">
                  Mapped fields: {Object.keys(form.mapping).join(", ")}
                </p>
                <button
                  disabled={form.mapping === null}
                  className="btn-secondary w-full mt-3"
                  onClick={() => saveMapping(form.mapping ?? {})}
                >
                  Preview import (
                  {form.mapping ? Object.keys(form.mapping).length : 0} fields
                  mapped)
                </button>
              </div>
            )}
            {error && (
              <div
                role="alert"
                className="mb-4 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
              >
                {error}
              </div>
            )}
            {notice && (
              <div
                role="status"
                className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"
              >
                {notice}
              </div>
            )}
            <div className="mt-6 flex justify-end gap-2">
              <button onClick={goBack} className="secondary w-auto">
                Cancel
              </button>
              <button
                disabled={
                  form.mapping === null ||
                  Object.keys(form.mapping).length === 0
                }
                className="btn-primary w-full"
                onClick={() => void saveMapping(form.mapping ?? {})}
              >
                Save mapping
              </button>
            </div>
          </div>
        );
      }

      case "preview": {
        return (
          <div className="p-6 bg-white rounded-xl shadow-sm">
            <h2 className="font-semibold mb-4">Preview Import</h2>
            <p className="text-slate-600 mb-6">
              Review how each row will be resolved. Errors indicate values that
              could not be matched to organization records.
            </p>
            {form.rows.length > 0 ? (
              <div className="overflow-x-auto">
                <table className="w-full caption-separated border-collapse border border-slate-200 rounded-lg">
                  <thead>
                    <tr className="border-b border-slate-200">
                      <th className="p-3 text-left text-sm font-medium">Row</th>
                      <th className="p-3 text-left text-sm font-medium">
                        Status
                      </th>
                      <th className="p-3 text-left text-sm font-medium">
                        Resolved
                      </th>
                      <th className="p-3 text-left text-sm font-medium">
                        Name
                      </th>
                      <th className="p-3 text-left text-sm font-medium">
                        Phone
                      </th>
                      <th className="p-3 text-left text-sm font-medium">
                        Source
                      </th>
                      <th className="p-3 text-left text-sm font-medium">
                        Branch
                      </th>
                      <th className="p-3 text-left text-sm font-medium">
                        Status
                      </th>
                      <th className="p-3 text-left text-sm font-medium">
                        YouTuber
                      </th>
                    </tr>
                  </thead>
                  <tbody>
                    {form.rows.slice(0, 20).map(
                      (
                        row: {
                          rowNumber: number;
                          status?: string;
                          values: Record<string, string>;
                        },
                        i: number,
                      ) => (
                        <tr key={i} className="border-b border-slate-100">
                          <td className="p-3 text-sm">{row.rowNumber}</td>
                          <td className="p-3 text-sm">
                            {row.status || "VALID"}
                          </td>
                          <td className="p-3 text-xs text-slate-500">
                            {row.values.state ?? ""}
                          </td>
                          <td className="p-3 text-sm">
                            {row.values.name ?? ""}
                          </td>
                          <td className="p-3 text-sm">
                            {row.values.phone ?? ""}
                          </td>
                          <td className="p-3 text-xs text-slate-500">
                            {row.values.source ?? ""}
                          </td>
                          <td className="p-3 text-xs text-slate-500">
                            {row.values.branch ?? ""}
                          </td>
                          <td className="p-3 text-xs text-slate-500">
                            {row.values.status ?? ""}
                          </td>
                          <td className="p-3 text-xs text-slate-500">
                            {row.values.youTuber ?? ""}
                          </td>
                        </tr>
                      ),
                    )}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="text-slate-500">No rows to preview</p>
            )}
            {error && (
              <div
                role="alert"
                className="mb-4 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
              >
                {error}
              </div>
            )}
            {notice && (
              <div
                role="status"
                className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"
              >
                {notice}
              </div>
            )}
            <div className="mt-6 flex justify-end gap-2">
              <button onClick={goBack} className="secondary w-auto">
                Back to mapping
              </button>
              <button
                disabled={form.rows.length === 0}
                className="btn-primary w-full"
                onClick={confirmImport}
              >
                Confirm & start import ({form.rows.length} rows)
              </button>
            </div>
          </div>
        );
      }

      case "confirm": {
        return (
          <div className="p-6 bg-white rounded-xl shadow-sm">
            <h2 className="font-semibold mb-4">Import Confirmation</h2>
            <p className="text-slate-600 mb-6">
              Import results for{" "}
              {String(jobResult?.totalRows ?? form.rows.length)} rows.
            </p>
            <div className="bg-slate-50 rounded-lg p-4 mb-6">
              <p className="font-medium">
                Rows: {String(jobResult?.totalRows ?? form.rows.length)}
              </p>
              <p className="text-sm text-slate-500">
                Status: {String(jobResult?.status ?? form.stage)}
              </p>
              <p className="text-sm text-slate-500">
                Created: {String(jobResult?.created ?? 0)} Â· Updated:{" "}
                {String(jobResult?.updated ?? 0)} Â· Skipped:{" "}
                {String(jobResult?.skipped ?? 0)} Â· Failed:{" "}
                {String(jobResult?.failed ?? 0)}
              </p>
              <p className="text-sm text-slate-500">
                Warnings: {form.warnings.join(", ") || "None"}
              </p>
              {Array.isArray(jobResult?.errors) &&
                jobResult.errors.length > 0 && (
                  <ul className="mt-3 space-y-1 text-sm text-rose-700">
                    {jobResult.errors.map((item, index) => {
                      const rowError = item as Record<string, unknown>;
                      return (
                        <li key={`${rowError.rowNumber ?? index}-${index}`}>
                          Row {String(rowError.rowNumber ?? "?")} Â·{" "}
                          {String(rowError.field ?? "row")} Â·{" "}
                          {String(rowError.value ?? "")} â€”{" "}
                          {String(
                            rowError.reason ??
                              rowError.message ??
                              "Import failed",
                          )}
                        </li>
                      );
                    })}
                  </ul>
                )}
            </div>
            <button onClick={goBack} className="secondary w-full mb-3">
              Back to preview
            </button>
          </div>
        );
      }

      default:
        return null;
    }
  }, [
    step,
    form,
    error,
    notice,
    jobResult,
    fileSelected,
    handleFileChange,
    saveMapping,
    setForm,
    confirmImport,
    goBack,
  ]);

  return (
    <main className="mx-auto max-w-4xl p-5 md:p-9">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[.14em] text-teal-700">
            IMPORT WIZARD
          </p>
          <h1 className="mt-1 text-2xl font-semibold tracking-tight">
            Dynamic CSV Import
          </h1>
        </div>
      </div>
      {error && (
        <div
          role="alert"
          className="mb-4 rounded-lg border border-rose-200 bg-rose-50 px-4 py-3 text-sm text-rose-800"
        >
          {error}
        </div>
      )}
      {notice && (
        <div
          role="status"
          className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800"
        >
          {notice}
        </div>
      )}
      {renderStep()}
    </main>
  );
};

export default LeadImportWizard;
