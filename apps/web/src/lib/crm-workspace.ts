import type { LookupFieldKey } from "@crm/shared";
import { api, csrfFetch } from "./api";

export type ApiEnvelope<T = unknown> = {
  success?: boolean;
  statusCode?: number;
  message?: string;
  data?: T;
  error?: string;
  item?: T;
  meta?: { page?:number;pageSize?:number;total?:number;totalPages?:number };
  issues?: Array<{ field?: string; message?: string }>;
};
export type Lead = {
  id: string;
  name: string;
  phone?: string | null;
  email?: string | null;
  course?: string | null;
  source: string | null;
  purpose: string;
  purposeNote?: string | null;
  status: string;
  campaign?: string | null;
  assignedToId?: string | null;
  assignedTo?: Employee | null;
  studentProfiles?: Array<{ id: string; registrationId?: string }>;
  createdAt?: string;
  nextFollowUpAt?: string | null;
  parentName?: string | null;
  dateOfBirth?: string | null;
  gender?: string | null;
  neetScore?: number | null;
  hsScore?: number | null;
  hsPassYear?: number | null;
  address?: string | null;
  alternatePhone?: string | null;
  enquiryDate?: string | null;
  stateId?: string | null;
  sourceId?: string | null;
};
export type Employee = {
  id: string;
  name: string;
  email: string;
  role: string;
  customRole?: { id: string; name: string; code: string } | null;
  status: string;
  assignedCollegeCount?: number;
};
export type EmployeePermissions = {
  employee: { id: string; name: string; email: string; role: string; status: string };
  permissions: Array<{ permission: string; scope: string; effective: boolean; effect: "ALLOW" | "DENY" | null }>;
  removed: string[];
  allowed: string[];
};
export type ManagedCollege = {
  id: string;
  name: string;
  code: string | null;
  city: string;
  country: string;
  countryId: string | null;
  isActive: boolean;
};
export type AgentInput = {
  name: string;
  company: string;
  handledBy: string;
  countryId?: string | null;
  collegeId?: string | null;
};
export type AgentRow = AgentInput & {
  id: string;
  isActive: boolean;
  country: { id: string; name: string } | null;
  college: { id: string; name: string } | null;
  studentCount: number;
  cancelledCount: number;
  createdAt: string;
  updatedAt: string;
};
export type AgentStudentInput = {
  firstName: string;
  middleName?: string | null;
  lastName?: string | null;
  fatherName?: string | null;
  phone: string;
  email?: string | null;
  dob: string;
  gender?: string | null;
  address?: string | null;
  branchId: string;
  stateId: string;
  agentId: string;
  countryId?: string | null;
  collegeId?: string | null;
  assignedEmployeeId?: string;
};
export type AgentStudentRow = {
  id: string;
  agentAdmissionAssigneeId: string | null;
  agentAdmissionRemarks: string | null;
  fullName: string;
  firstName: string | null;
  middleName: string | null;
  lastName: string | null;
  fatherName: string | null;
  phone: string;
  email: string | null;
  dob: string | null;
  gender: string | null;
  address: string | null;
  registrationId: string;
  createdAt: string;
  agent: { id: string; name: string; company: string } | null;
  agentAdmissionAssignee: { id: string; name: string; role: string; status: string } | null;
  status: { id: string; label: string; code: string } | null;
  branch: { id: string; branchName: string };
  state: { id: string; name: string };
  agentCountrySnapshot: { id: string; name: string } | null;
  agentCollegeSnapshot: { id: string; name: string } | null;
  payments: Array<{ id: string; status: string; stage: string }>;
};
export type AgentStudentImportBatchRow = {
  id: string;
  sourceFileName: string;
  status: string;
  totalRows: number;
  importedCount: number;
  reviewCount: number;
  invalidCount: number;
  failedCount: number;
  uploadedById: string;
  createdAt: string;
};
export type AgentStudentImportReview = {
  id: string;
  rowId: string;
  matchType: "PHONE" | "EMAIL" | "AMBIGUOUS";
  status: string;
  row: { rowNumber: number; rawValues: Record<string, string>; batch: { id: string; sourceFileName: string; uploadedById: string } };
  matchedStudent: { id: string; fullName: string; phone: string; email: string | null; registrationId: string; agentId: string | null } | null;
  matchedLead: { id: string; name: string; phone: string | null; email: string | null } | null;
};
export type CollegeEmployeeAccess = {
  employeeId: string;
  createdAt: string;
  employee: { id: string; name: string; role: string };
};
export type FollowUp = {
  id: string;
  leadId: string;
  type: string;
  status: string;
  scheduledAt: string;
  notes?: string | null;
  lead?: { id: string; name: string; phone?: string | null };
  employee?: { id: string; name: string };
};
export type LookupValue = {
  id: string;
  category: string;
  code: string;
  label: string;
  sortOrder: number;
  isActive: boolean;
  systemKey?: string | null;
  createdAt?: string;
  updatedAt?: string;
};
export type FieldBinding = {
  fieldKey: LookupFieldKey;
  category: string;
  createdAt?: string;
  updatedAt?: string;
  mismatchedCount?: number;
};
export type RoleData = {
  permissions: {
    role: string;
    permissions: { permission: string; scope: string }[];
  }[];
  customRoles: {
    id: string;
    name: string;
    code: string;
    description?: string | null;
    active: boolean;
    grants?: { permission: string; scope: string }[];
  }[];
};
export type DynamicImportWizardStep = "upload" | "mapping" | "preview" | "confirm";

