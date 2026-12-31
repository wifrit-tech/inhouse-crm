"use client";

import React, { useCallback, useEffect, useState } from "react";
import { Building2, Eye, FileText, Globe, RotateCcw, Search, Upload, XCircle } from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import { PageHeader } from "@/components/layout/PageHeader";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { StatusBadge } from "@/components/ui/Badge";
import { Button } from "@/components/ui/Button";
import { Drawer } from "@/components/ui/Drawer";
import { Modal } from "@/components/ui/Modal";
import { Input, Select, Textarea } from "@/components/ui/Input";
import { useToast } from "@/components/ui/ToastProvider";
import { useAuth } from "@/components/AuthProvider";
import { PaymentLinkPanel } from "@/features/payments/PaymentLinkPanel";
import { StudentDocumentUploads } from "@/features/students/StudentDocumentUploads";
import { studentsApi } from "@/lib/api";
import { ApiError, openBlob, unwrapData, unwrapList } from "@/lib/api-client";
import { formatDate, statusCodeOf } from "@/lib/cn";
import { isLeadManager, isOrgAdmin } from "@/lib/nav-access";

function isCancelled(r: StudentDetail | null | undefined): boolean {
  if (!r) return false;
  if (r.registrationCancelled || r.cancelledAt) return true;
  const s = statusCodeOf(r.status).toUpperCase();
  return s === "CANCELLED" || s === "CANCELED";
}
import type { StudentDetail, StudentDocument } from "@/lib/types";
import { useLiveData, type LiveRun } from "@/lib/useLiveData";

