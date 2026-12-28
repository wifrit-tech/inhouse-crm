"use client";

import React, { useCallback, useState } from "react";
import { AlertTriangle, FileSpreadsheet, Plus } from "lucide-react";
import { PageHeader } from "@/components/layout/PageHeader";
import { Tabs } from "@/components/ui/Tabs";
import { DataTable, type Column } from "@/components/ui/DataTable";
import { Button } from "@/components/ui/Button";
import { Badge, StatusBadge } from "@/components/ui/Badge";
import { Modal } from "@/components/ui/Modal";
import { Input, Select } from "@/components/ui/Input";
import { useToast } from "@/components/ui/ToastProvider";
import { agentsApi } from "@/lib/api";
import { useAuth } from "@/components/AuthProvider";
import { unwrapData, unwrapList } from "@/lib/api-client";
import { formatDate, isValidIndiaPhone } from "@/lib/cn";
import type { StudentDetail } from "@/lib/types";
import { useLiveData, type LiveRun } from "@/lib/useLiveData";

interface RefData {
  agents: Array<{ id: string; name: string }>;
  branches: Array<{ id: string; branchName?: string; name?: string }>;
  states: Array<{ id: string; name: string }>;
  countries: Array<{ id: string; name: string }>;
  colleges: Array<{ id: string; name: string }>;
  admissionEmployees: Array<{ id: string; name: string }>;
  /** Active values of the category bound to the student status field. */
  studentStatuses: Array<{ id: string; label: string }>;
}