export type DynamicImportFormValues = {
  schemaVersion: number;
  mode: "dynamic";
  stage: "draft" | "ready" | "queued" | "QUEUED" | "PROCESSING" | "COMPLETED" | "COMPLETED_WITH_ERRORS" | "FAILED";
  headers: Array<{ index: number; label: string }>;
  rows: Array<{ rowNumber: number; values: Record<string, string> }>;
  mapping: Record<string, { column: number; match: "id" | "name" }> | null;
  requiredFields: string[];
  phoneValidation: "INDIAN_STANDARD" | "INDIAN_STRICT";
  duplicateMode: "SKIP" | "UPDATE";
  defaultAssignedToId: string | null;
  dryRun: boolean;
  warnings: string[];
};

export type DynamicCsvAnalysis = {
  jobId: string;
  status: string;
  totalRows: number;
  headers: Array<{ index: number; label: string }>;
  suggestedMapping: Record<string, { column: number; match: "id" | "name" }>;
  referenceOptions: Record<string, unknown>;
  defaults: Partial<DynamicImportFormValues>;
  warnings: string[];
};

export const parseDynamicCsvAnalysisResponse = (value: unknown): DynamicCsvAnalysis => {
  if (!value || typeof value !== "object")
    throw new Error("CSV analysis returned an unreadable response. Please try uploading the file again.");
  const data = value as Partial<DynamicCsvAnalysis>;
  if (
    typeof data.jobId !== "string" ||
    !Array.isArray(data.headers) ||
    !Array.isArray(data.warnings) ||
    typeof data.totalRows !== "number" ||
    !data.defaults ||
    !data.suggestedMapping
  )
    throw new Error("CSV analysis returned an incomplete response. Please try uploading the file again.");
  return data as DynamicCsvAnalysis;
};

export type UserProfile = {
  id: string;
  name: string;
  email: string;
  role: string;
  customRole?: { id: string; name: string; code: string } | null;
};

export type WorkspaceProfile = UserProfile & {
  permissions: Record<string, string>;
  workspaceType?: "SAAS" | "INTERNAL";
};

type CurrentUserResponse = Pick<WorkspaceProfile, "permissions" | "workspaceType"> & {
  user: UserProfile;
};

export const getCurrentUser = async () => {
  const response = await request<CurrentUserResponse>("/api/auth/me");
  const payload = response.data;
  if (!payload) throw new WorkspaceError("Could not load your account.", 500);
  return {
    ...response,
    data: { ...payload, ...payload.user } as WorkspaceProfile,
  };
};

export const leadRegistrationAccess = (
  profile: WorkspaceProfile | null,
  lead: Pick<Lead, "assignedToId" | "studentProfiles">,
) => {
  const registered = Boolean(lead.studentProfiles?.length);
  if (profile?.workspaceType === "INTERNAL") {
    const assignedCounsellor =
      profile.role === "COUNSELLOR" && lead.assignedToId === profile.id;
    return {
      canView: assignedCounsellor,
      canRegister: assignedCounsellor && !registered,
      registered,
    };
  }
  const permitted = Boolean(
    profile?.permissions["students:write"] &&
      profile.permissions["students:write"] !== "NONE",
  );
  return { canView: permitted, canRegister: permitted && !registered, registered };
};

export type StudentCollegeOption = {
  id: string;
  name: string;
  city: string;
  country: string;
  countryId?: string | null;
};

export type StudentPreference = {
  id: string;
  preference: number;
  collegeId: string;
  college: StudentCollegeOption | null;
  status?: { label: string } | null;
  examStatus?: { code: string; label: string } | null;
  examType?: { label: string } | null;
  examMode?: { label: string } | null;
  examAt?: string | null;
  examResult?: string | null;
  hasLetter?: boolean;
  letterReceivedAt?: string | null;
};

export type StudentAdmissionUpdate = {
  id: string;
  collegeName: string;
  event: string;
  message: string | null;
  createdAt: string;
};

export type StudentDocumentItem = {
  id: string;
  fileName: string;
  kind: string;
  mimeType: string;
  version: number;
  status: string | null;
  statusCode?: string | null;
  createdAt: string;
  fileUrl: string;
  docType?: { code: string; label: string; isRequired: boolean } | null;
  rejectReason?: string | null;
};