export default function StudentsStaffPage() {
  const toast = useToast();
  const { session, can } = useAuth();
  const isAdmin = isOrgAdmin(session);
  const isCounsellor = session?.user?.role === "COUNSELLOR";
  // The API lets counsellors and Lead Managers review documents, not admins.
  const canReviewDocs = (isCounsellor || (!isAdmin && isLeadManager(session))) && can("students:write");
  const canWrite = isAdmin || canReviewDocs;
  const [rows, setRows] = useState<StudentDetail[]>([]);
  const [loading, setLoading] = useState(true);
  const [search, setSearch] = useState("");
  const [active, setActive] = useState<StudentDetail | null>(null);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [cancelReason, setCancelReason] = useState("");
  // What the student has paid, in the API's words. The admin must confirm it before the registration is cancelled.
  const [paidWarning, setPaidWarning] = useState("");
  const [countryOpen, setCountryOpen] = useState(false);
  const [cName, setCName] = useState("");
  const [cIso, setCIso] = useState("");
  const [cPhone, setCPhone] = useState("");
  const [collegeOpen, setCollegeOpen] = useState(false);
  const [colName, setColName] = useState("");
  const [colCode, setColCode] = useState("");
  const [colCity, setColCity] = useState("");
  const [colCountryId, setColCountryId] = useState("");
  const [countries, setCountries] = useState<Array<{ id: string; name: string }>>([]);
  const [reviewReasons, setReviewReasons] = useState<Record<string, string>>({});
  const [busyAction, setBusyAction] = useState(false);
  const [reviewingId, setReviewingId] = useState("");

  const load = useCallback(async (run: LiveRun) => {
    if (run.kind === "load") setLoading(true);
    try {
      const res = await studentsApi.listStaff({ search: search.trim() || undefined, page: 1, pageSize: 40 });
      if (run.isCurrent()) setRows(unwrapList<StudentDetail>(res).items);
    } catch (err) {
      if (run.kind === "background" || !run.isCurrent()) return;
      toast.error("Failed to load students", err instanceof Error ? err.message : "Error");
    } finally {
      if (run.isCurrent()) setLoading(false);
    }
  }, [search, toast]);

  const reload = useLiveData(load);

  useEffect(() => {
    // Only the admin's Add College form needs these.
    if (!isAdmin) return;
    studentsApi
      .countries()
      .then((r) => setCountries(unwrapList<{ id: string; name: string }>(r).items))
      .catch(() => setCountries([]));
  }, [isAdmin]);

  const activeId = active?.id;
  const loadActive = useCallback(async (run: LiveRun) => {
    if (!activeId) return;
    try {
      const detail = unwrapData<StudentDetail>(await studentsApi.getStaff(activeId));
      if (run.isCurrent()) setActive((row) => row && { ...row, ...detail, status: detail.status ?? row.status });
    } catch {
      // keep summary row
    }
  }, [activeId]);
  const reloadActive = useLiveData(loadActive, Boolean(activeId));
  // Only the list says whether a registration is cancelled.
  const activeRow = rows.find((row) => row.id === activeId) ?? active;
  const activeCancelled = isCancelled(activeRow);

  const openCancel = () => {
    setPaidWarning("");
    setCancelOpen(true);
  };

  const handleCancel = async () => {
    if (!active || !cancelReason.trim()) {
      toast.error("Reason is required");
      return;
    }
    setBusyAction(true);
    try {
      await studentsApi.cancelRegistration(active.id, cancelReason.trim(), Boolean(paidWarning));
      toast.success("Registration cancelled");
      setCancelOpen(false);
      setCancelReason("");
      void reload();
      void reloadActive();
    } catch (err) {
      if (err instanceof ApiError && err.code === "CONFIRM_PAID_CANCELLATION") setPaidWarning(err.message);
      else toast.error("Cancel failed", err instanceof Error ? err.message : "Error");
    } finally {
      setBusyAction(false);
    }
  };

  const handleRestore = async () => {
    if (!active) return;
    setBusyAction(true);
    try {
      await studentsApi.restoreRegistration(active.id);
      toast.success("Registration restored");
      void reload();
      void reloadActive();
    } catch (err) {
      toast.error("Restore failed", err instanceof Error ? err.message : "Error");
    } finally {
      setBusyAction(false);
    }
  };

  const handleReviewDoc = async (doc: StudentDocument, decision: "VERIFIED" | "REJECTED") => {
    if (!active) return;
    const reason = (reviewReasons[doc.id] || "").trim();
    if (decision === "REJECTED" && !reason) {
      toast.error("Reason is required to reject a document");
      return;
    }
    setReviewingId(doc.id);
    try {
      await studentsApi.reviewDocument(active.id, doc.id, { decision, reason: reason || undefined });
      toast.success(`Document ${decision.toLowerCase()}`);
      void reloadActive();
    } catch (err) {
      toast.error("Review failed", err instanceof Error ? err.message : "Error");
    } finally {
      setReviewingId("");
    }
  };

  const handleCreateCountry = async () => {
    setBusyAction(true);
    try {
      await studentsApi.createCountry({ name: cName, isoCode: cIso.toUpperCase(), phoneCode: cPhone || undefined });
      toast.success("Country added");
      setCountryOpen(false);
      setCName("");
      setCIso("");
      setCPhone("");
      studentsApi
        .countries()
        .then((r) => setCountries(unwrapList<{ id: string; name: string }>(r).items))
        .catch(() => {});
    } catch (err) {
      toast.error("Failed", err instanceof Error ? err.message : "Error");
    } finally {
      setBusyAction(false);
    }
  };

  const handleCreateCollege = async () => {
    const country = countries.find((c) => c.id === colCountryId);
    if (!colName.trim() || !colCity.trim() || !country) {
      toast.error("College name, city, and country are required");
      return;
    }
    setBusyAction(true);
    try {
      await studentsApi.createCollege({
        name: colName.trim(),
        code: colCode.trim() || null,
        city: colCity.trim(),
        country: country.name,
        countryId: country.id,
      });
      toast.success("College added");
      setCollegeOpen(false);
      setColName("");
      setColCode("");
      setColCity("");
      setColCountryId("");
    } catch (err) {
      toast.error("Failed", err instanceof Error ? err.message : "Error");
    } finally {
      setBusyAction(false);
    }
  };

  const columns: Column<StudentDetail>[] = [
    {
      key: "name",
      header: "Student",
      render: (r) => (
        <div>
          <p className="font-medium text-ink">
            {r.fullName || r.name || [r.firstName, r.lastName].filter(Boolean).join(" ") || "—"}
          </p>
          <p className="text-xs text-ink-muted">{r.email || ""}</p>
        </div>
      ),
    },
    { key: "phone", header: "Phone", render: (r) => r.phone || "—" },
    { key: "status", header: "Status", render: (r) => <StatusBadge status={isCancelled(r) ? "CANCELLED" : r.status} /> },
    { key: "created", header: "Registered", render: (r) => formatDate(r.createdAt) },
    {
      key: "actions",
      header: "Action",
      render: (r) => (
        <Button size="sm" variant="secondary" title="View" aria-label={`View ${r.fullName || r.name || "student"}`} icon={<Eye className="h-4 w-4" />} onClick={() => setActive(r)} />
      ),
    },
  ];

  return (
    <AppShell>
      <PageHeader
        title="Student Records"
        subtitle="Review registered student files, documents, admission letters, and registration status."
        actions={
          isAdmin && (
            <>
              <Button variant="secondary" icon={<Globe className="h-4 w-4" />} onClick={() => setCountryOpen(true)}>
                Add Country
              </Button>
              <Button variant="secondary" icon={<Building2 className="h-4 w-4" />} onClick={() => setCollegeOpen(true)}>
                Add College
              </Button>
            </>
          )
        }
      />

      <div className="mb-4 rounded-card border border-borderline bg-white p-3 shadow-card">
        <div className="relative w-full sm:max-w-xs">
          <Search className="pointer-events-none absolute left-3 top-2.5 h-4 w-4 text-ink-muted" />
          <input
            type="text"
            placeholder="Search student…"
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="h-9 w-full rounded-lg border border-borderline bg-slate-50/70 pl-9 pr-3 text-sm focus:border-brand focus:bg-white focus:outline-none"
          />
        </div>
      </div>

      <DataTable
        columns={columns}
        rows={rows}
        rowKey={(r) => r.id}
        loading={loading}
      />

      <Drawer
        open={Boolean(active)}
        onClose={() => setActive(null)}
        title={active?.fullName || active?.name || [active?.firstName, active?.lastName].filter(Boolean).join(" ") || "Student"}
        subtitle={active?.phone || ""}
        headerExtra={<StatusBadge status={activeCancelled ? "CANCELLED" : activeRow?.status} />}
        width="lg"
      >
        {active && (
          <div className="space-y-5">
            <div className="flex flex-wrap gap-2">
              {activeCancelled
                ? isAdmin && (
                    <Button size="sm" variant="soft" loading={busyAction} icon={<RotateCcw className="h-3.5 w-3.5" />} onClick={handleRestore}>
                      Restore Registration
                    </Button>
                  )
                : canWrite && (
                    <Button size="sm" variant="danger" icon={<XCircle className="h-3.5 w-3.5" />} onClick={openCancel}>
                      Cancel Registration
                    </Button>
                  )}
              {canWrite && <label className="inline-flex cursor-pointer items-center gap-1.5 rounded-lg border border-borderline bg-white px-3 py-1.5 text-xs font-medium text-ink hover:bg-subtle">
                <Upload className="h-3.5 w-3.5" /> Upload Admission Letter
                <input
                  type="file"
                  className="hidden"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    if (!f) return;
                    try {
                      await studentsApi.uploadAdmissionLetter(active.id, f);
                      toast.success("Admission letter uploaded");
                      void reloadActive();
                    } catch (err) {
                      toast.error("Upload failed", err instanceof Error ? err.message : "Error");
                    }
                  }}
                />
              </label>}
            </div>

            <PaymentLinkPanel
              key={active.id}
              student={active}
              canManage={isCounsellor && canReviewDocs && !activeCancelled}
              onChanged={reloadActive}
            />

            <div className="space-y-3">
              {active.documentTypes ? (
                <StudentDocumentUploads key={active.id} student={active} types={active.documentTypes} canUpload={!activeCancelled} onUploaded={reloadActive} />
              ) : (<>
              <h3 className="text-xs font-semibold uppercase tracking-wide text-ink-secondary">
                Documents ({active.documents?.length || 0})
              </h3>
              {(active.documents || []).map((doc) => {
                const st = typeof doc.status === "string" ? doc.status : doc.status?.label || doc.status?.code;
                return (
                  <div key={doc.id} className="rounded-xl border border-borderline p-3.5 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <FileText className="h-4 w-4 text-brand" />
                        <span className="text-sm font-medium text-ink">{doc.fileName || "Document"}</span>
                      </div>
                      <div className="flex items-center gap-2">
                        <StatusBadge status={st} />
                        <a
                          href={`/api/organization/students/${active.id}/documents/${doc.id}/file`}
                          onClick={async (e) => {
                            e.preventDefault();
                            try {
                              await openBlob(`/api/organization/students/${active.id}/documents/${doc.id}/file`);
                            } catch (err) {
                              toast.error("Preview failed", err instanceof Error ? err.message : "Error");
                            }
                          }}
                          className="text-xs font-medium text-brand hover:underline"
                        >
                          Preview
                        </a>
                      </div>
                    </div>
                    {canReviewDocs && (
                      <>
                        <Input
                          placeholder="Rejection reason (required if rejecting)"
                          value={reviewReasons[doc.id] || ""}
                          onChange={(e) => setReviewReasons((p) => ({ ...p, [doc.id]: e.target.value }))}
                        />
                        <div className="flex gap-2">
                          <Button size="sm" variant="soft" loading={reviewingId === doc.id} onClick={() => handleReviewDoc(doc, "VERIFIED")}>Verify</Button>
                          <Button size="sm" variant="danger" disabled={reviewingId === doc.id} onClick={() => handleReviewDoc(doc, "REJECTED")}>Reject</Button>
                        </div>
                      </>
                    )}
                  </div>
                );
              })}
              </>)}
            </div>
          </div>
        )}
      </Drawer>

      <Modal
        open={cancelOpen}
        onClose={() => setCancelOpen(false)}
        title="Cancel Student Registration"
        size="sm"
        footer={
          <>
            <Button variant="secondary" disabled={busyAction} onClick={() => setCancelOpen(false)}>Back</Button>
            <Button variant="danger" loading={busyAction} onClick={handleCancel}>{paidWarning ? "Yes, Cancel Paid Student" : "Confirm Cancellation"}</Button>
          </>
        }
      >
        {paidWarning && <p role="alert" className="mb-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800">{paidWarning}</p>}
        <Textarea label="Cancellation Reason" required maxLength={1000} value={cancelReason} onChange={(e) => setCancelReason(e.target.value)} />
      </Modal>

      <Modal
        open={countryOpen}
        onClose={() => setCountryOpen(false)}
        title="Add Destination Country"
        size="sm"
        footer={
          <>
            <Button variant="secondary" disabled={busyAction} onClick={() => setCountryOpen(false)}>Cancel</Button>
            <Button loading={busyAction} onClick={handleCreateCountry}>Add Country</Button>
          </>
        }
      >
        <div className="space-y-3">
          <Input label="Country Name" required value={cName} onChange={(e) => setCName(e.target.value)} placeholder="Georgia" />
          <Input label="ISO Code (2-3 letters)" required value={cIso} onChange={(e) => setCIso(e.target.value)} placeholder="GE" />
          <Input label="Phone Code" value={cPhone} onChange={(e) => setCPhone(e.target.value)} placeholder="+995" />
        </div>
      </Modal>

      <Modal
        open={collegeOpen}
        onClose={() => setCollegeOpen(false)}
        title="Add College"
        size="sm"
        footer={
          <>
            <Button variant="secondary" disabled={busyAction} onClick={() => setCollegeOpen(false)}>Cancel</Button>
            <Button loading={busyAction} onClick={handleCreateCollege}>Add College</Button>
          </>
        }
      >
        <div className="space-y-3">
          <Input label="College Name" required value={colName} onChange={(e) => setColName(e.target.value)} />
          <Input label="College Code (Optional)" value={colCode} onChange={(e) => setColCode(e.target.value)} />
          <Input label="City" required value={colCity} onChange={(e) => setColCity(e.target.value)} />
          <Select label="Country" required placeholder="Select country" value={colCountryId} onChange={(e) => setColCountryId(e.target.value)} options={countries.map((c) => ({ value: c.id, label: c.name }))} />
        </div>
      </Modal>
    </AppShell>
  );
}