/** Shared by the staff page and the Admission portal. The API enforces the same rules. */
export function AgentStudents() {
  const toast = useToast();
  const { session, can } = useAuth();
  const isAdmission = session?.user?.role === "ADMISSION";
  // Admission staff without this permission import to themselves and update only their own students.
  const canManage = can("agents:manage");
  const [tab, setTab] = useState("students");
  const [students, setStudents] = useState<StudentDetail[]>([]);
  const [batches, setBatches] = useState<Array<Record<string, unknown>>>([]);
  const [reviews, setReviews] = useState<Array<Record<string, unknown>>>([]);
  const [ref, setRef] = useState<RefData>({
    agents: [], branches: [], states: [], countries: [], colleges: [], admissionEmployees: [], studentStatuses: [],
  });
  const [loading, setLoading] = useState(true);

  const [addOpen, setAddOpen] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [activeReview, setActiveReview] = useState<Record<string, unknown> | null>(null);
  const [reassignFor, setReassignFor] = useState<StudentDetail | null>(null);
  const [reassignAssignee, setReassignAssignee] = useState("");
  const [reassignReason, setReassignReason] = useState("");
  const [statusFor, setStatusFor] = useState<StudentDetail | null>(null);
  const [statusIdSel, setStatusIdSel] = useState("");
  const [statusRemarks, setStatusRemarks] = useState("");

  // Add student form
  const [firstName, setFirstName] = useState("");
  const [lastName, setLastName] = useState("");
  const [fatherName, setFatherName] = useState("");
  const [phone, setPhone] = useState("");
  const [email, setEmail] = useState("");
  const [dob, setDob] = useState("");
  const [branchId, setBranchId] = useState("");
  const [stateId, setStateId] = useState("");
  const [agentId, setAgentId] = useState("");
  const [countryId, setCountryId] = useState("");
  const [collegeId, setCollegeId] = useState("");
  // Admission staff default to themselves; an admin has to choose someone.
  const [assigneeId, setAssigneeId] = useState(isAdmission ? session!.user.id : "");

  // Import form
  const [csvFile, setCsvFile] = useState<File | null>(null);
  const [defAgentId, setDefAgentId] = useState("");
  const [defAssigneeId, setDefAssigneeId] = useState("");
  const [busy, setBusy] = useState(false);

  const maxDob = new Date(Date.now() - 86400000).toISOString().split("T")[0];

  const load = useCallback(async (run: LiveRun) => {
    if (run.kind === "load") setLoading(true);
    try {
      const [sRes, bRes, rRes, refRes] = await Promise.all([
        agentsApi.listStudents({ page: 1, pageSize: 50 }),
        agentsApi.importBatches({ page: 1, pageSize: 20 }).catch(() => null),
        agentsApi.duplicateReviews({ page: 1, pageSize: 20 }).catch(() => null),
        run.kind === "background" ? null : agentsApi.referenceData().catch(() => null),
      ]);
      if (!run.isCurrent()) return;
      setStudents(unwrapList<StudentDetail>(sRes).items);
      if (bRes) setBatches(unwrapList<Record<string, unknown>>(bRes).items);
      if (rRes) setReviews(unwrapList<Record<string, unknown>>(rRes).items);
      if (refRes) setRef(unwrapData<RefData>(refRes) || ref);
    } catch (err) {
      if (run.kind === "background" || !run.isCurrent()) return;
      toast.error("Failed to load agent students", err instanceof Error ? err.message : "Error");
    } finally {
      if (run.isCurrent()) setLoading(false);
    }
  }, [toast]);

  const reload = useLiveData(load);

  const handleAddStudent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isValidIndiaPhone(phone)) {
      toast.error("Invalid Indian phone number");
      return;
    }
    if (dob >= new Date().toISOString().split("T")[0]) {
      toast.error("Invalid DOB", "Date of birth must be before today.");
      return;
    }
    if (!assigneeId) {
      toast.error("Select an Admission employee");
      return;
    }
    setBusy(true);
    try {
      await agentsApi.createStudent({
        firstName: firstName.trim(),
        lastName: lastName.trim() || null,
        fatherName: fatherName.trim() || null,
        phone: phone.trim(),
        email: email.trim() || null,
        dob,
        branchId,
        stateId,
        agentId,
        countryId: countryId || null,
        collegeId: collegeId || null,
        assignedEmployeeId: assigneeId,
      });
      toast.success("Agent student added", "Ask the student to submit proof of payment.");
      setAddOpen(false);
      void reload();
    } catch (err) {
      toast.error("Failed to add student", err instanceof Error ? err.message : "Error");
    } finally {
      setBusy(false);
    }
  };

  const handleImport = async () => {
    if (!csvFile || !defAgentId) {
      toast.error("CSV file and default agent are required");
      return;
    }
    if (!isAdmission && !defAssigneeId) {
      toast.error("Select an Admission employee");
      return;
    }
    setBusy(true);
    try {
      await agentsApi.importCsv(csvFile, defAgentId, defAssigneeId || undefined);
      toast.success("CSV processed successfully");
      setImportOpen(false);
      setCsvFile(null);
      void reload();
    } catch (err) {
      toast.error("Import failed", err instanceof Error ? err.message : "Error");
    } finally {
      setBusy(false);
    }
  };

  const handleReassign = async () => {
    if (!reassignFor || !reassignAssignee) {
      toast.error("Select an assignee");
      return;
    }
    setBusy(true);
    try {
      await agentsApi.reassignStudent(reassignFor.id, {
        assigneeId: reassignAssignee,
        reason: reassignReason.trim() || null,
      });
      toast.success("Student reassigned");
      setReassignFor(null);
      setReassignAssignee("");
      setReassignReason("");
      void reload();
    } catch (err) {
      toast.error("Reassign failed", err instanceof Error ? err.message : "Error");
    } finally {
      setBusy(false);
    }
  };

  const handleStudentStatus = async () => {
    if (!statusFor || !statusIdSel) {
      toast.error("Select a status");
      return;
    }
    setBusy(true);
    try {
      await agentsApi.updateStudentStatus(statusFor.id, {
        statusId: statusIdSel,
        remarks: statusRemarks.trim() || null,
      });
      toast.success("Student status updated");
      setStatusFor(null);
      setStatusIdSel("");
      setStatusRemarks("");
      void reload();
    } catch (err) {
      toast.error("Status update failed", err instanceof Error ? err.message : "Error");
    } finally {
      setBusy(false);
    }
  };

  const resolveDuplicate = async (decision: "attach" | "reject") => {
    if (!activeReview) return;
    const id = String(activeReview.id);
    setBusy(true);
    try {
      if (decision === "attach") {
        await agentsApi.attachDuplicate(id);
        toast.success("Existing student attached to agent");
      } else {
        await agentsApi.rejectDuplicate(id);
        toast.info("Duplicate row rejected");
      }
      setActiveReview(null);
      void reload();
    } catch (err) {
      toast.error("Resolution failed", err instanceof Error ? err.message : "Error");
      // Someone else may have resolved this row already, so refresh the list.
      void reload();
    } finally {
      setBusy(false);
    }
  };

  const studentColumns: Column<StudentDetail>[] = [
    {
      key: "name",
      header: "Student",
      render: (r) => (
        <div>
          <p className="font-medium text-ink">
            {r.fullName || [r.firstName, r.lastName].filter(Boolean).join(" ") || "—"}
          </p>
          <p className="text-xs text-ink-muted">{r.fatherName ? `S/O ${r.fatherName}` : ""}</p>
        </div>
      ),
    },
    { key: "phone", header: "Phone", render: (r) => r.phone || "—" },
    { key: "dob", header: "DOB", render: (r) => formatDate(r.dob) },
    { key: "agent", header: "Agent", render: (r) => r.agent?.name || "—" },
    { key: "assignee", header: "Assignee", render: (r) => r.agentAdmissionAssignee?.name || r.assignedEmployee?.name || "—" },
    { key: "status", header: "Status", render: (r) => <StatusBadge status={r.status} /> },
    {
      key: "actions",
      header: "Action",
      render: (r) => (
        <div className="flex gap-2">
          {canManage && (
            <Button size="sm" variant="secondary" onClick={(e) => { e.stopPropagation(); setReassignFor(r); }}>
              Reassign
            </Button>
          )}
          <Button size="sm" variant="soft" onClick={(e) => { e.stopPropagation(); setStatusFor(r); }}>
            Status
          </Button>
        </div>
      ),
    },
  ];

  const batchColumns: Column<Record<string, unknown>>[] = [
    { key: "id", header: "Batch", render: (r) => <span className="font-mono text-xs">{String(r.id).slice(0, 10)}</span> },
    { key: "file", header: "File", render: (r) => String(r.sourceFileName || r.fileName || "import.csv") },
    { key: "status", header: "Status", render: (r) => <StatusBadge status={String(r.status || "COMPLETED")} /> },
    { key: "date", header: "Uploaded", render: (r) => formatDate(String(r.createdAt || "")) },
  ];

  const reviewColumns: Column<Record<string, unknown>>[] = [
    { key: "id", header: "Review ID", render: (r) => <span className="font-mono text-xs">{String(r.id).slice(0, 10)}</span> },
    { key: "reason", header: "Match Reason", render: (r) => <Badge tone="amber"><AlertTriangle className="h-3 w-3" /> {String(r.reason || ({ PHONE: "Duplicate Phone", EMAIL: "Duplicate Email", AMBIGUOUS: "Ambiguous Match" } as Record<string, string>)[String(r.matchType || "")] || "Duplicate")}</Badge> },
    {
      key: "action",
      header: "Action",
      render: (r) => (
        <Button size="sm" variant="soft" onClick={(e) => { e.stopPropagation(); setActiveReview(r); }}>
          {r.canResolve === false ? "View" : "Resolve"}
        </Button>
      ),
    },
  ];

  return (
    <>
      <PageHeader
        title="Agent Students"
        subtitle="Track referred students, bulk CSV imports, and resolve duplicate records."
        actions={
          <>
            <Button variant="secondary" icon={<FileSpreadsheet className="h-4 w-4" />} onClick={() => setImportOpen(true)}>
              Import CSV
            </Button>
            {canManage && (
              <Button icon={<Plus className="h-4 w-4" />} onClick={() => setAddOpen(true)}>
                Add Agent Student
              </Button>
            )}
          </>
        }
      />

      <Tabs
        className="mb-4"
        active={tab}
        onChange={setTab}
        items={[
          { id: "students", label: "Agent Students", count: students.length },
          { id: "batches", label: "Import Batches", count: batches.length },
          { id: "duplicates", label: "Duplicate Reviews", count: reviews.length },
        ]}
      />

      {tab === "students" && (
        <DataTable columns={studentColumns} rows={students} rowKey={(r) => r.id} loading={loading} />
      )}
      {tab === "batches" && (
        <DataTable columns={batchColumns} rows={batches} rowKey={(r) => String(r.id)} />
      )}
      {tab === "duplicates" && (
        <DataTable
          columns={reviewColumns}
          rows={reviews}
          rowKey={(r) => String(r.id)}
          emptyTitle="No duplicate reviews pending"
          emptyDescription="All imported rows are clean."
        />
      )}

      {/* Add Student Modal */}
      <Modal
        open={addOpen}
        onClose={() => setAddOpen(false)}
        title="Add Agent Student"
        subtitle="DOB must be in the past; phone uses Indian format."
        size="lg"
        footer={
          <>
            <Button variant="secondary" onClick={() => setAddOpen(false)}>Cancel</Button>
            <Button loading={busy} onClick={handleAddStudent}>Save Student</Button>
          </>
        }
      >
        <form onSubmit={handleAddStudent} className="grid gap-3 sm:grid-cols-2">
          <Input label="First Name" required value={firstName} onChange={(e) => setFirstName(e.target.value)} />
          <Input label="Last Name" value={lastName} onChange={(e) => setLastName(e.target.value)} />
          <Input label="Father Name" value={fatherName} onChange={(e) => setFatherName(e.target.value)} />
          <Input label="Phone (+91)" required value={phone} onChange={(e) => setPhone(e.target.value)} />
          <Input label="Email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} />
          <Input label="Date of Birth" type="date" required max={maxDob} value={dob} onChange={(e) => setDob(e.target.value)} />
          <Select label="Agent" required placeholder="Select agent" value={agentId} onChange={(e) => setAgentId(e.target.value)} options={ref.agents.map((a) => ({ value: a.id, label: a.name }))} />
          <Select label="Branch" required placeholder="Select branch" value={branchId} onChange={(e) => setBranchId(e.target.value)} options={ref.branches.map((b) => ({ value: b.id, label: b.branchName || b.name || b.id }))} />
          <Select label="State" required placeholder="Select state" value={stateId} onChange={(e) => setStateId(e.target.value)} options={ref.states.map((s) => ({ value: s.id, label: s.name }))} />
          <Select label="Country" placeholder="Optional" value={countryId} onChange={(e) => setCountryId(e.target.value)} options={ref.countries.map((c) => ({ value: c.id, label: c.name }))} />
          <Select label="College" placeholder="Optional" value={collegeId} onChange={(e) => setCollegeId(e.target.value)} options={ref.colleges.map((c) => ({ value: c.id, label: c.name }))} />
          <Select label="Assign To" required placeholder="Select Admission employee" value={assigneeId} onChange={(e) => setAssigneeId(e.target.value)} options={ref.admissionEmployees.map((e) => ({ value: e.id, label: e.name }))} />
        </form>
      </Modal>

      {/* CSV Import Modal */}
      <Modal
        open={importOpen}
        onClose={() => setImportOpen(false)}
        title="Import Agent Students CSV"
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setImportOpen(false)}>Cancel</Button>
            <Button loading={busy} onClick={handleImport}>Upload & Process</Button>
          </>
        }
      >
        <div className="space-y-3">
          <Select label="Default Agent" required placeholder="Select agent" value={defAgentId} onChange={(e) => setDefAgentId(e.target.value)} options={ref.agents.map((a) => ({ value: a.id, label: a.name }))} />
          {canManage ? (
            <Select label={isAdmission ? "Assign To (Optional)" : "Assign To"} required={!isAdmission} placeholder={isAdmission ? "Me" : "Select Admission employee"} value={defAssigneeId} onChange={(e) => setDefAssigneeId(e.target.value)} options={ref.admissionEmployees.map((e) => ({ value: e.id, label: e.name }))} />
          ) : (
            <p className="text-xs text-ink-muted">Imported students are assigned to you.</p>
          )}
          <div>
            <label className="text-xs font-medium text-ink">CSV File</label>
            <input type="file" accept=".csv,text/csv" className="mt-1 block text-xs" onChange={(e) => setCsvFile(e.target.files?.[0] || null)} />
          </div>
        </div>
      </Modal>

      {/* Duplicate Review Modal */}
      <Modal
        open={Boolean(activeReview)}
        onClose={() => setActiveReview(null)}
        title="Duplicate Review — Resolve Record"
        subtitle="Compare the existing student record against the incoming CSV row."
        size="lg"
        footer={activeReview?.canResolve === false ? (
          <Button variant="secondary" onClick={() => setActiveReview(null)}>Close</Button>
        ) : (
          <>
            <Button variant="danger" loading={busy} onClick={() => resolveDuplicate("reject")}>Reject Row</Button>
            <Button loading={busy} onClick={() => resolveDuplicate("attach")}>Attach to Existing</Button>
          </>
        )}
      >
        {activeReview && (
          <div className="grid gap-4 sm:grid-cols-2">
            {activeReview.canResolve === false && (
              <p className="rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-800 sm:col-span-2">
                This record is not assigned to you, so you cannot attach or reject it. It stays pending for your organization admin or an Agent manager.
              </p>
            )}
            <div className="rounded-xl border border-borderline bg-slate-50 p-4">
              <p className="mb-2 text-xs font-semibold uppercase text-ink-secondary">Existing Student</p>
              <pre className="whitespace-pre-wrap break-words font-sans text-xs text-ink">
                {JSON.stringify(activeReview.matchedStudent || activeReview.matchedLead || activeReview.existingStudent || activeReview.student || {}, null, 2)}
              </pre>
            </div>
            <div className="rounded-xl border border-amber-200 bg-amber-50/50 p-4">
              <p className="mb-2 text-xs font-semibold uppercase text-amber-800">Incoming CSV Row</p>
              <pre className="whitespace-pre-wrap break-words font-sans text-xs text-ink">
                {JSON.stringify((activeReview.row as { rawValues?: unknown } | undefined)?.rawValues || activeReview.row || activeReview.incomingRow || activeReview.payload || {}, null, 2)}
              </pre>
            </div>
          </div>
        )}
      </Modal>

      {/* Reassign Modal */}
      <Modal
        open={Boolean(reassignFor)}
        onClose={() => setReassignFor(null)}
        title="Reassign Agent Student"
        size="sm"
        footer={
          <>
            <Button variant="secondary" disabled={busy} onClick={() => setReassignFor(null)}>Cancel</Button>
            <Button loading={busy} onClick={handleReassign}>Reassign</Button>
          </>
        }
      >
        <div className="space-y-3">
          <Select label="New Assignee" required placeholder="Select assignee" value={reassignAssignee} onChange={(e) => setReassignAssignee(e.target.value)} options={ref.admissionEmployees.map((a) => ({ value: a.id, label: a.name }))} />
          <Input label="Reason (Optional)" value={reassignReason} onChange={(e) => setReassignReason(e.target.value)} />
        </div>
      </Modal>

      {/* Status Update Modal */}
      <Modal
        open={Boolean(statusFor)}
        onClose={() => setStatusFor(null)}
        title="Update Student Status"
        size="sm"
        footer={
          <>
            <Button variant="secondary" disabled={busy} onClick={() => setStatusFor(null)}>Cancel</Button>
            <Button loading={busy} onClick={handleStudentStatus}>Update Status</Button>
          </>
        }
      >
        <div className="space-y-3">
          <Select label="Status" required placeholder="Select status" value={statusIdSel} onChange={(e) => setStatusIdSel(e.target.value)} options={ref.studentStatuses.map((s) => ({ value: s.id, label: s.label }))} />
          {!ref.studentStatuses.length && (
            <p className="text-xs text-amber-700">
              {isAdmission
                ? "No student statuses are set up yet. Ask your organization admin to add them."
                : "No student statuses are set up yet. In Organization Hub → Lookups, add values under a category such as student_status, then bind the student.status field to that category."}
            </p>
          )}
          <Input label="Remarks (Optional)" value={statusRemarks} onChange={(e) => setStatusRemarks(e.target.value)} />
        </div>
      </Modal>
    </>
  );
}