export type StudentPaymentItem = {
  id: string;
  stage: string;
  amount: number;
  amountPaid: number | null;
  paidOn: string | null;
  utr: string | null;
  attemptNo: number;
  status: string;
  remarks: string | null;
  verifiedAt: string | null;
  createdAt: string;
  hasProof: boolean;
  proofUrl: string | null;
};
export type AccountPayment = { id: string; studentId: string; stage: string; amount: number; amountPaid: number | null; utr: string | null; hasProof: boolean; attemptNo: number; status: string; remarks: string | null; rejectionReason: string | null; createdAt: string; student: { fullName: string; registrationId: string; phone: string } };
export type AccountPaymentsResponse = { payments: AccountPayment[]; canDecide: boolean };
export type WorkspaceNotification = { id: string; type: string; payload: Record<string, unknown>; readAt: string | null; createdAt: string };

export type StudentPortalData = {
  registrationConfirmed?: boolean;
  isStudent: boolean;
  workspaceType?: "INTERNAL" | "SAAS";
  message?: string;
  profile?: {
    id: string;
    fullName: string;
    firstName?: string | null; middleName?: string | null; lastName?: string | null; photoFileKey?: string | null;
    fatherName?: string | null; fatherMobile?: string | null; motherName?: string | null; motherMobile?: string | null;
    district?: string | null; pinCode?: string | null; hsPassYear?: number | null; hsMarks?: number | string | null; neetScore?: number | null;
    declarationAcceptedAt?: string | null; stateId?: string;
    email: string | null;
    phone: string;
    address: string | null;
    gender: string | null;
    dob: string | null;
    registrationNo: string;
    registrationId: string | null;
    createdAt: string;
    branch?: { branchName: string } | null;
    state?: { name: string } | null;
    status: string | null;
    flightTicket?: { airline: string | null; flightNumber: string | null; fromAirport: string | null; toAirport: string | null; departureAt: string | null; reference: string | null; status: { code: string; label: string } | null; fileUrl: string | null };
  };
  colleges: StudentCollegeOption[];
  countries?: Array<{ id: string; name: string; isoCode: string }>;
  states?: Array<{ id: string; name: string; countryId: string }>;
  documentTypes?: Array<{ id: string; code: string; label: string; isRequired: boolean }>;
  counsellor?: { id: string; name: string; email: string; phone: string | null } | null;
  preferences?: Array<StudentPreference & { status?: { code: string; label: string } | null; statusReason?: string | null; invitationStatus?: { code: string; label: string } | null; visaStatus?: { code: string; label: string } | null; letterFileUrl?: string | null; invitationFileUrl?: string | null; visaFileUrl?: string | null }>;
  documents?: StudentDocumentItem[];
  payments?: StudentPaymentItem[];
  updates?: StudentAdmissionUpdate[];
};

export type PlatformOrganization = {
  id: string;
  name: string;
  slug: string;
  status: string;
  workspaceType: "SAAS" | "INTERNAL";
};

export class WorkspaceError extends Error {
  constructor(
    message: string,
    readonly status: number,
    readonly issues?: Array<{ field?: string; message?: string }>,
  ) {
    super(message);
  }
}

export const isForbiddenWorkspaceError = (reason: unknown): boolean =>
  reason instanceof WorkspaceError && reason.status === 403;

