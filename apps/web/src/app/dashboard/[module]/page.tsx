"use client";
import { isValidElement, useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { useParams, useRouter } from "next/navigation";
import { LookupsPanel } from "../../../components/lookups-panel";
import { assignableRolesForWorkspace } from "@crm/shared/roles";
import {
  workspaceApi,
  WorkspaceError,
  type Employee,
  type EmployeePermissions,
  type FieldBinding,
  type FollowUp,
  type Lead,
  type LookupValue,
  type RoleData,
  type DynamicImportFormValues,
  type DynamicImportWizardStep,
} from "../../../lib/crm-workspace";
import LeadImportWizard from "../../../components/lead-import-wizard";
import { useConfirm, useToast, safeUserMessage } from "../../../components/ui";

const titleByModule: Record<string, string> = {
  leads: "Leads",
  "follow-ups": "Follow-ups",
  lookups: "Lookups",
  reports: "Reports",
  imports: "Lead imports",
  employees: "Employees",
  roles: "Roles & permissions",
  security: "Account security",
  sessions: "Sessions",
};
const leadStatuses = [
  "NEW",
  "CONTACTED",
  "QUALIFIED",
  "FOLLOW_UP",
  "CONVERTED",
  "LOST",
];
const sources = [
  "MANUAL",
  "WEBSITE",
  "ADS",
  "WHATSAPP",
  "META_ADS",
  "REFERRAL",
  "OTHER",
];
const purposes = [
  "COURSE_ENQUIRY",
  "ADMISSION",
  "FEES_PRICING",
  "DEMO_REQUEST",
  "CALLBACK_REQUEST",
  "OTHER",
];
const followUpTypes = ["CALL", "EMAIL", "WHATSAPP", "MEETING", "SECOND_CALL"];
const outcomes = [
  "CALL_PICKUP",
  "SWITCH_OFF",
  "NOT_REACHABLE",
  "NOT_ANSWERING",
  "NUMBER_DOES_NOT_EXIST",
  "INCOMING_NOT_AVAILABLE",
  "LEAD_DECLINE",
  "OTHER",
];
const card = "rounded-xl border border-slate-200 bg-white p-5 shadow-sm";
const input =
  "mt-1 min-h-10 w-full rounded-lg border border-slate-300 bg-white px-3 py-2.5 text-sm outline-none focus-visible:border-teal-600 focus-visible:ring-2 focus-visible:ring-teal-100 read-only:bg-slate-50 read-only:text-slate-700 disabled:cursor-not-allowed disabled:bg-slate-50 disabled:text-slate-600";
const button =
  "inline-flex min-h-10 items-center justify-center rounded-lg bg-[#167c78] px-4 py-2.5 text-sm font-semibold text-white hover:bg-[#126b68] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50";
const secondary =
  "inline-flex min-h-10 items-center justify-center rounded-lg border border-slate-300 bg-white px-3 py-2 text-sm font-medium hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600 focus-visible:ring-offset-2 disabled:cursor-not-allowed disabled:opacity-50";
const empty = (text: string) => (
  <div className="py-12 text-center">
    <p className="font-medium text-slate-700">{text}</p>
    <p className="mt-1 text-sm text-slate-500">
      Try adjusting your filters or add a new record.
    </p>
  </div>
);
const formatDate = (value?: string | null) =>
  value ? new Date(value).toLocaleString() : "—";
const label = (value?: string | null) =>
  value
    ? value
        .replaceAll("_", " ")
        .toLowerCase()
        .replace(/\b\w/g, (letter) => letter.toUpperCase())
    : "—";
const hasGrant = (permissions: Record<string, string>, permission: string) =>
  Boolean(permissions[permission] && permissions[permission] !== "NONE");
const unwrapList = <T,>(value: unknown): T[] =>
  Array.isArray(value)
    ? (value as T[])
    : value &&
        typeof value === "object" &&
        Array.isArray((value as { items?: unknown }).items)
      ? (value as { items: T[] }).items
      : [];

export default function WorkspaceModulePage() {
  const confirm = useConfirm();
  const toast = useToast();
  const params = useParams<{ module: string }>();
  const router = useRouter();
  const sectionKey = params.module;
  const [leads, setLeads] = useState<Lead[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [editingEmployee, setEditingEmployee] = useState<EmployeePermissions | null>(null);
  const [permissionDraft, setPermissionDraft] = useState<string[]>([]);
  const [followUps, setFollowUps] = useState<FollowUp[]>([]);
  const [roles, setRoles] = useState<RoleData | null>(null);
  const [workspaceType, setWorkspaceType] = useState<string>();
  const [lookupValues, setLookupValues] = useState<LookupValue[]>([]);
  const [fieldBindings, setFieldBindings] = useState<FieldBinding[]>([]);
  const [jobs, setJobs] = useState<Record<string, unknown>[]>([]);
  const [sessions, setSessions] = useState<Record<string, unknown>[]>([]);
  const [stats, setStats] = useState<Record<string, unknown> | null>(null);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [search, setSearch] = useState("");
  const [searchInput, setSearchInput] = useState("");
  const [showLeadForm, setShowLeadForm] = useState(false);
  const [selected, setSelected] = useState<string[]>([]);
  const [leadForm, setLeadForm] = useState({
    name: "",
    phone: "",
    email: "",
    course: "",
    source: "",
    purpose: "COURSE_ENQUIRY",
    purposeNote: "",
    campaign: "",
  });
  const [editingLead, setEditingLead] = useState<Lead | null>(null);
  const [leadEditMode, setLeadEditMode] = useState(false);
  const [editValues, setEditValues] = useState({
    name: "",
    phone: "",
    email: "",
    course: "",
    source: "MANUAL",
    campaign: "",
    purpose: "COURSE_ENQUIRY",
    purposeNote: "",
  });
  const [activityLead, setActivityLead] = useState<string | null>(null);
  const [activityItems, setActivityItems] = useState<Record<string, unknown>[]>(
    [],
  );
  const [statusValue, setStatusValue] = useState("CONTACTED");
  const [bulkStatusValue, setBulkStatusValue] = useState("CONTACTED");
  const [lostReason, setLostReason] = useState("");
  const [assignee, setAssignee] = useState("");
  const [followLead, setFollowLead] = useState("");
  const [followType, setFollowType] = useState("CALL");
  const [followWhen, setFollowWhen] = useState("");
  const [activeFollowUp, setActiveFollowUp] = useState<FollowUp | null>(null);
  const [followMode, setFollowMode] = useState<"complete" | "reschedule">(
    "complete",
  );
  const [rescheduleWhen, setRescheduleWhen] = useState("");
  const [outcome, setOutcome] = useState("CALL_PICKUP");
  const [outcomeReason, setOutcomeReason] = useState("");
  const [followUpNotes, setFollowUpNotes] = useState("");
  const [invite, setInvite] = useState({
    email: "",
    role: "",
    customRoleId: "",
  });
  const [csvFile, setCsvFile] = useState<File | null>(null);
  const csvInputRef = useRef<HTMLInputElement>(null);

  const [dryRun, setDryRun] = useState(false);
  const [jobId, setJobId] = useState("");
  const [jobDetail, setJobDetail] = useState<Record<string, unknown> | null>(
    null,
  );
  const [permissions, setPermissions] = useState<Record<string, string>>({});
  const hasPermission = (permission: string) =>
    Boolean(permissions[permission] && permissions[permission] !== "NONE");

  const openEmployeePermissions = async (employee: Employee) => {
    setBusy(true);
    setError("");
    try {
      const result = await workspaceApi.employeePermissions(employee.id);
      if (!result.data) throw new Error("Could not load employee permissions.");
      setEditingEmployee(result.data);
      setPermissionDraft(result.data.permissions.filter((item) => item.effective).map((item) => item.permission));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not load employee permissions.");
    } finally {
      setBusy(false);
    }
  };

  const saveEmployeePermissionDraft = async (reset = false) => {
    if (!editingEmployee) return;
    setBusy(true);
    setError("");
    try {
      const result = await workspaceApi.saveEmployeePermissions(editingEmployee.employee.id, reset ? [] : permissionDraft, reset);
      if (!result.data) throw new Error("Could not save employee permissions.");
      setEditingEmployee(result.data);
      setPermissionDraft(result.data.permissions.filter((item) => item.effective).map((item) => item.permission));
      setNotice(reset ? "Permissions reset to role defaults." : "Employee permissions saved.");
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Could not save employee permissions.");
    } finally {
      setBusy(false);
    }
  };

  const [jobIdWizard, setJobIdWizard] = useState("");
  const [stepWizard, setStepWizard] =
    useState<DynamicImportWizardStep>("upload");
  const [formWizard, setFormWizard] = useState<DynamicImportFormValues>({
    schemaVersion: 2,
    mode: "dynamic",
    stage: "draft",
    headers: [],
    rows: [],
    mapping: null,
    requiredFields: ["phone", "source", "branch"],
    phoneValidation: "INDIAN_STANDARD",
    duplicateMode: "SKIP",
    defaultAssignedToId: null,
    dryRun: false,
    warnings: [],
  });
  const [errorWizard, setErrorWizard] = useState("");
  const [noticeWizard, setNoticeWizard] = useState("");

  const load = useCallback(async () => {
    try {
      const profile = await workspaceApi.currentUser();
      const grants = profile.data?.permissions ?? {};
      setPermissions(grants);
      setWorkspaceType(profile.data?.workspaceType);
      if (sectionKey === "leads") {
        const [leadResult, employeeResult] = await Promise.allSettled([
          workspaceApi.listLeads(search),
          hasGrant(grants, "leads:assign")
            ? workspaceApi.assignableCounsellors()
            : hasGrant(grants, "users:manage")
              ? workspaceApi.employees()
              : Promise.resolve(null),
        ]);
        if (leadResult.status === "fulfilled")
          setLeads(unwrapList<Lead>(leadResult.value.data));
        else throw leadResult.reason;
        if (employeeResult.status === "fulfilled" && employeeResult.value)
          setEmployees(unwrapList<Employee>(employeeResult.value.data));
      } else if (sectionKey === "follow-ups")
        setFollowUps(
          unwrapList<FollowUp>((await workspaceApi.listFollowUps()).data),
        );
      else if (sectionKey === "lookups") {
        if (!hasGrant(grants, "lookups:read")) return;
        const results = await Promise.allSettled([
          workspaceApi.lookupValues("includeInactive=false"),
          workspaceApi.fieldBindings(),
        ]);
        if (results[0].status === "fulfilled")
          setLookupValues(unwrapList<LookupValue>(results[0].value.data));
        else throw results[0].reason;
        if (results[1].status === "fulfilled")
          setFieldBindings(unwrapList<FieldBinding>(results[1].value.data));
        else setFieldBindings([]);
      } else if (sectionKey === "reports")
        setStats(
          ((await workspaceApi.leadStats()).data as Record<string, unknown>) ??
            {},
        );
      else if (sectionKey === "employees") {
        const results = await Promise.allSettled([
          workspaceApi.employees(),
          workspaceApi.roles(),
        ]);
        if (results[0].status === "fulfilled")
          setEmployees(unwrapList<Employee>(results[0].value.data));
        else throw results[0].reason;
        if (results[1].status === "fulfilled")
          setRoles(results[1].value.data as RoleData);
        else setRoles(null);
      } else if (sectionKey === "roles") {
        const results = await Promise.allSettled([
          workspaceApi.roles(),
          workspaceApi.employees(),
        ]);
        if (results[0].status === "fulfilled")
          setRoles(results[0].value.data as RoleData);
        else throw results[0].reason;
        if (results[1].status === "fulfilled")
          setEmployees(unwrapList<Employee>(results[1].value.data));
      } else if (sectionKey === "imports")
        setJobs(
          unwrapList<Record<string, unknown>>(
            (await workspaceApi.importJobs()).data,
          ),
        );
      else if (sectionKey === "sessions")
        setSessions(
          unwrapList<Record<string, unknown>>(
            (await workspaceApi.sessions()).data,
          ),
        );
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "Could not load this page. Please try again.",
      );
    } finally {
      setLoading(false);
    }
  }, [sectionKey, search]);
  useEffect(() => {
    const timer = window.setTimeout(() => {
      setLoading(true);
      setError("");
      void load();
    }, 0);
    return () => window.clearTimeout(timer);
  }, [load]);
  useEffect(() => {
    let active = true;
    const refreshPermissions = () => {
      void workspaceApi
        .currentUser()
        .then((profile) => {
          if (active) setPermissions(profile.data?.permissions ?? {});
        })
        .catch(() => {});
    };
    window.addEventListener("focus", refreshPermissions);
    return () => {
      active = false;
      window.removeEventListener("focus", refreshPermissions);
    };
  }, []);

  useEffect(() => {
    if (
      !jobId ||
      !["QUEUED", "PROCESSING"].includes(
        String(jobDetail?.status ?? "").toUpperCase(),
      )
    )
      return;
    let active = true;
    const refreshImport = async () => {
      try {
        const result = await workspaceApi.importJob(jobId);
        if (!active) return;
        const job = result.data as Record<string, unknown>;
        setJobDetail(job);
        const status = String(job.status ?? "").toUpperCase();
        if (!["COMPLETED", "COMPLETED_WITH_ERRORS", "FAILED"].includes(status))
          return;
        setJobs((current) =>
          current.map((item) =>
            item.id === jobId ? { ...item, ...job } : item,
          ),
        );
        const created = Number(job.created ?? 0);
        const updated = Number(job.updated ?? 0);
        const skipped = Number(job.skipped ?? 0);
        const failed = Number(job.failed ?? 0);
        if (status === "FAILED") {
          setError(
            "The import job failed before it could finish. Open its details for row errors.",
          );
        } else if (job.validated !== undefined && job.validated !== null) {
          const validated = Number(job.validated);
          if (validated === 0 && (failed > 0 || skipped > 0)) {
            setError(
              `Dry run finished without valid rows: ${skipped} skipped, ${failed} failed. Review the row reasons below.`,
            );
          } else {
            setNotice(
              `Dry run complete: ${validated} rows validated. No leads were created.`,
            );
          }
        } else if (created + updated === 0 && (failed > 0 || skipped > 0)) {
          setError(
            `Import finished without creating or updating leads: ${skipped} skipped, ${failed} failed. Review the row reasons below.`,
          );
        } else {
          setNotice(
            `Import complete: ${created} created, ${updated} updated, ${skipped} skipped, ${failed} failed.`,
          );
        }
      } catch (reason) {
        if (active)
          setError(
            reason instanceof Error
              ? reason.message
              : "Could not refresh import status.",
          );
      }
    };
    void refreshImport();
    const timer = window.setInterval(() => void refreshImport(), 1500);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [jobDetail?.status, jobId]);

  useEffect(() => {
    if (
      !jobIdWizard ||
      !["QUEUED", "PROCESSING"].includes(
        String(formWizard.stage ?? "").toUpperCase(),
      )
    )
      return;
    let active = true;
    const refreshWizardImport = async () => {
      try {
        const result = await workspaceApi.importJob(jobIdWizard);
        if (!active) return;
        const job = result.data as Record<string, unknown>;
        setFormWizard((prev) => ({ ...prev, stage: String(job.status ?? "") as DynamicImportFormValues["stage"] }));
        const status = String(job.status ?? "").toUpperCase();
        if (!["COMPLETED", "COMPLETED_WITH_ERRORS", "FAILED"].includes(status))
          return;
        setNoticeWizard(
          `Import complete: ${Number(job.created ?? 0)} created, ${Number(job.updated ?? 0)} updated, ${Number(job.skipped ?? 0)} skipped, ${Number(job.failed ?? 0)} failed.`,
        );
      } catch (reason) {
        if (active)
          setErrorWizard(
            reason instanceof Error
              ? reason.message
              : "Could not refresh import status.",
          );
      }
    };
    void refreshWizardImport();
    const timer = window.setInterval(() => void refreshWizardImport(), 1500);
    return () => {
      active = false;
      window.clearInterval(timer);
    };
  }, [jobIdWizard, formWizard.stage]);

  async function runAction(
    action: () => Promise<unknown>,
    success: string,
  ): Promise<boolean> {
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await action();
      setNotice(success);
      toast({ title: success, tone: "success" });
      setLoading(true);
      await load();
      return true;
    } catch (reason) {
      const status = reason instanceof WorkspaceError ? reason.status : 0;
      const message = safeUserMessage(reason instanceof Error ? reason.message : undefined, "The action could not be completed.");
      setError(`${message}${status === 403 ? " Ask an organization administrator to grant this role permission." : ""}`);
      toast({ title: message, tone: "error" });
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function createLead(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    if (leadForm.phone && !/^\+?[0-9][0-9\s().-]{5,19}$/.test(leadForm.phone.trim())) { setError("Enter a valid international phone number."); return; }
    const body = {
      name: leadForm.name,
      phone: leadForm.phone || undefined,
      email: leadForm.email || undefined,
      course: leadForm.course || undefined,
      source: leadForm.source,
      purpose: leadForm.purpose,
      purposeNote:
        leadForm.purpose === "OTHER" ? leadForm.purposeNote : undefined,
      campaign: leadForm.campaign || undefined,
      status: "NEW",
    };
    await runAction(async () => {
      await workspaceApi.createLead(body);
      setShowLeadForm(false);
      setLeadForm({
        name: "",
        phone: "",
        email: "",
        course: "",
        source: "MANUAL",
        purpose: "COURSE_ENQUIRY",
        purposeNote: "",
        campaign: "",
      });
    }, "Lead added successfully.");
  }
  function beginEdit(lead: Lead, edit = true) {
    setError("");
    setEditingLead(lead);
    setLeadEditMode(edit && hasPermission("leads:update"));
    setEditValues({
      name: lead.name,
      phone: lead.phone ?? "",
      email: lead.email ?? "",
      course: lead.course ?? "",
      source: lead.source ?? "MANUAL",
      campaign: lead.campaign ?? "",
      purpose: lead.purpose,
      purposeNote: lead.purposeNote ?? "",
    });
    setStatusValue(lead.status);
    setLostReason(
      (lead as Lead & { lostReason?: string | null }).lostReason ?? "",
    );
  }
  async function saveLead(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    if (!editingLead) return;
    if (!editValues.name.trim()) {
      setError("Enter a name for this lead.");
      return;
    }
    if (!editValues.phone.trim() && !editValues.email.trim()) {
      setError("Enter a phone number or email address.");
      return;
    }
    if (editValues.phone && !/^\+?[0-9][0-9\s().-]{5,19}$/.test(editValues.phone.trim())) {
      setError("Enter a valid international phone number.");
      return;
    }
    if (statusValue === "LOST" && !lostReason.trim()) {
      setError("Add a reason before marking this lead as lost.");
      return;
    }
    const body = {
      name: editValues.name,
      phone: editValues.phone || null,
      email: editValues.email || null,
      course: editValues.course || null,
      source: editValues.source,
      campaign: editValues.campaign || null,
      purpose: editValues.purpose,
      purposeNote:
        editValues.purpose === "OTHER" ? editValues.purposeNote : null,
      status: statusValue,
      ...(statusValue === "LOST" ? { lostReason } : {}),
    };
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const updated = await workspaceApi.updateLead(editingLead.id, body);
      const savedLead = updated.data ?? { ...editingLead, ...body };
      setLeads((current) =>
        current.map((lead) => (lead.id === editingLead.id ? savedLead : lead)),
      );
      setEditingLead(null);
      setLeadEditMode(false);
      setNotice("Lead updated successfully.");
    } catch (reason) {
      const status = reason instanceof WorkspaceError ? reason.status : 0;
      setError(
        reason instanceof Error
          ? `${reason.message}${status === 403 ? " Ask an organization administrator to grant this role permission." : ""}`
          : "The lead could not be updated.",
      );
    } finally {
      setBusy(false);
    }
  }
  const closeLeadDetails = useCallback(async () => {
    const changed =
      leadEditMode &&
      editingLead &&
      (editValues.name !== editingLead.name ||
        editValues.phone !== (editingLead.phone ?? "") ||
        editValues.email !== (editingLead.email ?? "") ||
        editValues.course !== (editingLead.course ?? "") ||
        editValues.source !== (editingLead.source ?? "MANUAL") ||
        editValues.campaign !== (editingLead.campaign ?? "") ||
        editValues.purpose !== editingLead.purpose ||
        editValues.purposeNote !== (editingLead.purposeNote ?? "") ||
        statusValue !== editingLead.status ||
        lostReason !==
          ((editingLead as Lead & { lostReason?: string | null }).lostReason ??
            ""));
    if (changed && !(await confirm({ title: "Discard changes", description: "Discard your unsaved changes?" }))) return;
    setEditingLead(null);
    setLeadEditMode(false);
    setError("");
  }, [confirm, editValues, editingLead, leadEditMode, lostReason, statusValue]);
  useEffect(() => {
    if (!editingLead) return;
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape" && !busy) closeLeadDetails();
    };
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [busy, closeLeadDetails, editingLead]);
  async function bulkAssign() {
    if (!selected.length || !assignee) return;
    await runAction(async () => {
      await workspaceApi.bulkAssignLeads(selected, assignee);
      setSelected([]);
    }, "Lead assignment updated.");
  }
  async function bulkStatus() {
    if (!selected.length) return;
    await runAction(async () => {
      await workspaceApi.bulkUpdateLeadStatus(selected, bulkStatusValue);
      setSelected([]);
    }, "Lead statuses updated.");
  }
  async function schedule(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!followLead || !followWhen) return;
    await runAction(async () => {
      await workspaceApi.scheduleFollowUp(followLead, {
        type: followType,
        scheduledAt: new Date(followWhen).toISOString(),
      });
      setFollowWhen("");
    }, "Follow-up scheduled.");
  }

  async function submitLeadImport(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const selectedFile = csvInputRef.current?.files?.[0] ?? csvFile;
    if (!selectedFile) {
      setError("Choose a CSV file before starting the import.");
      return;
    }
    if (!dryRun && !hasPermission("leads:create")) {
      setError("You need lead creation permission to start an import.");
      return;
    }
    setBusy(true);
    setError("");
    setNotice("");
    try {
      const result = await workspaceApi.uploadLeads(selectedFile, dryRun);
      const data =
        result.data && typeof result.data === "object"
          ? (result.data as Record<string, unknown>)
          : {};
      const newJobId = String(data.jobId ?? "");
      if (!newJobId)
        throw new Error("The upload was accepted without an import job ID.");
      setJobId(newJobId);
      setJobDetail({ id: newJobId, status: "QUEUED" });
      setCsvFile(null);
      if (csvInputRef.current) csvInputRef.current.value = "";
      setNotice(
        "Import queued. Waiting for the worker to finish and report row results.",
      );
      const jobsResult = await workspaceApi.importJobs();
      setJobs(unwrapList<Record<string, unknown>>(jobsResult.data));
    } catch (reason) {
      setError(
        reason instanceof Error
          ? reason.message
          : "The import could not be started.",
      );
    } finally {
      setBusy(false);
    }
  }

  function handleCsvSelection(event: React.SyntheticEvent<HTMLInputElement>) {
    const file = event.currentTarget.files?.[0] ?? null;
    setCsvFile(file);
    if (file) setError("");
  }

  const importErrors = Array.isArray(jobDetail?.errors)
    ? (jobDetail.errors as Record<string, unknown>[])
    : [];
  const pageTitle = titleByModule[sectionKey] ?? "Workspace";
  return (
    <main className="mx-auto max-w-7xl p-5 md:p-9">
      <div className="mb-6 flex flex-wrap items-end justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-[.14em] text-teal-700">
            WORKSPACE
          </p>
          <h1 className="mt-1 text-3xl font-semibold tracking-tight">
            {pageTitle}
          </h1>
        </div>
        {sectionKey === "leads" && (
          <div className="flex gap-2">
            {hasPermission("leads:export") && (
              <button
                className={secondary}
                disabled={busy}
                onClick={() =>
                  void workspaceApi
                    .exportLeads(search)
                    .catch((reason) =>
                      setError(
                        reason instanceof Error
                          ? reason.message
                          : "Lead export failed.",
                      ),
                    )
                }
              >
                Export CSV
              </button>
            )}
            {hasPermission("leads:import") && (
              <Link className={secondary} href="/dashboard/imports">
                Import CSV
              </Link>
            )}
            <button
              disabled={!hasPermission("leads:create")}
              className={button}
              onClick={() => setShowLeadForm((value) => !value)}
            >
              {showLeadForm ? "Close form" : "+ Add lead"}
            </button>
          </div>
        )}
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
      {sectionKey === "leads" && (
        <section className="space-y-5">
          {showLeadForm && (
            <form onSubmit={createLead} className={card}>
              <div className="mb-4">
                <h2 className="font-semibold">New lead</h2>
                <p className="mt-1 text-sm text-slate-500">
                  Add the contact and enquiry details to your pipeline.
                </p>
              </div>
              <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
                <Field title="Full name">
                  <input
                    required
                    className={input}
                    value={leadForm.name}
                    onChange={(e) =>
                      setLeadForm((v) => ({ ...v, name: e.target.value }))
                    }
                    placeholder="e.g. Aisha Mehta"
                  />
                </Field>
                <Field title="Phone number">
                  <input
                    required={!leadForm.email}
                    type="tel"
                    autoComplete="tel"
                    className={input}
                    value={leadForm.phone}
                    onChange={(e) =>
                      setLeadForm((v) => ({ ...v, phone: e.target.value }))
                    }
                    placeholder="9876543210"
                  />
                </Field>
                <Field title="Email">
                  <input
                    required={!leadForm.phone}
                    type="email"
                    className={input}
                    value={leadForm.email}
                    onChange={(e) =>
                      setLeadForm((v) => ({ ...v, email: e.target.value }))
                    }
                    placeholder="aisha@example.com"
                  />
                </Field>
                <Field title="Course of interest">
                  <input
                    className={input}
                    value={leadForm.course}
                    onChange={(e) =>
                      setLeadForm((v) => ({ ...v, course: e.target.value }))
                    }
                    placeholder="e.g. Data Analytics"
                  />
                </Field>
                <Field title="How did they find you?">
                  <select
                    className={input}
                    value={leadForm.source}
                    onChange={(e) =>
                      setLeadForm((v) => ({ ...v, source: e.target.value }))
                    }
                  >
                    <option value="">Choose a source</option>
                    {sources.map((value) => (
                      <option key={value} value={value}>
                        {label(value)}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field title="Enquiry type">
                  <select
                    className={input}
                    value={leadForm.purpose}
                    onChange={(e) =>
                      setLeadForm((v) => ({ ...v, purpose: e.target.value }))
                    }
                  >
                    {purposes.map((value) => (
                      <option key={value} value={value}>
                        {label(value)}
                      </option>
                    ))}
                  </select>
                </Field>
                <Field title="Campaign (optional)">
                  <input
                    className={input}
                    value={leadForm.campaign}
                    onChange={(e) =>
                      setLeadForm((v) => ({ ...v, campaign: e.target.value }))
                    }
                    placeholder="Campaign name"
                  />
                </Field>
                {leadForm.purpose === "OTHER" && (
                  <Field title="Tell us more">
                    <input
                      required
                      className={input}
                      value={leadForm.purposeNote}
                      onChange={(e) =>
                        setLeadForm((v) => ({
                          ...v,
                          purposeNote: e.target.value,
                        }))
                      }
                    />
                  </Field>
                )}
              </div>
              <div className="mt-5 flex justify-end gap-2">
                <button
                  type="button"
                  className={secondary}
                  onClick={() => setShowLeadForm(false)}
                >
                  Cancel
                </button>
                <button
                  disabled={busy || !hasPermission("leads:create")}
                  className={button}
                >
                  {busy ? "Saving…" : "Save lead"}
                </button>
              </div>
            </form>
          )}
          {editingLead && (
            <div
              className="fixed inset-0 z-50 flex items-center justify-center overflow-y-auto bg-slate-950/40 p-3 sm:p-6"
              onMouseDown={(event) => {
                if (!busy && event.target === event.currentTarget)
                  closeLeadDetails();
              }}
            >
              <form
                onSubmit={saveLead}
                role="dialog"
                aria-modal="true"
                aria-labelledby="lead-details-title"
                className="my-auto max-h-[calc(100dvh-1.5rem)] w-full max-w-3xl overflow-y-auto rounded-xl border border-slate-200 bg-white p-4 shadow-xl sm:max-h-[calc(100dvh-3rem)] sm:p-6"
              >
                <div className="mb-5 flex items-start justify-between gap-3">
                  <div>
                    <h2 id="lead-details-title" className="font-semibold">
                      {leadEditMode
                        ? `Update ${editingLead.name}`
                        : editingLead.name}
                    </h2>
                    <p className="mt-1 text-xs text-slate-500">
                      {leadEditMode
                        ? "Update the lead details and pipeline status."
                        : "Lead details"}
                    </p>
                  </div>
                  <button
                    type="button"
                    className={secondary}
                    disabled={busy}
                    onClick={closeLeadDetails}
                  >
                    Close
                  </button>
                </div>
                {error && (
                  <p
                    role="alert"
                    className="mb-4 rounded-lg border border-rose-200 bg-rose-50 px-3 py-2 text-sm text-rose-700"
                  >
                    {error}
                  </p>
                )}
                <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                  <Field title="Name">
                    <input
                      required
                      className={input}
                      readOnly={!leadEditMode}
                      value={editValues.name}
                      onChange={(e) =>
                        setEditValues((v) => ({ ...v, name: e.target.value }))
                      }
                    />
                  </Field>
                  <Field title="Phone">
                    <input
                      className={input}
                      type="tel"
                      required={!editValues.email}
                      readOnly={!leadEditMode}
                      pattern="(?:\+?91[- ]?)?[6-9][0-9]{9}"
                      title="Enter a valid Indian phone number"
                      value={editValues.phone}
                      onChange={(e) =>
                        setEditValues((v) => ({ ...v, phone: e.target.value }))
                      }
                    />
                  </Field>
                  <Field title="Email">
                    <input
                      type="email"
                      className={input}
                      required={!editValues.phone}
                      readOnly={!leadEditMode}
                      value={editValues.email}
                      onChange={(e) =>
                        setEditValues((v) => ({ ...v, email: e.target.value }))
                      }
                    />
                  </Field>
                  <Field title="Course">
                    <input
                      className={input}
                      readOnly={!leadEditMode}
                      value={editValues.course}
                      onChange={(e) =>
                        setEditValues((v) => ({ ...v, course: e.target.value }))
                      }
                    />
                  </Field>
                  <Field title="Source">
                    <select
                      className={input}
                      disabled={!leadEditMode}
                      value={editValues.source}
                      onChange={(e) =>
                        setEditValues((v) => ({ ...v, source: e.target.value }))
                      }
                    >
                      {!sources.includes(editValues.source) && (
                        <option value={editValues.source}>
                          {label(editValues.source)}
                        </option>
                      )}
                      {sources.map((value) => (
                        <option key={value}>{value}</option>
                      ))}
                    </select>
                  </Field>
                  <Field title="Campaign">
                    <input
                      className={input}
                      readOnly={!leadEditMode}
                      value={editValues.campaign}
                      onChange={(e) =>
                        setEditValues((v) => ({
                          ...v,
                          campaign: e.target.value,
                        }))
                      }
                    />
                  </Field>
                  <Field title="Enquiry type">
                    <select
                      className={input}
                      disabled={!leadEditMode}
                      value={editValues.purpose}
                      onChange={(e) =>
                        setEditValues((v) => ({
                          ...v,
                          purpose: e.target.value,
                        }))
                      }
                    >
                      {purposes.map((value) => (
                        <option key={value}>{value}</option>
                      ))}
                    </select>
                  </Field>
                  <Field title="Status">
                    <select
                      className={input}
                      disabled={!leadEditMode}
                      value={statusValue}
                      onChange={(e) => setStatusValue(e.target.value)}
                    >
                      {statusValue === "INVALID" && (
                        <option value="INVALID">Invalid</option>
                      )}
                      {leadStatuses.map((value) => (
                        <option
                          key={value}
                          value={value}
                          disabled={
                            value === "LOST" &&
                            !hasPermission("leads:mark-lost")
                          }
                        >
                          {label(value)}
                        </option>
                      ))}
                    </select>
                  </Field>
                  {editValues.purpose === "OTHER" && (
                    <Field title="Enquiry details">
                      <input
                        required
                        className={input}
                        readOnly={!leadEditMode}
                        value={editValues.purposeNote}
                        onChange={(e) =>
                          setEditValues((v) => ({
                            ...v,
                            purposeNote: e.target.value,
                          }))
                        }
                      />
                    </Field>
                  )}
                  {statusValue === "LOST" && (
                    <Field title="Reason for closing">
                      <input
                        required
                        className={input}
                        readOnly={!leadEditMode}
                        value={lostReason}
                        onChange={(e) => setLostReason(e.target.value)}
                        placeholder="Add a short reason"
                      />
                    </Field>
                  )}
                </div>
                <div className="mt-4 grid gap-3 rounded-lg bg-slate-50 p-3 text-sm sm:grid-cols-2">
                  <p>
                    <span className="font-medium text-slate-600">
                      Assigned to:
                    </span>{" "}
                    {editingLead.assignedTo?.name ??
                      employees.find(
                        (employee) => employee.id === editingLead.assignedToId,
                      )?.name ??
                      (editingLead.assignedToId
                        ? "Assigned teammate"
                        : "Unassigned")}
                  </p>
                  <p>
                    <span className="font-medium text-slate-600">Created:</span>{" "}
                    {formatDate(editingLead.createdAt)}
                  </p>
                  <p>
                    <span className="font-medium text-slate-600">
                      Next follow-up:
                    </span>{" "}
                    {formatDate(editingLead.nextFollowUpAt)}
                  </p>
                  <p className="break-all">
                    <span className="font-medium text-slate-600">Lead ID:</span>{" "}
                    {editingLead.id}
                  </p>
                  {editingLead.status === "LOST" && (
                    <p>
                      <span className="font-medium text-slate-600">
                        Lost reason:
                      </span>{" "}
                      {lostReason || "—"}
                    </p>
                  )}
                  {editingLead.status === "LOST" && (
                    <p>
                      <span className="font-medium text-slate-600">
                        Closed:
                      </span>{" "}
                      {formatDate(
                        (editingLead as Lead & { lostAt?: string | null })
                          .lostAt,
                      )}
                    </p>
                  )}
                </div>
                <div className="mt-5 flex flex-wrap justify-end gap-2">
                  <button
                    type="button"
                    className={secondary}
                    disabled={busy}
                    onClick={closeLeadDetails}
                  >
                    Cancel
                  </button>
                  {hasPermission("leads:update") &&
                    (leadEditMode ? (
                      <button disabled={busy} className={button}>
                        {busy ? "Saving…" : "Save changes"}
                      </button>
                    ) : (
                      <button
                        type="button"
                        className={button}
                        onClick={() => setLeadEditMode(true)}
                      >
                        Edit
                      </button>
                    ))}
                </div>
              </form>
            </div>
          )}
          <section className={card}>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="font-semibold">Lead pipeline</h2>
                <p className="mt-1 text-xs text-slate-500">
                  {leads.length} leads in your current view
                </p>
              </div>
              <form
                className="flex gap-2"
                onSubmit={(e) => {
                  e.preventDefault();
                  setLoading(true);
                  setSearch(searchInput);
                }}
              >
                <input
                  className="w-56 rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  value={searchInput}
                  onChange={(e) => setSearchInput(e.target.value)}
                  placeholder="Search name, phone, email…"
                />
                <button className={secondary}>Search</button>
              </form>
            </div>
            {selected.length > 0 && (
              <div className="mt-4 flex flex-wrap items-center gap-2 rounded-lg bg-teal-50 p-3">
                <span className="mr-2 text-sm font-medium">
                  {selected.length} selected
                </span>
                {hasPermission("leads:assign") && (
                  <>
                    <select
                      disabled={!hasPermission("leads:assign")}
                      className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                      value={assignee}
                      onChange={(e) => setAssignee(e.target.value)}
                    >
                      <option value="">Assign to teammate…</option>
                      {employees
                        .filter((employee) => employee.role === "COUNSELLOR")
                        .map((employee) => (
                          <option key={employee.id} value={employee.id}>
                            {employee.name}
                          </option>
                        ))}
                    </select>
                    <button
                      disabled={
                        busy || !assignee || !hasPermission("leads:assign")
                      }
                      className={secondary}
                      onClick={() => void bulkAssign()}
                    >
                      Assign
                    </button>
                  </>
                )}
                <select
                  disabled={!hasPermission("leads:update")}
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  value={bulkStatusValue}
                  onChange={(e) => setBulkStatusValue(e.target.value)}
                >
                  {leadStatuses
                    .filter((value) => value !== "LOST")
                    .map((value) => (
                      <option
                        key={value}
                        value={value}
                        disabled={
                          value === "LOST" && !hasPermission("leads:mark-lost")
                        }
                      >
                        {label(value)}
                      </option>
                    ))}
                </select>
                <button
                  disabled={busy || !hasPermission("leads:update")}
                  className={secondary}
                  onClick={() => void bulkStatus()}
                >
                  Update status
                </button>
              </div>
            )}
            {loading ? (
              <div className="py-12 text-center text-sm text-slate-500">
                Loading leads…
              </div>
            ) : leads.length === 0 ? (
              empty("No leads found")
            ) : (
              <div className="mt-4 overflow-x-auto">
                <table className="w-full min-w-[760px] text-left text-sm">
                  <thead className="bg-slate-50 text-xs uppercase tracking-wide text-slate-500">
                    <tr>
                      <th className="w-10 p-3">
                        <input
                          aria-label="Select all leads"
                          type="checkbox"
                          checked={
                            selected.length > 0 &&
                            selected.length === leads.length
                          }
                          onChange={(e) =>
                            setSelected(
                              e.target.checked
                                ? leads.map((lead) => lead.id)
                                : [],
                            )
                          }
                        />
                      </th>
                      <th className="p-3">Lead</th>
                      <th className="p-3">Enquiry</th>
                      <th className="p-3">Source</th>
                      <th className="p-3">Status</th>
                      <th className="p-3">Assigned to</th>
                      <th className="p-3">Actions</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-slate-100">
                    {leads.map((lead) => (
                      <tr key={lead.id} className="hover:bg-slate-50/70">
                        <td className="p-3">
                          <input
                            aria-label={`Select ${lead.name || lead.phone}`}
                            type="checkbox"
                            checked={selected.includes(lead.id)}
                            onChange={(e) =>
                              setSelected((current) =>
                                e.target.checked
                                  ? [...current, lead.id]
                                  : current.filter((id) => id !== lead.id),
                              )
                            }
                          />
                        </td>
                        <td className="p-3">
                          <button
                            type="button"
                            className="min-h-8 text-left font-medium text-teal-800 underline-offset-2 hover:underline focus-visible:rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-teal-600"
                            onClick={() => beginEdit(lead, false)}
                          >
                            {lead.name || lead.phone}
                          </button>
                          <p className="mt-0.5 text-xs text-slate-500">
                            {lead.phone || lead.email || "No contact info"}
                          </p>
                        </td>
                        <td className="p-3">
                          <p>{label(lead.purpose)}</p>
                          <p className="text-xs text-slate-500">
                            {lead.course || "Course not specified"}
                          </p>
                        </td>
                        <td className="p-3 text-slate-600">
                          {label(lead.source)}
                        </td>
                        <td className="p-3">
                          <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs font-medium">
                            {label(lead.status)}
                          </span>
                        </td>
                        <td className="p-3 text-slate-600">
                          {lead.assignedTo?.name ??
                            employees.find(
                              (employee) => employee.id === lead.assignedToId,
                            )?.name ??
                            (lead.assignedToId
                              ? "Assigned teammate"
                              : "Unassigned")}
                        </td>
                        <td className="p-3">
                          <div className="flex gap-2">
                            <Link
                              className="text-xs font-semibold text-indigo-700"
                              href={`/dashboard/leads/detail/${encodeURIComponent(lead.id)}`}
                            >
                              Details
                            </Link>
                            <button
                              className="text-xs font-semibold text-teal-700"
                              disabled={!hasPermission("leads:update")}
                              onClick={() => beginEdit(lead)}
                            >
                              Edit
                            </button>
                            <button
                              className="text-xs font-semibold text-slate-600"
                              disabled={!hasPermission("leads:update")}
                              onClick={() => {
                                setFollowLead(lead.id);
                                document
                                  .getElementById("schedule-follow-up")
                                  ?.scrollIntoView({ behavior: "smooth" });
                              }}
                            >
                              Follow-up
                            </button>
                            <button
                              className="text-xs font-semibold text-slate-600"
                              onClick={async () => {
                                setActivityLead(lead.id);
                                try {
                                  const data = (
                                    await workspaceApi.leadActivities(lead.id)
                                  ).data;
                                  setActivityItems(
                                    unwrapList<Record<string, unknown>>(data),
                                  );
                                } catch (reason) {
                                  setError(
                                    reason instanceof Error
                                      ? reason.message
                                      : "Could not load lead activity.",
                                  );
                                }
                              }}
                            >
                              Activity
                            </button>
                          </div>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
            {activityLead && (
              <div className="mt-4 rounded-lg bg-slate-50 p-4">
                <div className="flex items-center justify-between">
                  <h3 className="font-medium">Lead activity</h3>
                  <button
                    className="text-sm text-slate-500"
                    onClick={() => setActivityLead(null)}
                  >
                    Close
                  </button>
                </div>
                {activityItems.length === 0 ? (
                  <p className="mt-2 text-sm text-slate-500">
                    No activity recorded yet.
                  </p>
                ) : (
                  <div className="mt-3 space-y-2">
                    {activityItems.map((activity, index) => (
                      <div
                        key={String(activity.id ?? index)}
                        className="flex justify-between gap-4 rounded bg-white p-3 text-sm"
                      >
                        <span>
                          {label(String(activity.type ?? "Activity"))}
                        </span>
                        <span className="text-xs text-slate-500">
                          {formatDate(String(activity.createdAt ?? ""))}
                        </span>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </section>
          <form id="schedule-follow-up" onSubmit={schedule} className={card}>
            <h2 className="font-semibold">Schedule a follow-up</h2>
            <p className="mt-1 text-sm text-slate-500">
              Choose a lead and the next contact date.
            </p>
            <div className="mt-4 grid gap-4 sm:grid-cols-3">
              <Field title="Lead">
                <select
                  required
                  className={input}
                  value={followLead}
                  onChange={(e) => setFollowLead(e.target.value)}
                >
                  <option value="">Select a lead…</option>
                  {leads.map((lead) => (
                    <option key={lead.id} value={lead.id}>
                      {lead.name || lead.phone}
                    </option>
                  ))}
                </select>
              </Field>
              <Field title="Contact method">
                <select
                  className={input}
                  value={followType}
                  onChange={(e) => setFollowType(e.target.value)}
                >
                  {followUpTypes.map((value) => (
                    <option key={value} value={value}>
                      {label(value)}
                    </option>
                  ))}
                </select>
              </Field>
              <Field title="Date and time">
                <input
                  required
                  type="datetime-local"
                  className={input}
                  value={followWhen}
                  onChange={(e) => setFollowWhen(e.target.value)}
                />
              </Field>
            </div>
            <div className="mt-4 flex justify-end">
              <button
                disabled={busy || !hasPermission("leads:update")}
                className={button}
              >
                Schedule follow-up
              </button>
            </div>
          </form>
        </section>
      )}

      {sectionKey === "follow-ups" && (
        <section className={card}>
          <div className="mb-4">
            <h2 className="font-semibold">Upcoming and overdue follow-ups</h2>
            <p className="mt-1 text-sm text-slate-500">
              Keep every promised contact on track.
            </p>
          </div>
          {loading ? (
            <Loading />
          ) : followUps.length === 0 ? (
            empty("You’re all caught up")
          ) : (
            <div className="space-y-3">
              {followUps.map((item) => (
                <div
                  key={item.id}
                  className="flex flex-wrap items-center gap-4 rounded-lg border border-slate-100 p-4"
                >
                  <span className="grid size-10 place-items-center rounded-lg bg-amber-50 text-amber-700">
                    ◷
                  </span>
                  <div className="min-w-48 flex-1">
                    <p className="font-medium">
                      {item.lead?.name ?? `Lead ${item.leadId}`}
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      {label(item.type)} · {formatDate(item.scheduledAt)} ·{" "}
                      {label(item.status)}
                    </p>
                  </div>
                  {item.status === "PENDING" && (
                    <div className="flex gap-2">
                      <button
                        disabled={!hasPermission("leads:update")}
                        className={secondary}
                        onClick={() => {
                          setFollowMode("complete");
                          setActiveFollowUp(item);
                        }}
                      >
                        Mark complete
                      </button>
                      <button
                        disabled={!hasPermission("leads:update")}
                        className={secondary}
                        onClick={() => {
                          setFollowMode("reschedule");
                          setActiveFollowUp(item);
                        }}
                      >
                        Reschedule
                      </button>
                      <button
                        disabled={!hasPermission("leads:update")}
                        className="rounded-lg px-3 py-2 text-sm font-medium text-rose-700 hover:bg-rose-50"
                        onClick={async () => {
                          if (await confirm({ title: "Cancel follow-up", description: "Cancel this follow-up?" }))
                            void runAction(
                              () =>
                                workspaceApi.updateFollowUp(
                                  item.leadId,
                                  item.id,
                                  { action: "CANCEL" },
                                ),
                              "Follow-up cancelled.",
                            );
                        }}
                      >
                        Cancel
                      </button>
                    </div>
                  )}
                </div>
              ))}
            </div>
          )}
          {activeFollowUp && (
            <form
              className="mt-5 rounded-lg bg-slate-50 p-4"
              onSubmit={async (e) => {
                e.preventDefault();
                if (followMode === "reschedule") {
                  await runAction(async () => {
                    await workspaceApi.updateFollowUp(
                      activeFollowUp.leadId,
                      activeFollowUp.id,
                      {
                        action: "RESCHEDULE",
                        scheduledAt: new Date(rescheduleWhen).toISOString(),
                      },
                    );
                    setActiveFollowUp(null);
                  }, "Follow-up rescheduled.");
                } else {
                  const body = {
                    action: "COMPLETE",
                    callOutcome: outcome,
                    ...(outcome === "OTHER" ? { outcomeReason } : {}),
                    ...(followUpNotes ? { notes: followUpNotes } : {}),
                  };
                  await runAction(async () => {
                    await workspaceApi.updateFollowUp(
                      activeFollowUp.leadId,
                      activeFollowUp.id,
                      body,
                    );
                    setActiveFollowUp(null);
                  }, "Follow-up marked complete.");
                }
              }}
            >
              <h3 className="font-medium">
                {followMode === "reschedule"
                  ? "Choose a new date and time"
                  : "How did the contact go?"}
              </h3>
              <div className="mt-3 flex flex-wrap gap-3">
                {followMode === "reschedule" ? (
                  <input
                    required
                    type="datetime-local"
                    className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    value={rescheduleWhen}
                    onChange={(e) => setRescheduleWhen(e.target.value)}
                  />
                ) : (
                  <select
                    className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                    value={outcome}
                    onChange={(e) => setOutcome(e.target.value)}
                  >
                    {outcomes.map((value) => (
                      <option
                        key={value}
                        value={value}
                        disabled={
                          value === "LEAD_DECLINE" &&
                          !hasPermission("leads:mark-lost")
                        }
                      >
                        {label(value)}
                      </option>
                    ))}
                  </select>
                )}
                <button
                  disabled={
                    busy ||
                    !hasPermission("leads:update") ||
                    (followMode === "complete" &&
                      outcome === "LEAD_DECLINE" &&
                      !hasPermission("leads:mark-lost"))
                  }
                  className={button}
                >
                  {followMode === "reschedule"
                    ? "Save new time"
                    : "Save result"}
                </button>
                <button
                  type="button"
                  className={secondary}
                  onClick={() => setActiveFollowUp(null)}
                >
                  Close
                </button>
              </div>
            </form>
          )}
        </section>
      )}

      {sectionKey === "lookups" && (
        <LookupsPanel
          values={lookupValues}
          bindings={fieldBindings}
          loading={loading}
          busy={busy}
          canManage={hasPermission("lookups:manage")}
          onAction={runAction}
        />
      )}

      {sectionKey === "reports" && <Reports loading={loading} stats={stats} />}

      {sectionKey === "employees" && (
        <div className="grid items-start gap-5 xl:grid-cols-[1.4fr_1fr]">
          <section className={card}>
            <h2 className="font-semibold">Your team</h2>
            <p className="mt-1 text-sm text-slate-500">
              Organization members and invitation status
            </p>
            {loading ? (
              <Loading />
            ) : employees.length === 0 ? (
              empty("No team members to show")
            ) : (
              <div className="mt-4 divide-y divide-slate-100">
                {employees.map((employee) => (
                  <div
                    key={employee.id}
                    className="flex items-center gap-3 py-3"
                  >
                    <span className="grid size-10 place-items-center rounded-full bg-sky-50 font-semibold text-sky-800">
                      {employee.name.slice(0, 1).toUpperCase()}
                    </span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium">
                        {employee.name}
                      </p>
                      <p className="truncate text-xs text-slate-500">
                        {employee.email}
                      </p>
                    </div>
                    <span className="text-xs text-slate-600">
                      {employee.customRole?.name ?? label(employee.role)}
                    </span>
                    <span className="rounded-full bg-slate-100 px-2 py-1 text-xs">
                      {label(employee.status)}
                    </span>
                    {hasPermission("roles:manage") && employee.role !== "CRM_ORGANIZATION_ADMIN" && (
                      <button type="button" className={secondary} disabled={busy} onClick={() => void openEmployeePermissions(employee)}>
                        Permissions
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}
          </section>
          {editingEmployee && (
            <section className={`${card} xl:col-span-2`} aria-label="Employee permissions">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="font-semibold">{editingEmployee.employee.name}</h2>
                  <p className="mt-1 text-sm text-slate-600">{editingEmployee.employee.email} · {label(editingEmployee.employee.role)} · {label(editingEmployee.employee.status)}</p>
                </div>
                <div className="flex gap-2">
                  <button type="button" className={secondary} disabled={busy} onClick={() => void saveEmployeePermissionDraft(true)}>Reset to role default</button>
                  <button type="button" className={button} disabled={busy} onClick={() => void saveEmployeePermissionDraft()}>Save permissions</button>
                  <button type="button" className={secondary} disabled={busy} onClick={() => setEditingEmployee(null)}>Close</button>
                </div>
              </div>
              <div className="mt-4 divide-y divide-slate-100">
                {Object.entries(editingEmployee.permissions.reduce<Record<string, typeof editingEmployee.permissions>>((groups, item) => {
                  const sectionName = item.permission.split(":")[0] ?? "other";
                  (groups[sectionName] ??= []).push(item);
                  return groups;
                }, {})).map(([sectionName, items]) => (
                  <div key={sectionName} className="py-4">
                    <h3 className="text-sm font-semibold capitalize text-slate-800">{sectionName.replaceAll("_", " ")}</h3>
                    <div className="mt-3 grid gap-2 sm:grid-cols-2 xl:grid-cols-3">
                      {items.map((item) => {
                        const enabled = permissionDraft.includes(item.permission);
                        return (
                          <label key={item.permission} className="flex cursor-pointer items-center gap-2 rounded-lg border border-slate-200 px-3 py-2 text-sm text-slate-700">
                            <input type="checkbox" checked={enabled} onChange={() => setPermissionDraft((current) => enabled ? current.filter((value) => value !== item.permission) : [...current, item.permission])} className="accent-teal-600" />
                            <span>{label(item.permission.replace(":", " "))}</span>
                          </label>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </section>
          )}
          <form
            className={card}
            onSubmit={async (e) => {
              e.preventDefault();
              const body = invite.customRoleId
                ? { email: invite.email, customRoleId: invite.customRoleId }
                : { email: invite.email, role: invite.role };
              await runAction(async () => {
                await workspaceApi.inviteEmployee(body);
                setInvite({ email: "", role: "", customRoleId: "" });
              }, "Invitation sent. Ask the teammate to check their email.");
            }}
          >
            <h2 className="font-semibold">Invite a teammate</h2>
            <p className="mt-1 text-sm text-slate-500">
              They’ll receive an email with a secure link to join.
            </p>
            <Field title="Work email">
              <input
                required
                type="email"
                className={input}
                value={invite.email}
                onChange={(e) =>
                  setInvite((v) => ({ ...v, email: e.target.value }))
                }
                placeholder="teammate@company.com"
              />
            </Field>
            <Field title="Role">
              <select
                required
                className={input}
                value={
                  invite.customRoleId
                    ? `custom:${invite.customRoleId}`
                    : invite.role
                }
                onChange={(e) =>
                  setInvite((v) =>
                    e.target.value.startsWith("custom:")
                      ? {
                          ...v,
                          role: "",
                          customRoleId: e.target.value.slice(7),
                        }
                      : { ...v, role: e.target.value, customRoleId: "" },
                  )
                }
              >
                <option value="">Choose a role…</option>
                {(
                  roles?.permissions
                    .filter((item) => item.role !== "CRM_ORGANIZATION_ADMIN")
                    .map((item) => item.role) ?? [
                    ...assignableRolesForWorkspace(workspaceType),
                  ]
                ).map((role) => (
                  <option key={role} value={role}>
                    {label(role)}
                  </option>
                ))}
                {roles?.customRoles.map((item) => (
                  <option key={item.id} value={`custom:${item.id}`}>
                    {item.name} (custom)
                  </option>
                ))}
              </select>
              {!roles && (
                <p className="mt-1 text-xs text-slate-500">
                  Custom role choices require role settings access.
                </p>
              )}
              {followMode === "complete" && outcome === "OTHER" && (
                <input
                  required
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  value={outcomeReason}
                  onChange={(event) => setOutcomeReason(event.target.value)}
                  placeholder="Describe the outcome"
                />
              )}
              {followMode === "complete" && (
                <input
                  className="rounded-lg border border-slate-300 px-3 py-2 text-sm"
                  value={followUpNotes}
                  onChange={(event) => setFollowUpNotes(event.target.value)}
                  placeholder="Add a note (optional)"
                />
              )}
            </Field>
            <button
              disabled={busy || !hasPermission("users:manage")}
              className={`${button} mt-4 w-full`}
            >
              {busy ? "Sending…" : "Send invitation"}
            </button>
            <p className="mt-3 text-xs text-slate-500">
              In local development, use configured SMTP or a local mail catcher
              to receive the link. The link is not shown on this page.
            </p>
          </form>
        </div>
      )}

      {sectionKey === "roles" && (
        <RolesPanel
          roles={roles}
          employees={employees}
          loading={loading}
          busy={busy}
          canAssignUsers={hasPermission("users:manage")}
          onAction={runAction}
        />
      )}

      {sectionKey === "imports" && (
        <div className="grid items-start gap-5 xl:grid-cols-[1fr_1.3fr]">
          <form className={card} onSubmit={submitLeadImport}>
            <h2 className="font-semibold">Import leads from CSV</h2>
            <p className="mt-1 text-sm text-slate-500">
              Upload a file up to 5 MB to import it, or select dry run to
              validate rows without creating leads.
            </p>
            <a
              className="mt-2 inline-block text-sm font-medium text-teal-700 underline"
              download="lead-import-sample.csv"
              href={`data:text/csv;charset=utf-8,${encodeURIComponent("Phone Number,Lead Source,State,Branch,Full Name,Parent Name,Date of Birth,Gender,Neet Score,H.S Score,H.S PassYear,Address,Alternative No.,Email,Enquiry Date\r\n,Example Source,Example State,Example Branch,,,,,,,,,,,\r\n")}`}
            >
              Download template
            </a>
            <a
              className="mt-2 ml-4 inline-block text-sm font-medium text-teal-700 underline"
              href="/api/crm/leads/import/reference-data"
            >
              Download reference data
            </a>
            <p className="mt-1 text-xs text-slate-500">
              Required: Phone Number, Lead Source or Lead Source Id, State or
              State Id, Branch or Branch Id. Template placeholders are
              intentionally invalid. Dates accept YYYY-MM-DD or DD-MM-YYYY;
              values such as 03/04/2026 are rejected. Blank Enquiry Date
              defaults to today.
            </p>
            <label className="mt-5 block text-sm font-medium">
              CSV file
              <input
                required
                ref={csvInputRef}
                type="file"
                accept=".csv"
                className="mt-2 block w-full rounded-lg border border-slate-300 p-2 text-sm"
                onChange={handleCsvSelection}
                onInput={handleCsvSelection}
              />
              <span
                className="mt-1 block text-xs text-slate-500"
                aria-live="polite"
              >
                {csvFile ? `Selected file: ${csvFile.name}` : "No file chosen"}
              </span>
            </label>
            <label className="mt-4 flex items-center gap-2 text-sm">
              <input
                type="checkbox"
                checked={dryRun}
                onChange={(e) => setDryRun(e.target.checked)}
              />{" "}
              Validate only (dry run)
            </label>
            <button
              disabled={
                busy || !csvFile || (!dryRun && !hasPermission("leads:create"))
              }
              className={`${button} mt-5 w-full`}
            >
              {busy ? "Uploading…" : dryRun ? "Validate CSV" : "Import CSV"}
            </button>
            {!dryRun && !hasPermission("leads:create") && (
              <p className="mt-2 text-xs text-amber-700" role="status">
                Lead creation permission is required for imports.
              </p>
            )}
          </form>
          <LeadImportWizard
            step={stepWizard}
            setStep={setStepWizard}
            form={formWizard}
            setForm={setFormWizard}
            error={errorWizard}
            setError={setErrorWizard}
            notice={noticeWizard}
            setNotice={setNoticeWizard}
            jobId={jobIdWizard}
            onJobIdChange={setJobIdWizard}
          />
          <section className={card}>
            <h2 className="font-semibold">Recent imports</h2>
            <p className="mt-1 text-sm text-slate-500">
              View the progress and results of your CSV uploads.
            </p>
            {loading ? (
              <Loading />
            ) : jobs.length === 0 ? (
              empty("No imports yet")
            ) : (
              <div className="mt-4 space-y-2">
                {jobs.map((job, index) => (
                  <button
                    key={String(job.id ?? index)}
                    onClick={async () => {
                      const id = String(job.id ?? "");
                      if (!id) return;
                      setJobId(id);
                      try {
                        setJobDetail(
                          (await workspaceApi.importJob(id)).data as Record<
                            string,
                            unknown
                          >,
                        );
                      } catch (reason) {
                        setError(
                          reason instanceof Error
                            ? reason.message
                            : "Could not open import details.",
                        );
                      }
                    }}
                    className="flex w-full items-center justify-between rounded-lg border border-slate-100 p-3 text-left hover:bg-slate-50"
                  >
                    <span>
                      <span className="block text-sm font-medium">
                        {String(
                          job.sourceFileName ?? job.fileName ?? "Lead import",
                        )}
                      </span>
                      <span className="mt-1 block text-xs text-slate-500">
                        {formatDate(String(job.createdAt ?? ""))}
                      </span>
                    </span>
                    <span className="text-xs font-medium">
                      {label(String(job.status ?? "PROCESSING"))} ›
                    </span>
                  </button>
                ))}
              </div>
            )}
            {jobDetail && (
              <div className="mt-4 rounded-lg bg-slate-50 p-4">
                <div className="flex items-center justify-between">
                  <h3 className="font-medium">Import details</h3>
                  <button
                    className="text-sm text-slate-500"
                    onClick={() => setJobDetail(null)}
                  >
                    Close
                  </button>
                </div>
                <p className="mt-2 text-sm">{String(jobDetail.status ?? "")}</p>
                <p className="mt-1 text-xs text-slate-500">Job ID: {jobId}</p>
                <button
                  className="mt-3 text-sm font-medium text-teal-700 hover:underline"
                  onClick={() =>
                    void workspaceApi
                      .downloadImportErrors(jobId)
                      .then(() => setNotice("Import error file downloaded."))
                      .catch((reason) =>
                        setError(
                          reason instanceof Error
                            ? reason.message
                            : "Could not download import errors.",
                        ),
                      )
                  }
                >
                  Download row errors
                </button>
                <div className="mt-3 grid grid-cols-2 gap-2 text-xs">
                  {(
                    [
                      "total",
                      "imported",
                      "created",
                      "updated",
                      "skipped",
                      "failed",
                      "validated",
                    ] as const
                  )
                    .filter(
                      (key) =>
                        jobDetail[key] !== undefined && jobDetail[key] !== null,
                    )
                    .map((key) => (
                      <p key={key} className="rounded bg-white p-2">
                        {label(key)}: {String(jobDetail[key])}
                      </p>
                    ))}
                </div>
                {Array.isArray(jobDetail.warnings) &&
                  jobDetail.warnings.length > 0 && (
                    <div
                      className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-xs"
                      aria-live="polite"
                    >
                      <h4 className="font-medium">
                        Import warnings ({jobDetail.warnings.length})
                      </h4>
                      {jobDetail.warnings.slice(0, 50).map((warning, index) => (
                        <p key={`${index}-${String(warning)}`} className="mt-1">
                          {String(warning)}
                        </p>
                      ))}
                    </div>
                  )}
                {importErrors.length > 0 && (
                  <div className="mt-4 space-y-2" aria-live="polite">
                    <h4 className="text-sm font-medium">
                      Row issues (
                      {String(jobDetail.errorsTotal ?? importErrors.length)})
                    </h4>
                    {importErrors.map((issue, index) => (
                      <div
                        key={`${String(issue.rowNumber ?? index)}-${index}`}
                        className="rounded-lg border border-amber-200 bg-white p-3 text-xs"
                      >
                        <p className="font-medium">
                          Row {String(issue.rowNumber ?? "?")}
                          {issue.name ? ` · ${String(issue.name)}` : ""} ·{" "}
                          {label(String(issue.status ?? "FAILED"))}
                        </p>
                        <p className="mt-1 text-slate-600">
                          {String(
                            issue.message ?? "This row could not be imported.",
                          )}
                        </p>
                        {Boolean(issue.field) && (
                          <p className="mt-1 text-slate-500">
                            Field: {String(issue.field)}
                          </p>
                        )}
                      </div>
                    ))}
                    {Number(jobDetail.errorsTotal ?? 0) >
                      importErrors.length && (
                      <p className="text-xs text-slate-500">
                        Showing the first {importErrors.length} row issues.
                        Download the error file for all rows.
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}
          </section>
        </div>
      )}

      {sectionKey === "sessions" && (
        <section className={card}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 className="font-semibold">Signed-in devices</h2>
              <p className="mt-1 text-sm text-slate-500">
                Review active sessions and sign out devices you no longer use.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              {hasPermission("security:mfa") && (
                <Link
                  href="/dashboard/security/mfa"
                  className="self-center text-sm font-medium text-teal-700"
                >
                  MFA settings →
                </Link>
              )}
              <button
                disabled={!hasPermission("security:sessions")}
                className={secondary}
                onClick={() =>
                  void runAction(
                    () => workspaceApi.refreshSession(),
                    "Your session has been renewed.",
                  )
                }
              >
                Renew session
              </button>
              <button
                disabled={!hasPermission("security:sessions")}
                className="rounded-lg border border-rose-200 px-3 py-2 text-sm font-medium text-rose-700 hover:bg-rose-50 disabled:opacity-50"
                onClick={async () => {
                  if (await confirm({ title: "Sign out all devices", description: "Sign out all devices, including this one? You will need to sign in again." }))
                    void workspaceApi
                      .revokeAllSessions()
                      .then(() => router.push("/login"))
                      .catch((reason) =>
                        setError(
                          reason instanceof Error
                            ? reason.message
                            : "Could not sign out devices.",
                        ),
                      );
                }}
              >
                Sign out all
              </button>
            </div>
          </div>
          {loading ? (
            <Loading />
          ) : sessions.length === 0 ? (
            empty("No sessions found")
          ) : (
            <div className="mt-4 divide-y divide-slate-100">
              {sessions.map((session, index) => (
                <div
                  key={String(session.id ?? index)}
                  className="flex flex-wrap items-center gap-3 py-4"
                >
                  <span className="grid size-10 place-items-center rounded-lg bg-slate-100">
                    ▣
                  </span>
                  <div className="flex-1">
                    <p className="text-sm font-medium">
                      {session.current
                        ? "This device"
                        : String(session.userAgent ?? "Signed-in device")}
                    </p>
                    <p className="mt-1 text-xs text-slate-500">
                      Signed in {formatDate(String(session.signedInAt ?? ""))}
                      {session.current ? " · Current session" : ""}
                    </p>
                  </div>
                  {!session.current && (
                    <button
                      disabled={!hasPermission("security:sessions")}
                      className={secondary}
                      onClick={async () => {
                        if (await confirm({ title: "Sign out device", description: "Sign out this device?" }))
                          void runAction(
                            () =>
                              workspaceApi.revokeSession(String(session.id)),
                            "Session signed out.",
                          );
                      }}
                    >
                      Sign out
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </section>
      )}

      {sectionKey === "security" && (
        <section className={`${card} max-w-3xl`}>
          <h2 className="font-semibold">Protect your account</h2>
          <p className="mt-1 text-sm text-slate-500">
            Add an extra sign-in step and review where your account is active.
          </p>
          <div className="mt-5 grid gap-3 sm:grid-cols-2">
            {hasPermission("security:mfa") && (
              <Link
                href="/dashboard/security/mfa"
                className="rounded-lg border border-slate-200 p-4 hover:border-teal-500"
              >
                <span className="text-lg">◈</span>
                <p className="mt-2 font-medium">Multi-factor authentication</p>
                <p className="mt-1 text-xs text-slate-500">
                  Set up an authenticator app and recovery codes.
                </p>
              </Link>
            )}
            {hasPermission("security:sessions") ? (
              <Link
                href="/dashboard/sessions"
                className="rounded-lg border border-slate-200 p-4 hover:border-teal-500"
              >
                <span className="text-lg">▣</span>
                <p className="mt-2 font-medium">Active sessions</p>
                <p className="mt-1 text-xs text-slate-500">
                  View devices signed in to your account.
                </p>
              </Link>
            ) : (
              <div
                aria-disabled="true"
                className="cursor-not-allowed rounded-lg border border-slate-200 p-4 opacity-50"
              >
                <p className="font-medium">Active sessions</p>
                <p className="mt-1 text-xs text-slate-500">
                  View devices signed in to your account.
                </p>
              </div>
            )}
            <Link
              href="/forgot-password"
              className="rounded-lg border border-slate-200 p-4 hover:border-teal-500"
            >
              <span className="text-lg">⌑</span>
              <p className="mt-2 font-medium">Change forgotten password</p>
              <p className="mt-1 text-xs text-slate-500">
                Request a secure reset link by email.
              </p>
            </Link>
            <Link
              href="/accept-invite?token="
              className="rounded-lg border border-slate-200 p-4 hover:border-teal-500"
            >
              <span className="text-lg">↗</span>
              <p className="mt-2 font-medium">Accept an invitation</p>
              <p className="mt-1 text-xs text-slate-500">
                Open the invitation link you received by email.
              </p>
            </Link>
          </div>
        </section>
      )}

      {!titleByModule[sectionKey] && (
        <section className={card}>
          <h2 className="font-semibold">This section isn’t available</h2>
          <p className="mt-1 text-sm text-slate-500">
            This workspace only shows features currently supported by your CRM.
          </p>
        </section>
      )}
    </main>
  );
}

function Field({
  title,
  children,
}: {
  title: string;
  children: React.ReactNode;
}) {
  return (
    <label className="block text-sm font-medium text-slate-700">
      {title}{isValidElement<{ required?: boolean }>(children) && children.props.required && <span className="ml-1 text-rose-700" aria-label="required">*</span>}
      {children}
    </label>
  );
}
function Loading() {
  return (
    <div className="py-10 text-center text-sm text-slate-500">Loading…</div>
  );
}

function Reports({
  loading,
  stats,
}: {
  loading: boolean;
  stats: Record<string, unknown> | null;
}) {
  const summary = (
    stats?.summary && typeof stats.summary === "object" ? stats.summary : {}
  ) as Record<string, unknown>;
  const statuses = Array.isArray(stats?.byStatus)
    ? (stats.byStatus as { status: string; count: number }[])
    : [];
  const total = Number(
    summary.total ??
      summary.totalLeads ??
      statuses.reduce((sum, row) => sum + row.count, 0),
  );
  return (
    <section className="space-y-5">
      <div className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
        {[
          ["Total leads", total],
          ["New", statuses.find((row) => row.status === "NEW")?.count ?? 0],
          [
            "In progress",
            statuses
              .filter((row) =>
                ["CONTACTED", "QUALIFIED", "FOLLOW_UP"].includes(row.status),
              )
              .reduce((sum, row) => sum + row.count, 0),
          ],
          [
            "Converted",
            statuses.find((row) => row.status === "CONVERTED")?.count ?? 0,
          ],
        ].map(([name, value]) => (
          <div className={card} key={String(name)}>
            <p className="text-sm text-slate-500">{name}</p>
            <p className="mt-2 text-3xl font-semibold">
              {loading ? "—" : value}
            </p>
          </div>
        ))}
      </div>
      <div className={card}>
        <h2 className="font-semibold">Lead status overview</h2>
        <p className="mt-1 text-sm text-slate-500">
          A simple snapshot of where leads are in the pipeline.
        </p>
        {loading ? (
          <Loading />
        ) : statuses.length === 0 ? (
          empty("No report data yet")
        ) : (
          <div className="mt-5 space-y-4">
            {statuses.map((row) => (
              <div key={row.status}>
                <div className="mb-1 flex justify-between text-sm">
                  <span>{label(row.status)}</span>
                  <span className="text-slate-500">{row.count}</span>
                </div>
                <div className="h-2 overflow-hidden rounded-full bg-slate-100">
                  <div
                    className="h-full rounded-full bg-teal-600"
                    style={{
                      width: `${total ? Math.max(4, (row.count / total) * 100) : 0}%`,
                    }}
                  />
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </section>
  );
}

function RolesPanel({
  roles,
  employees,
  loading,
  busy,
  canAssignUsers,
  onAction,
}: {
  roles: RoleData | null;
  employees: Employee[];
  loading: boolean;
  busy: boolean;
  canAssignUsers: boolean;
  onAction: (
    action: () => Promise<unknown>,
    success: string,
  ) => Promise<boolean>;
}) {
  const confirm = useConfirm();
  const [creating, setCreating] = useState(false);
  const [newRole, setNewRole] = useState({
    name: "",
    code: "",
    description: "",
  });
  const [editingRole, setEditingRole] = useState<
    RoleData["customRoles"][number] | null
  >(null);
  const [roleEdit, setRoleEdit] = useState({
    name: "",
    description: "",
    active: true,
  });
  const [selectedRole, setSelectedRole] = useState<
    RoleData["customRoles"][number] | null
  >(null);
  const [selectedEmployee, setSelectedEmployee] = useState("");
  const [selectedCustomRole, setSelectedCustomRole] = useState("");
  const [permissionValues, setPermissionValues] = useState<
    Record<string, string>
  >({});
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const permissionOptions = Array.from(
    new Set(
      roles?.permissions.flatMap((role) =>
        role.permissions.map((grant) => grant.permission),
      ) ?? [],
    ),
  );
  const act = async (action: () => Promise<unknown>, message: string) => {
    setError("");
    setNotice("");
    if (await onAction(action, message)) setNotice(message);
  };
  const grantList = Object.entries(permissionValues)
    .filter(([, scope]) => scope !== "NONE")
    .map(([permission, scope]) => ({ permission, scope }));
  return (
    <div className="space-y-5">
      {error && (
        <p
          role="alert"
          className="rounded-lg bg-rose-50 p-3 text-sm text-rose-800"
        >
          {error}
        </p>
      )}
      {notice && (
        <p
          role="status"
          className="rounded-lg bg-emerald-50 p-3 text-sm text-emerald-800"
        >
          {notice}
        </p>
      )}
      <div className="grid gap-5 xl:grid-cols-[1.3fr_1fr]">
        <section className={card}>
          <div className="flex items-center justify-between">
            <div>
              <h2 className="font-semibold">Organization roles</h2>
              <p className="mt-1 text-sm text-slate-500">
                Built-in access profiles and custom roles.
              </p>
            </div>
            <button
              onClick={() => setCreating((value) => !value)}
              className={secondary}
            >
              {creating ? "Close" : "＋ New role"}
            </button>
          </div>
          {loading ? (
            <Loading />
          ) : !roles ? (
            <p className="mt-5 rounded-lg bg-amber-50 p-3 text-sm text-amber-800">
              Role settings are restricted for your account. Ask an organization
              admin for roles:manage access.
            </p>
          ) : (
            <div className="mt-4 space-y-3">
              {roles.permissions
                .filter((item) => item.role !== "CRM_ORGANIZATION_ADMIN")
                .map((item) => (
                  <div
                    key={item.role}
                    className="rounded-lg border border-slate-100 p-4"
                  >
                    <div className="flex items-center justify-between">
                      <div>
                        <p className="font-medium">{label(item.role)}</p>
                        <p className="mt-1 text-xs text-slate-500">
                          Built-in role · {item.permissions.length} permissions
                        </p>
                      </div>
                      <span className="rounded-full bg-slate-100 px-2.5 py-1 text-xs">
                        Default
                      </span>
                    </div>
                  </div>
                ))}
              {roles.customRoles.map((role) => (
                <div
                  key={role.id}
                  className="rounded-lg border border-slate-100 p-4"
                >
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="font-medium">{role.name}</p>
                      <p className="mt-1 text-xs text-slate-500">
                        {role.code} · {role.grants?.length ?? 0} permissions
                      </p>
                    </div>
                    <div className="flex gap-2">
                      <button
                        className="text-xs font-semibold text-slate-600"
                        onClick={() => {
                          setEditingRole(role);
                          setRoleEdit({
                            name: role.name,
                            description: role.description ?? "",
                            active: role.active,
                          });
                        }}
                      >
                        Edit details
                      </button>
                      <button
                        className="text-xs font-semibold text-teal-700"
                        onClick={() => {
                          setSelectedRole(role);
                          setPermissionValues(
                            Object.fromEntries(
                              permissionOptions.map((permission) => [
                                permission,
                                role.grants?.find(
                                  (grant) => grant.permission === permission,
                                )?.scope ?? "NONE",
                              ]),
                            ),
                          );
                        }}
                      >
                        Edit access
                      </button>
                      <button
                        className="text-xs font-semibold text-rose-700"
                        onClick={async () => {
                          if (await confirm({ title: "Delete custom role", description: `Delete the custom role “${role.name}”?` }))
                            void act(
                              () => workspaceApi.deleteRole(role.id),
                              "Custom role deleted.",
                            );
                        }}
                      >
                        Delete
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}
          {editingRole && (
            <form
              className="mt-5 rounded-lg bg-slate-50 p-4"
              onSubmit={(event) => {
                event.preventDefault();
                void act(async () => {
                  await workspaceApi.updateRole(editingRole.id, roleEdit);
                  setEditingRole(null);
                }, "Role details updated.");
              }}
            >
              <h3 className="font-medium">Edit {editingRole.name}</h3>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <Field title="Role name">
                  <input
                    required
                    className={input}
                    value={roleEdit.name}
                    onChange={(event) =>
                      setRoleEdit((value) => ({
                        ...value,
                        name: event.target.value,
                      }))
                    }
                  />
                </Field>
                <Field title="Description">
                  <input
                    className={input}
                    value={roleEdit.description}
                    onChange={(event) =>
                      setRoleEdit((value) => ({
                        ...value,
                        description: event.target.value,
                      }))
                    }
                  />
                </Field>
              </div>
              <label className="mt-3 flex items-center gap-2 text-sm">
                <input
                  type="checkbox"
                  checked={roleEdit.active}
                  onChange={(event) =>
                    setRoleEdit((value) => ({
                      ...value,
                      active: event.target.checked,
                    }))
                  }
                />{" "}
                Role is active
              </label>
              <button disabled={busy} className={`${button} mt-4`}>
                Save changes
              </button>
            </form>
          )}
          {creating && (
            <form
              className="mt-5 rounded-lg bg-slate-50 p-4"
              onSubmit={(e) => {
                e.preventDefault();
                void act(async () => {
                  await workspaceApi.createRole(newRole);
                  setCreating(false);
                  setNewRole({ name: "", code: "", description: "" });
                }, "Custom role created.");
              }}
            >
              <h3 className="font-medium">Create a custom role</h3>
              <div className="mt-3 grid gap-3 sm:grid-cols-2">
                <Field title="Role name">
                  <input
                    required
                    className={input}
                    value={newRole.name}
                    onChange={(e) =>
                      setNewRole((v) => ({ ...v, name: e.target.value }))
                    }
                  />
                </Field>
                <Field title="Role code">
                  <input
                    required
                    pattern="[a-z][a-z0-9_]{1,49}"
                    className={input}
                    value={newRole.code}
                    onChange={(e) =>
                      setNewRole((v) => ({
                        ...v,
                        code: e.target.value
                          .toLowerCase()
                          .replace(/[^a-z0-9_]/g, ""),
                      }))
                    }
                    placeholder="admissions_team"
                  />
                </Field>
                <Field title="Description">
                  <input
                    className={input}
                    value={newRole.description}
                    onChange={(e) =>
                      setNewRole((v) => ({ ...v, description: e.target.value }))
                    }
                  />
                </Field>
              </div>
              <button disabled={busy} className={`${button} mt-4`}>
                Save role
              </button>
            </form>
          )}
          {selectedRole && (
            <div className="mt-5 rounded-lg bg-slate-50 p-4">
              <div className="flex items-center justify-between">
                <h3 className="font-medium">
                  Permissions for {selectedRole.name}
                </h3>
                <button
                  onClick={() => setSelectedRole(null)}
                  className="text-sm text-slate-500"
                >
                  Close
                </button>
              </div>
              <div className="mt-3 max-h-80 space-y-2 overflow-y-auto">
                {permissionOptions.map((permission) => (
                  <label
                    key={permission}
                    className="flex items-center justify-between gap-3 rounded bg-white p-2 text-sm"
                  >
                    <span>
                      {label(permission.replace(":", " ").replaceAll("-", " "))}
                    </span>
                    <select
                      className="rounded border border-slate-300 px-2 py-1 text-xs"
                      value={permissionValues[permission] ?? "NONE"}
                      onChange={(e) =>
                        setPermissionValues((v) => ({
                          ...v,
                          [permission]: e.target.value,
                        }))
                      }
                    >
                      {["NONE", "SELF", "TEAM", "ALL"].map((scope) => (
                        <option key={scope}>{scope}</option>
                      ))}
                    </select>
                  </label>
                ))}
              </div>
              <button
                disabled={busy}
                onClick={() =>
                  void act(
                    () =>
                      workspaceApi.updateRoleGrants(selectedRole.id, grantList),
                    "Role permissions saved.",
                  )
                }
                className={`${button} mt-4`}
              >
                Save permissions
              </button>
            </div>
          )}
        </section>
        <section className={card}>
          <h2 className="font-semibold">Assign a custom role</h2>
          <p className="mt-1 text-sm text-slate-500">
            Choose an employee and a role already in this organization.
          </p>
          <div className="mt-4 space-y-3">
            <Field title="Employee">
              <select
                className={input}
                value={selectedEmployee}
                onChange={(e) => setSelectedEmployee(e.target.value)}
              >
                <option value="">Choose teammate…</option>
                {employees.map((employee) => (
                  <option key={employee.id} value={employee.id}>
                    {employee.name} · {employee.email}
                  </option>
                ))}
              </select>
            </Field>
            <Field title="Custom role">
              <select
                className={input}
                value={selectedCustomRole}
                onChange={(e) => setSelectedCustomRole(e.target.value)}
              >
                <option value="">Choose role…</option>
                {roles?.customRoles.map((role) => (
                  <option key={role.id} value={role.id}>
                    {role.name}
                  </option>
                ))}
              </select>
            </Field>
            <button
              disabled={
                busy ||
                !selectedEmployee ||
                !selectedCustomRole ||
                !canAssignUsers
              }
              className={`${button} w-full`}
              onClick={() =>
                void act(
                  () =>
                    workspaceApi.assignRole(
                      selectedCustomRole,
                      selectedEmployee,
                    ),
                  "Role assigned to teammate.",
                )
              }
            >
              Assign role
            </button>
          </div>
        </section>
      </div>
    </div>
  );
}