async function request<T>(
  path: string,
  method = "GET",
  body?: unknown,
): Promise<ApiEnvelope<T>> {
  const response = await csrfFetch(`${api}${path}`, {
    method,
    headers:
      body === undefined ? undefined : { "Content-Type": "application/json" },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const payload = (await response.json().catch(() => ({}))) as ApiEnvelope<T>;
  if (!response.ok)
    throw new WorkspaceError(
      payload.message ?? payload.error ?? "Request could not be completed.",
      response.status,
      payload.issues,
    );
  const data = payload.data ?? payload.item ?? payload;
  return { ...payload, data: data as T, statusCode: response.status };
}

async function uploadRequest<T>(path: string, body: FormData): Promise<ApiEnvelope<T>> {
  const response = await csrfFetch(`${api}${path}`, {
    method: "POST",
    body,
  });
  const payload = (await response.json().catch(() => ({}))) as ApiEnvelope<T>;
  if (!response.ok)
    throw new WorkspaceError(
      payload.message ?? payload.error ?? "Upload could not be completed.",
      response.status,
    );
  const data = payload.data ?? payload.item ?? payload;
  return { ...payload, data: data as T, statusCode: response.status };
}

export const workspaceApi = {
  notifications: () => request<{ notifications: WorkspaceNotification[]; unreadCount: number }>("/api/notifications"),
  markNotificationRead: (id: string) => request<{ id: string; read: boolean }>(`/api/notifications/${encodeURIComponent(id)}/read`, "PATCH"),
  accountPayments: (status?: string) => request<AccountPaymentsResponse>(`/api/organization/payments${status ? `?status=${encodeURIComponent(status)}` : ""}`),
  accountPaymentCounts: () => request<Record<string, number>>("/api/organization/payments/counts"),
  accountPaymentProof: (id: string) => `/api/organization/payments/${encodeURIComponent(id)}/proof`,
  reviewAccountPayment: (id: string, body: { decision: "VERIFIED" | "REJECTED"; utr?: string; amountPaid?: number; reason?: string }) => request(`/api/organization/payments/${encodeURIComponent(id)}/verify`, "PATCH", body),
  currentUser: getCurrentUser,
  admissionOverview: () => request<Record<string, unknown>>("/api/organization/admissions/overview"),
  admissionColleges: () => request<Array<{id:string;name:string;city:string;country:string}>>("/api/organization/admissions/colleges"),
  admissionApplications: (options: {collegeId?:string;search?:string;preference?:number;status?:string;page?:number;pageSize?:number} = {}) => {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(options)) if (value !== undefined && value !== "") params.set(key, String(value));
    return request<Array<Record<string, unknown>>>(`/api/organization/admissions/applications${params.size ? `?${params}` : ""}`);
  },
  admissionApplication: (id:string) => request<Record<string, unknown>>(`/api/organization/admissions/applications/${encodeURIComponent(id)}`),
  admissionApplicationAssignees: (id:string) => request<Array<{id:string;name:string;email:string}>>(`/api/organization/admissions/applications/${encodeURIComponent(id)}/assignees`),
  reviewAdmissionDocument: (applicationId:string,documentId:string,status:"UNDER_REVIEW"|"APPROVED"|"REJECTED"|"RE_UPLOAD_REQUIRED",reason?:string) => request(`/api/organization/admissions/applications/${encodeURIComponent(applicationId)}/documents/${encodeURIComponent(documentId)}/review`,"PATCH",{status,reason}),
  updateAdmissionStatus: (id:string, body:unknown) => request(`/api/organization/admissions/applications/${encodeURIComponent(id)}/status`,"PATCH",body),
  updateAdmissionExam: (id:string, body:unknown) => request(`/api/organization/admissions/applications/${encodeURIComponent(id)}/exam`,"PATCH",body),
  updateAdmissionTravelStatus: (id:string, kind:"invitation"|"visa", status:string) => request(`/api/organization/admissions/applications/${encodeURIComponent(id)}/${kind}`,"PATCH",{status}),
  uploadAdmissionTravelFile: async (id:string, kind:"invitation"|"visa", file:File) => { const form=new FormData(); form.set("file",file); return uploadRequest(`/api/organization/admissions/applications/${encodeURIComponent(id)}/${kind}/file`,form); },
  updateStudentFlightTicket: (id:string, body:unknown) => request(`/api/organization/admissions/students/${encodeURIComponent(id)}/flight-ticket`,"PATCH",body),
  uploadStudentFlightTicket: async (id:string,file:File) => { const form=new FormData(); form.set("file",file); return uploadRequest(`/api/organization/admissions/students/${encodeURIComponent(id)}/flight-ticket/file`,form); },
  uploadAdmissionApplicationLetter: async (id:string, file:File) => { const form = new FormData(); form.set("file",file); return uploadRequest(`/api/organization/admissions/applications/${encodeURIComponent(id)}/letter`,form); },
  assignAdmissionApplication: (id:string, assigneeId:string) => request(`/api/organization/admissions/applications/${encodeURIComponent(id)}/assignment`,"POST",{assigneeId}),
  unassignAdmissionApplication: (id:string) => request(`/api/organization/admissions/applications/${encodeURIComponent(id)}/assignment`,"DELETE"),
  admissionAssignmentHistory: (id:string) => request<Array<Record<string,unknown>>>(`/api/organization/admissions/applications/${encodeURIComponent(id)}/assignment-history`),
  admissionCollegeAccessHistory: (id:string) => request<Array<Record<string,unknown>>>(`/api/organization/admissions/colleges/${encodeURIComponent(id)}/access-history`),
  withdrawAndReplaceAdmissionApplication: (id:string, collegeId:string) => request(`/api/organization/admissions/applications/${encodeURIComponent(id)}/withdraw-and-replace`,"POST",{collegeId}),
  admissionProfile: () => request<Record<string,unknown>>("/api/organization/admissions/me"),
  agents: (options: {search?: string; isActive?: boolean; page?: number; pageSize?: number} = {}) => {
    const params = new URLSearchParams();
    if (options.search) params.set("search", options.search);
    if (options.isActive !== undefined) params.set("isActive", String(options.isActive));
    if (options.page) params.set("page", String(options.page));
    if (options.pageSize) params.set("pageSize", String(options.pageSize));
    return request<AgentRow[]>(`/api/organization/admissions/agents${params.size ? `?${params}` : ""}`);
  },
  agentReferenceData: () => request<{
    countries: Array<{id: string; name: string}>;
    colleges: Array<{id: string; name: string}>;
    agents: Array<{id: string; name: string; company: string; handledBy: string; countryId: string | null; collegeId: string | null}>;
    states: Array<{id: string; name: string; countryId: string}>;
    branches: Array<{id: string; branchName: string; stateId: string}>;
    admissionEmployees: Array<{id: string; name: string}>;
  }>("/api/organization/admissions/agents/reference-data"),
  createAgentStudent: (body: AgentStudentInput) => request<{studentId: string; registrationId: string; paymentId: string; paymentStatus: string}>("/api/organization/admissions/agent-students", "POST", body),
  agentStudents: (options: {agentId?: string; search?: string; page?: number; pageSize?: number} = {}) => {
    const params = new URLSearchParams();
    if (options.agentId) params.set("agentId", options.agentId);
    if (options.search) params.set("search", options.search);
    if (options.page) params.set("page", String(options.page));
    if (options.pageSize) params.set("pageSize", String(options.pageSize));
    return request<AgentStudentRow[]>(`/api/organization/admissions/agent-students${params.size ? `?${params}` : ""}`);
  },
  agentStudent: (id: string) => request<AgentStudentRow>(`/api/organization/admissions/agent-students/${encodeURIComponent(id)}`),
  importAgentStudents: async (file: File, defaultAgentId: string, defaultAssigneeId?: string) => {
    const form = new FormData();
    form.set("file", file);
    form.set("defaultAgentId", defaultAgentId);
    if (defaultAssigneeId) form.set("defaultAssigneeId", defaultAssigneeId);
    return uploadRequest<{batchId: string; total: number; imported: number; review: number; invalid: number; failed: number}>("/api/organization/admissions/agent-students/import", form);
  },
  agentStudentImportBatches: (page = 1, pageSize = 20) => request<AgentStudentImportBatchRow[]>(`/api/organization/admissions/agent-students/import/batches?page=${page}&pageSize=${pageSize}`),
  agentStudentImportBatch: (id: string) => request<AgentStudentImportBatchRow & {rows: Array<{id: string;rowNumber:number;status:string;errorText:string|null;rawValues:Record<string,string>}>}>(`/api/organization/admissions/agent-students/import/batches/${encodeURIComponent(id)}`),
  agentStudentDuplicateReviews: (page = 1, pageSize = 50) => request<AgentStudentImportReview[]>(`/api/organization/admissions/agent-students/duplicate-review?page=${page}&pageSize=${pageSize}`),
  attachAgentStudentDuplicateReview: (id: string) => request(`/api/organization/admissions/agent-students/duplicate-review/${encodeURIComponent(id)}/attach`, "POST", {}),
  rejectAgentStudentDuplicateReview: (id: string) => request(`/api/organization/admissions/agent-students/duplicate-review/${encodeURIComponent(id)}/reject`, "POST", {}),
  agentStudentAssignees: () => request<Array<{id: string; name: string}>>("/api/organization/admissions/agent-students/assignees"),
  reassignAgentStudent: (id: string, assigneeId: string, reason?: string) => request<AgentStudentRow>(`/api/organization/admissions/agent-students/${encodeURIComponent(id)}/reassign`, "POST", {assigneeId, ...(reason ? {reason} : {})}),
  updateAgentStudentStatus: (id: string, statusId: string, remarks?: string | null) => request(`/api/organization/admissions/agent-students/${encodeURIComponent(id)}`, "PATCH", {statusId, ...(remarks !== undefined ? {remarks} : {})}),
  agentStudentsForAgent: (agentId: string, options: {search?: string; page?: number; pageSize?: number} = {}) => {
    const params = new URLSearchParams();
    if (options.search) params.set("search", options.search);
    if (options.page) params.set("page", String(options.page));
    if (options.pageSize) params.set("pageSize", String(options.pageSize));
    return request<AgentStudentRow[]>(`/api/organization/admissions/agents/${encodeURIComponent(agentId)}/students${params.size ? `?${params}` : ""}`);
  },
  createAgent: (body: AgentInput) => request<AgentRow>("/api/organization/admissions/agents", "POST", body),
  updateAgent: (id: string, body: Partial<AgentInput>) => request<AgentRow>(`/api/organization/admissions/agents/${encodeURIComponent(id)}`, "PATCH", body),
  setAgentActive: (id: string, isActive: boolean) => request<AgentRow>(`/api/organization/admissions/agents/${encodeURIComponent(id)}/status`, "PATCH", {isActive}),
  studentPortal: () => request<StudentPortalData>("/api/student/me"),
  saveStudentProfile: (body: unknown) => request("/api/student/me/profile", "PUT", body),
  saveStudentPreferences: (collegeIds: string[]) =>
    request<StudentPreference[]>("/api/student/me/preferences", "PUT", {
      collegeIds,
    }),
  uploadStudentDocument: async (file: File, kind = "UPLOAD", docTypeId?: string) => {
    const form = new FormData();
    form.set("file", file);
    form.set("kind", kind);
    if (docTypeId) form.set("docTypeId", docTypeId);
    return uploadRequest<StudentDocumentItem>("/api/student/me/documents", form);
  },
    uploadStudentPaymentProof: async (file: File, amount: number) => {
      const form = new FormData();
      form.set("file", file);
      form.set("stage", "REGISTRATION");
      form.set("amount", String(amount));
      return uploadRequest<StudentPaymentItem>("/api/student/me/payments/proof", form);
    },
  staffStudents: (options: {search?:string;page?:number;pageSize?:number} = {}) => {
    const params=new URLSearchParams(); if(options.search)params.set("search",options.search); if(options.page)params.set("page",String(options.page)); if(options.pageSize)params.set("pageSize",String(options.pageSize));
    return request<Array<{id:string;fullName:string;registrationId:string;email:string|null;phone:string;createdAt:string;course:string|null;status:string;lead?:{course:string|null}}>>(`/api/organization/students${params.size?`?${params}`:""}`);
  },
  studentCountries: () => request<Array<{id:string;name:string;isoCode:string;phoneCode:string|null;isActive:boolean}>>("/api/organization/students/countries"),
  createStudentCountry: (body:unknown) => request("/api/organization/students/countries","POST",body),
  colleges: (includeInactive = false) => request<ManagedCollege[]>(`/api/organization/colleges${includeInactive ? "?includeInactive=true" : ""}`),
  college: (id: string) => request<ManagedCollege>(`/api/organization/colleges/${encodeURIComponent(id)}`),
  createCollege: (body: {name:string;city:string;country:string;code?:string|null;countryId?:string}) => request<ManagedCollege>("/api/organization/colleges","POST",body),
  updateCollege: (id: string, body: Partial<Pick<ManagedCollege, "name" | "city" | "country" | "code">> & {countryId?:string}) => request<ManagedCollege>(`/api/organization/colleges/${encodeURIComponent(id)}`,"PATCH",body),
  deactivateCollege: (id: string) => request<ManagedCollege>(`/api/organization/colleges/${encodeURIComponent(id)}/deactivate`,"PATCH",{}),
  collegeEmployees: (id: string) => request<CollegeEmployeeAccess[]>(`/api/organization/colleges/${encodeURIComponent(id)}/employees`),
  assignCollegeEmployee: (id: string, employeeId: string) => request<CollegeEmployeeAccess>(`/api/organization/colleges/${encodeURIComponent(id)}/employees/${encodeURIComponent(employeeId)}`,"POST",{}),
  unassignCollegeEmployee: (id: string, employeeId: string) => request<null>(`/api/organization/colleges/${encodeURIComponent(id)}/employees/${encodeURIComponent(employeeId)}`,"DELETE"),
  staffStudent: (id:string) => request<Record<string, unknown>>(`/api/organization/students/${encodeURIComponent(id)}`),
  uploadAdmissionLetter: async (studentId:string,file:File) => { const form=new FormData(); form.set("file",file); return uploadRequest(`/api/organization/students/${encodeURIComponent(studentId)}/admission-letter`,form); },
  reviewStudentDocument: (studentId:string,documentId:string,decision:"VERIFIED"|"REJECTED",reason?:string) => request(`/api/organization/students/${encodeURIComponent(studentId)}/documents/${encodeURIComponent(documentId)}/review`,"PATCH",{decision,reason}),
  uploadPaymentProof: async (
    file: File,
    input: { stage: string; amount: string; utr: string; paidOn?: string },
  ) => {
    const form = new FormData();
    form.set("file", file);
    form.set("stage", input.stage);
    form.set("amount", input.amount);
    form.set("utr", input.utr);
    if (input.paidOn) form.set("paidOn", input.paidOn);
    return uploadRequest<StudentPaymentItem>("/api/student/me/payments/proof", form);
  },
  checkSession: async () => {
    const response = await csrfFetch(`${api}/api/auth/me`, { cache: "no-store" });
    if (response.ok) return true;
    if (response.status !== 401) return null;
    const payload = await response.clone().json().catch(() => ({}));
    return payload?.error === "ACCESS_TOKEN_EXPIRED" ? null : false;
  },
  checkPlatformSession: async () => {
    const response = await csrfFetch(`${api}/api/platform/organizations`, { cache: "no-store" });
    if (response.ok) return true;
    if (response.status !== 401) return null;
    const payload = await response.clone().json().catch(() => ({}));
    return payload?.error === "ACCESS_TOKEN_EXPIRED" ? null : false;
  },
  listLeads: (query = "") =>
    request<Lead[]>(
      `/api/crm/leads?page=1&limit=50${query ? `&search=${encodeURIComponent(query)}` : ""}`,
    ),
  getLead: (id: string) =>
    request<Lead & { assignments?: unknown[]; followUps?: FollowUp[]; assignedTo?: Employee | null }>(
      `/api/crm/leads/${encodeURIComponent(id)}`,
    ),
  assignableCounsellors: () =>
    request<Employee[]>("/api/crm/leads/assignable-counsellors"),
  exportLeads: async (search = "") => {
    const query = search ? `?search=${encodeURIComponent(search)}` : "";
    const response = await csrfFetch(`${api}/api/crm/leads/export${query}`, {
      cache: "no-store",
    });
    if (!response.ok) {
      const payload = await response.json().catch(() => ({}));
      throw new WorkspaceError(
        payload.message ?? payload.error ?? "Lead export failed.",
        response.status,
      );
    }
    const url = URL.createObjectURL(await response.blob());
    const link = document.createElement("a");
    link.href = url;
    link.download = "leads.csv";
    link.click();
    URL.revokeObjectURL(url);
  },
  registerStudent: (body: { leadId: string }) =>
    request<{ success: boolean; studentId: string; studentUserId: string; registrationId: string }>(
      "/api/crm/leads/register-student",
      "POST",
      body,
    ),
  setStudentPassword: (leadId: string, password: string, sendByEmail = false) =>
    request<{ loginId?: string }>("/api/auth/set-password", "POST", { leadId, password, sendByEmail }),
  changeOwnStudentPassword: (currentPassword: string, newPassword: string) =>
    request("/api/auth/change-password", "POST", { currentPassword, newPassword }),
  createLead: (body: unknown) => request<Lead>("/api/crm/leads", "POST", body),
  updateLead: (id: string, body: unknown) =>
    request<Lead>(`/api/crm/leads/${encodeURIComponent(id)}`, "PATCH", body),
  assignLead: (id: string, assignedToId: string) =>
    request("/api/crm/leads/bulk/assign", "PATCH", {
      leadIds: [id],
      assignedToId,
    }),
  bulkAssignLeads: (leadIds: string[], assignedToId: string) =>
    request("/api/crm/leads/bulk/assign", "PATCH", { leadIds, assignedToId }),
  bulkUpdateLeadStatus: (leadIds: string[], status: string) =>
    request("/api/crm/leads/bulk/status", "PATCH", { leadIds, status }),
  scheduleFollowUp: (id: string, body: unknown) =>
    request(
      `/api/crm/leads/${encodeURIComponent(id)}/follow-ups`,
      "POST",
      body,
    ),
  leadActivities: (id: string) =>
    request(`/api/crm/leads/${encodeURIComponent(id)}/activities`),
  listFollowUps: () =>
    request<{ items: FollowUp[] }>("/api/crm/follow-ups?page=1&limit=50"),
  updateFollowUp: (leadId: string, followUpId: string, body: unknown) =>
    request(
      `/api/crm/leads/${encodeURIComponent(leadId)}/follow-ups/${encodeURIComponent(followUpId)}`,
      "PATCH",
      body,
    ),
  leadStats: () => request<Record<string, unknown>>("/api/crm/leads/stats"),
  lookupValues: (query = "") =>
    request<LookupValue[]>(
      `/api/organization/lookups${query ? `?${query}` : ""}`,
    ),
  fieldBindings: () =>
    request<FieldBinding[]>("/api/organization/lookups/field-bindings"),
  saveFieldBinding: (fieldKey: LookupFieldKey, category: string) =>
    request<FieldBinding>(
      `/api/organization/lookups/field-bindings/${encodeURIComponent(fieldKey)}`,
      "PUT",
      { category },
    ),
  deleteFieldBinding: (fieldKey: LookupFieldKey) =>
    request<FieldBinding>(
      `/api/organization/lookups/field-bindings/${encodeURIComponent(fieldKey)}`,
      "DELETE",
    ),
  admissionEmployees: () => request<Employee[]>("/api/organization/employees/admission-assignees"),
  employees: () => request<Employee[]>("/api/organization/employees?page=1&limit=100"),
  employeePermissions: (id: string) => request<EmployeePermissions>(`/api/organization/employees/${encodeURIComponent(id)}/permissions`),
  saveEmployeePermissions: (id: string, enabled: string[], reset = false) => request<EmployeePermissions>(`/api/organization/employees/${encodeURIComponent(id)}/permissions`, "PUT", { enabled, reset }),
  inviteEmployee: (body: unknown) => request("/api/auth/invite", "POST", body),
  roles: () => request<RoleData>("/api/roles"),
  createRole: (body: unknown) => request("/api/roles", "POST", body),
  updateRole: (id: string, body: unknown) =>
    request(`/api/roles/${encodeURIComponent(id)}`, "PATCH", body),
  updateRoleGrants: (id: string, grants: unknown[]) =>
    request(`/api/roles/${encodeURIComponent(id)}/grants`, "PUT", { grants }),
  assignRole: (id: string, userId: string) =>
    request(
      `/api/roles/${encodeURIComponent(id)}/users/${encodeURIComponent(userId)}`,
      "PUT",
    ),
  deleteRole: (id: string) =>
    request(`/api/roles/${encodeURIComponent(id)}`, "DELETE"),
  importJobs: () =>
    request<{ items: Record<string, unknown>[] }>(
      "/api/crm/leads/import/jobs?page=1&limit=50",
    ),
  importJob: (id: string) =>
    request<Record<string, unknown>>(
      `/api/crm/leads/import/jobs/${encodeURIComponent(id)}`,
    ),
  sessions: () =>
    request<{ items: Record<string, unknown>[] }>("/api/auth/sessions"),
  uploadLeads: async (file: File, dryRun: boolean) => {
    const form = new FormData();
    form.set("file", file);
    form.set("dryRun", String(dryRun));
    form.set("duplicateMode", "SKIP");
    const response = await csrfFetch(`${api}/api/crm/leads/import`, {
      method: "POST",
      body: form,
    });
    const payload = (await response.json().catch(() => ({}))) as ApiEnvelope;
    if (!response.ok)
      throw new WorkspaceError(
        payload.message ?? payload.error ?? "Import could not be started.",
        response.status,
      );
    return { ...payload, statusCode: response.status };
  },
  analyzeDynamicCsv: async (file: File) => {
    const form = new FormData();
    form.set("file", file);
    const response = await csrfFetch(`${api}/api/crm/leads/import/analyze`, {
      method: "POST",
      body: form,
    });
    const payload = (await response.json().catch(() => ({}))) as ApiEnvelope<unknown>;
    if (!response.ok)
      throw new WorkspaceError(payload.message ?? payload.error ?? "CSV analysis failed", response.status);
    try {
      return parseDynamicCsvAnalysisResponse(payload.data);
    } catch (error) {
      if (error instanceof Error) throw error;
      throw new Error("CSV analysis returned an unreadable response. Please try uploading the file again.");
    }
  },
  saveDynamicMapping: async (jobId: string, config: {
    mapping: Record<string, { column: number; match: "id" | "name" }>;
    requiredFields: string[];
    phoneValidation: "INDIAN_STANDARD" | "INDIAN_STRICT";
    duplicateMode: "SKIP" | "UPDATE";
    defaultAssignedToId: string | null;
    dryRun: boolean;
  }) => {
    const response = await csrfFetch(`${api}/api/crm/leads/import/drafts/${encodeURIComponent(jobId)}/mapping`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(config),
    });
    const payload = (await response.json().catch(() => ({}))) as ApiEnvelope<{
      jobId: string;
      status: string;
      mapping: Record<string, { column: number; match: "id" | "name" }>;
      requiredFields: string[];
      phoneValidation: "INDIAN_STANDARD" | "INDIAN_STRICT";
      duplicateMode: "SKIP" | "UPDATE";
      dryRun: boolean;
    }>;
    if (!response.ok)
      throw new WorkspaceError(payload.message ?? payload.error ?? "Mapping save failed", response.status);
    return payload.data;
  },
  previewDynamicImport: async (jobId: string) => {
    const response = await csrfFetch(`${api}/api/crm/leads/import/drafts/${encodeURIComponent(jobId)}/preview`, {
      method: "POST",
    });
    const payload = (await response.json().catch(() => ({}))) as ApiEnvelope<{
      jobId: string;
      totalRows: number;
      valid: number;
      errors: number;
      fields: string[];
      rows: Array<{ rowNumber: number; status: string; fields: Record<string, string>; resolved: Record<string, string>; message?: string; field?: string; value?: string }>;
    }>;
    if (!response.ok)
      throw new WorkspaceError(payload.message ?? payload.error ?? "Preview failed", response.status);
    return payload.data;
  },
  confirmDynamicImport: async (jobId: string) => {
    const response = await csrfFetch(`${api}/api/crm/leads/import/drafts/${encodeURIComponent(jobId)}/confirm`, {
      method: "POST",
    });
    const payload = (await response.json().catch(() => ({}))) as ApiEnvelope<{
      jobId: string;
      status: string;
      totalRows: number;
      warnings: string[];
    }>;
    if (!response.ok)
      throw new WorkspaceError(payload.message ?? payload.error ?? "Confirm failed", response.status);
    return payload.data;
  },
  revokeSession: (familyId: string) =>
    request(`/api/auth/sessions/${encodeURIComponent(familyId)}`, "DELETE"),
  revokeAllSessions: () => request("/api/auth/sessions", "DELETE"),
  refreshSession: () => request("/api/auth/refresh", "POST"),
  logout: () => request("/api/auth/logout", "POST"),
  mfaStatus: () => request<Record<string, unknown>>("/api/auth/mfa"),
  startMfa: () => request<{ qrCode: string }>("/api/auth/mfa/setup", "POST"),
  confirmMfa: (code: string) => request<{ recoveryCodes: string[] }>("/api/auth/mfa/confirm", "POST", { code }),
  disableMfa: (password: string, code: string) => request("/api/auth/mfa/disable", "POST", { password, code }),
  downloadImportErrors: async (id: string) => {
    const response = await csrfFetch(`${api}/api/crm/leads/import/jobs/${encodeURIComponent(id)}?format=csv`);
    if (!response.ok) {
      const payload = await response.json().catch(() => ({})) as ApiEnvelope;
      throw new WorkspaceError(payload.message ?? "Could not download import errors.", response.status);
    }
    const blob = await response.blob();
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `lead-import-${id}-errors.csv`;
    link.click();
    URL.revokeObjectURL(url);
  },
  refreshPlatformSession: () => request("/api/platform/auth/refresh", "POST"),
  platformLogin: (email: string, password: string) => request("/api/platform/auth/login", "POST", { email, password }),
  platformLogout: () => request("/api/platform/auth/logout", "POST"),
  organizations: () => request<PlatformOrganization[]>("/api/platform/organizations"),
  createOrganization: (body: { name: string; slug: string; adminName: string; adminEmail: string; workspaceType: PlatformOrganization["workspaceType"] }) => request<Record<string, unknown>>("/api/platform/organizations", "POST", body),
  setOrganizationWorkspaceType: (id: string, workspaceType: PlatformOrganization["workspaceType"]) => request(`/api/platform/organizations/${encodeURIComponent(id)}/workspace-type`, "PATCH", { workspaceType }),
  setOrganizationStatus: (id: string, status: "ACTIVE" | "SUSPENDED") => request(`/api/platform/organizations/${encodeURIComponent(id)}/status`, "PATCH", { status }),
}
