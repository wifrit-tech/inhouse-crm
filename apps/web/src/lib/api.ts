"use client";

import { apiRequest } from "./api-client";
import type { SessionInfo, StudentLoginChannel, WorkspaceType } from "./types";

export type LeadReportQuery = Record<string, string | number | undefined>;

export const authApi = {
  me: () => apiRequest<SessionInfo>("/api/auth/me"),
  login: (body: { email: string; password: string }) =>
    apiRequest<{ mfaRequired?: boolean; message?: string; data?: unknown }>(
      "/api/auth/login",
      { method: "POST", body },
    ),
  verifyMfa: (code: string) =>
    apiRequest("/api/auth/mfa/verify", { method: "POST", body: { code } }),
  logout: () => apiRequest("/api/auth/logout", { method: "POST" }),
  forgotPassword: (email: string) =>
    apiRequest("/api/auth/forgot-password", {
      method: "POST",
      body: { email },
    }),
  resetPassword: (body: {
    password: string;
    confirmPassword: string;
  }) => apiRequest("/api/auth/reset-password", { method: "POST", body }),
  acceptInvite: (body: {
    password: string;
    confirmPassword: string;
  }) => apiRequest("/api/auth/accept-invite", { method: "POST", body }),
  changePassword: (body: { currentPassword: string; newPassword: string }) =>
    apiRequest("/api/auth/change-password", { method: "POST", body }),
  setStudentPassword: (body: {
    leadId: string;
    password: string;
    sendByEmail?: boolean;
  }) => apiRequest("/api/auth/set-password", { method: "POST", body }),
  /** Returns or emails the saved temporary password. It does not change it. */
  shareStudentLogin: (leadId: string, share: StudentLoginChannel) =>
    apiRequest<{ loginId: string; password?: string; message?: string }>("/api/auth/set-password", { method: "POST", body: { leadId, share } }),
  inviteUser: (body: { email: string; role?: string; customRoleId?: string }) =>
    apiRequest("/api/auth/invite", { method: "POST", body }),
  getMfa: () =>
    apiRequest<{ enabled?: boolean; message?: string }>("/api/auth/mfa"),
  setupMfa: () =>
    apiRequest<{ secret: string; qrCode: string; message: string }>(
      "/api/auth/mfa/setup",
      { method: "POST" },
    ),
  confirmMfa: (code: string) =>
    apiRequest<{ recoveryCodes: string[]; message: string }>(
      "/api/auth/mfa/confirm",
      { method: "POST", body: { code } },
    ),
  disableMfa: (body: { password: string; code: string }) =>
    apiRequest("/api/auth/mfa/disable", { method: "POST", body }),
  getSessions: () => apiRequest("/api/auth/sessions"),
  revokeAllSessions: () =>
    apiRequest("/api/auth/sessions", { method: "DELETE" }),
  revokeSession: (familyId: string) =>
    apiRequest(`/api/auth/sessions/${familyId}`, { method: "DELETE" }),
};

export const platformApi = {
  login: (body: { email: string; password: string }) =>
    apiRequest("/api/platform/auth/login", {
      method: "POST",
      body,
      isPlatform: true,
    }),
  logout: () =>
    apiRequest("/api/platform/auth/logout", {
      method: "POST",
      isPlatform: true,
    }),
  listOrganizations: () =>
    apiRequest("/api/platform/organizations", { isPlatform: true }),
  createOrganization: (body: {
    name: string;
    slug: string;
    adminName: string;
    adminEmail: string;
    workspaceType?: WorkspaceType;
  }) =>
    apiRequest("/api/platform/organizations", {
      method: "POST",
      body,
      isPlatform: true,
    }),
  updateWorkspaceType: (id: string, workspaceType: WorkspaceType) =>
    apiRequest(`/api/platform/organizations/${id}/workspace-type`, {
      method: "PATCH",
      body: { workspaceType },
      isPlatform: true,
    }),
  updateStatus: (id: string, status: "ACTIVE" | "SUSPENDED") =>
    apiRequest(`/api/platform/organizations/${id}/status`, {
      method: "PATCH",
      body: { status },
      isPlatform: true,
    }),
};

export const leadsApi = {
  stats: (query?: Record<string, string>) =>
    apiRequest("/api/crm/leads/stats", { query }),
  dashboard: (query?: Record<string, string>) =>
    apiRequest("/api/crm/leads/dashboard", { query }),
  list: (query?: Record<string, string | number | undefined>) =>
    apiRequest("/api/crm/leads", { query }),
  report: (query: LeadReportQuery) => apiRequest("/api/crm/leads/report", { query }),
  reportOptions: () => apiRequest("/api/crm/leads/report/options"),
  /** For saveBlob. Without `page` the file holds every matching lead. */
  reportExportPath: (format: "xlsx" | "csv", query: LeadReportQuery) => {
    const params = new URLSearchParams({ format });
    for (const [key, value] of Object.entries(query))
      if (value !== undefined && value !== "") params.set(key, String(value));
    return `/api/crm/leads/report/export?${params}`;
  },
  clashes: (query?: Record<string, string | number | undefined>) =>
    apiRequest("/api/crm/leads/clashes", { query }),
  clashHistory: (id: string, query?: Record<string, string | number>) =>
    apiRequest(`/api/crm/leads/${id}/clashes`, { query }),
  get: (id: string) => apiRequest(`/api/crm/leads/${id}`),
  create: (body: Record<string, unknown>) =>
    apiRequest("/api/crm/leads", { method: "POST", body }),
  update: (id: string, body: Record<string, unknown>) =>
    apiRequest(`/api/crm/leads/${id}`, { method: "PATCH", body }),
  bulkAssign: (body: { leadIds: string[]; assignedToId: string }) =>
    apiRequest("/api/crm/leads/bulk/assign", { method: "PATCH", body }),
  bulkStatus: (body: { leadIds: string[]; status: string }) =>
    apiRequest("/api/crm/leads/bulk/status", { method: "PATCH", body }),
  assignableCounsellors: () =>
    apiRequest("/api/crm/leads/assignable-counsellors"),
  activities: (id: string, query?: Record<string, string | number>) =>
    apiRequest(`/api/crm/leads/${id}/activities`, { query }),
  addFollowUp: (id: string, body: Record<string, unknown>) =>
    apiRequest(`/api/crm/leads/${id}/follow-ups`, { method: "POST", body }),
  /** The date and time are India time. */
  addReminder: (id: string, body: { date: string; time: string; note?: string }) =>
    apiRequest(`/api/crm/leads/${id}/reminders`, { method: "POST", body }),
  updateFollowUp: (
    id: string,
    followUpId: string,
    body: Record<string, unknown>,
  ) =>
    apiRequest(`/api/crm/leads/${id}/follow-ups/${followUpId}`, {
      method: "PATCH",
      body,
    }),
  listAllFollowUps: (query?: Record<string, string | number | undefined>) =>
    apiRequest("/api/crm/follow-ups", { query }),
  registerStudent: (leadId: string) =>
    apiRequest("/api/crm/leads/register-student", {
      method: "POST",
      body: { leadId },
    }),
  analyzeImport: (file: File) => {
    const fd = new FormData();
    fd.append("file", file);
    return apiRequest("/api/crm/leads/import/analyze", {
      method: "POST",
      body: fd,
    });
  },
  saveImportMapping: (jobId: string, body: Record<string, unknown>) =>
    apiRequest(`/api/crm/leads/import/drafts/${jobId}/mapping`, {
      method: "PUT",
      body,
    }),
  previewImport: (jobId: string) =>
    apiRequest(`/api/crm/leads/import/drafts/${jobId}/preview`, {
      method: "POST",
    }),
  confirmImport: (jobId: string) =>
    apiRequest(`/api/crm/leads/import/drafts/${jobId}/confirm`, {
      method: "POST",
    }),
  listImportJobs: (query?: { page?: number; limit?: number }) =>
    apiRequest("/api/crm/leads/import/jobs", { query }),
  getImportJob: (jobId: string) =>
    apiRequest(`/api/crm/leads/import/jobs/${jobId}`),
};

export const admissionsApi = {
  portalOverview: () => apiRequest("/api/organization/admissions/portal/overview"),
  portalApplications: (query?: Record<string, string | number | undefined>) =>
    apiRequest("/api/organization/admissions/portal/applications", { query }),
  portalStudent: (studentId: string) =>
    apiRequest(`/api/organization/admissions/portal/students/${studentId}`),
  overview: () => apiRequest("/api/organization/admissions/overview"),
  colleges: () => apiRequest("/api/organization/admissions/colleges"),
  collegeAccessHistory: (collegeId: string) =>
    apiRequest(
      `/api/organization/admissions/colleges/${collegeId}/access-history`,
    ),
  applications: (query?: Record<string, string | number | undefined>) =>
    apiRequest("/api/organization/admissions/applications", { query }),
  application: (id: string) =>
    apiRequest(`/api/organization/admissions/applications/${id}`),
  /** Finds the application behind a page address. Only people who may open it get an answer. */
  applicationBySlug: (slug: string) =>
    apiRequest(`/api/organization/admissions/applications/by-slug/${encodeURIComponent(slug)}`),
  assignees: (id: string) =>
    apiRequest(`/api/organization/admissions/applications/${id}/assignees`),
  assignmentHistory: (id: string) =>
    apiRequest(
      `/api/organization/admissions/applications/${id}/assignment-history`,
    ),
  assign: (id: string, assigneeId: string) =>
    apiRequest(`/api/organization/admissions/applications/${id}/assignment`, {
      method: "POST",
      body: { assigneeId },
    }),
  unassign: (id: string) =>
    apiRequest(`/api/organization/admissions/applications/${id}/assignment`, {
      method: "DELETE",
    }),
  updateStatus: (id: string, body: { status: string; remarks?: string }) =>
    apiRequest(`/api/organization/admissions/applications/${id}/status`, {
      method: "PATCH",
      body,
    }),
  updateExam: (id: string, body: Record<string, unknown>) =>
    apiRequest(`/api/organization/admissions/applications/${id}/exam`, {
      method: "PATCH",
      body,
    }),
  updateVisa: (id: string, status: string, details?: { validityDays: number | null }) =>
    apiRequest(`/api/organization/admissions/applications/${id}/visa`, {
      method: "PATCH",
      body: { status, ...details },
    }),
  uploadVisaFile: (id: string, file: File) => {
    const fd = new FormData();
    fd.append("file", file);
    return apiRequest(
      `/api/organization/admissions/applications/${id}/visa/file`,
      {
        method: "POST",
        body: fd,
      },
    );
  },
  updateInvitation: (id: string, status: string, details?: { entryDate: string | null }) =>
    apiRequest(`/api/organization/admissions/applications/${id}/invitation`, {
      method: "PATCH",
      body: { status, ...details },
    }),
  uploadInvitationFile: (id: string, file: File) => {
    const fd = new FormData();
    fd.append("file", file);
    return apiRequest(
      `/api/organization/admissions/applications/${id}/invitation/file`,
      {
        method: "POST",
        body: fd,
      },
    );
  },
  uploadLetter: (id: string, file: File) => {
    const fd = new FormData();
    fd.append("file", file);
    return apiRequest(
      `/api/organization/admissions/applications/${id}/letter`,
      {
        method: "POST",
        body: fd,
      },
    );
  },
  reviewDocument: (
    applicationId: string,
    documentId: string,
    body: { status: string; reason?: string },
  ) =>
    apiRequest(
      `/api/organization/admissions/applications/${applicationId}/documents/${documentId}/review`,
      { method: "PATCH", body },
    ),
  updateFlightTicket: (studentId: string, body: Record<string, unknown>) =>
    apiRequest(
      `/api/organization/admissions/students/${studentId}/flight-ticket`,
      {
        method: "PATCH",
        body,
      },
    ),
  uploadFlightTicketFile: (studentId: string, file: File) => {
    const fd = new FormData();
    fd.append("file", file);
    return apiRequest(
      `/api/organization/admissions/students/${studentId}/flight-ticket/file`,
      { method: "POST", body: fd },
    );
  },
  withdrawAndReplace: (id: string, collegeId: string) =>
    apiRequest(
      `/api/organization/admissions/applications/${id}/withdraw-and-replace`,
      {
        method: "POST",
        body: { collegeId },
      },
    ),
};

export type BatchQuery = Record<string, string | number | undefined>;
export interface BatchInput {
  batchNo: string;
  name: string;
  collegeId: string;
  departureDate: string;
  flyStatus: "FLY" | "NOT_FLY";
  /** Only an Organization Admin may send this. */
  managedById?: string | null;
  destination: string | null;
  capacity: number | null;
}
const BATCHES = "/api/organization/batches";

export const batchesApi = {
  list: (query?: BatchQuery) => apiRequest(BATCHES, { query }),
  summary: () => apiRequest(`${BATCHES}/summary`),
  referenceData: () => apiRequest(`${BATCHES}/reference-data`),
  create: (body: BatchInput) => apiRequest(BATCHES, { method: "POST", body }),
  update: (id: string, body: BatchInput) => apiRequest(`${BATCHES}/${id}`, { method: "PUT", body }),
  remove: (id: string) => apiRequest(`${BATCHES}/${id}`, { method: "DELETE" }),
  history: (id: string, query?: BatchQuery) => apiRequest(`${BATCHES}/${id}/history`, { query }),
  permissionHistory: (query?: BatchQuery) => apiRequest(`${BATCHES}/permission-history`, { query }),
  students: (list: "apply" | "assigned" | "final", query?: BatchQuery) =>
    apiRequest(`${BATCHES}/students/${list}`, { query }),
  eligibleStudents: (id: string, query?: BatchQuery) =>
    apiRequest(`${BATCHES}/${id}/eligible-students`, { query }),
  addStudents: (id: string, studentIds: string[]) =>
    apiRequest(`${BATCHES}/${id}/students`, { method: "POST", body: { studentIds } }),
  removeStudents: (id: string, studentIds: string[]) =>
    apiRequest(`${BATCHES}/${id}/students/remove`, { method: "POST", body: { studentIds } }),
  /** For openBlob and saveBlob. */
  studentFilePath: (studentId: string, kind: "invitation" | "visa" | "ticket") =>
    `${BATCHES}/students/${studentId}/files/${kind}`,
  exportPath: (list: "batches" | "apply" | "assigned" | "final", query: BatchQuery) => {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(query))
      if (value !== undefined && value !== "") params.set(key, String(value));
    return `${BATCHES}/export/${list}?${params}`;
  },
  /** Null removes the student from their batch. */
  setForStudent: (studentId: string, batchId: string | null) =>
    apiRequest(`/api/organization/students/${studentId}/batch`, { method: "PUT", body: { batchId } }),
};

const EXAM_BATCHES = "/api/organization/exam-batches";
interface ExamBatchDetails { name: string; examAt: string; meetingUrl: string | null; instructions: string | null }

export const examBatchesApi = {
  list: (query?: BatchQuery) => apiRequest(EXAM_BATCHES, { query }),
  summary: () => apiRequest(`${EXAM_BATCHES}/summary`),
  students: (query?: BatchQuery) => apiRequest(`${EXAM_BATCHES}/students`, { query }),
  eligible: (type: "WRITTEN" | "INTERVIEW", query?: BatchQuery) => apiRequest(`${EXAM_BATCHES}/eligible`, { query: { ...query, type } }),
  detail: (id: string) => apiRequest(`${EXAM_BATCHES}/${id}`),
  create: (body: ExamBatchDetails & { type: "WRITTEN" | "INTERVIEW"; applicationIds: string[] }) => apiRequest(EXAM_BATCHES, { method: "POST", body }),
  update: (id: string, body: ExamBatchDetails) => apiRequest(`${EXAM_BATCHES}/${id}`, { method: "PUT", body }),
  remove: (id: string) => apiRequest(`${EXAM_BATCHES}/${id}`, { method: "DELETE" }),
  addStudents: (id: string, applicationIds: string[]) => apiRequest(`${EXAM_BATCHES}/${id}/students`, { method: "POST", body: { applicationIds } }),
  removeStudent: (id: string, memberId: string) => apiRequest(`${EXAM_BATCHES}/${id}/students/${memberId}`, { method: "DELETE" }),
  moveStudent: (id: string, memberId: string, toBatchId: string) =>
    apiRequest(`${EXAM_BATCHES}/${id}/students/${memberId}/move`, { method: "POST", body: { toBatchId } }),
  setResult: (id: string, memberId: string, result: "PENDING" | "PASSED" | "FAILED") =>
    apiRequest(`${EXAM_BATCHES}/${id}/students/${memberId}/result`, { method: "POST", body: { result } }),
  /** Up to 10 students per call. */
  sendEmail: (id: string, memberIds: string[]) => apiRequest(`${EXAM_BATCHES}/${id}/send-email`, { method: "POST", body: { memberIds } }),
  whatsappOpened: (id: string, memberIds: string[]) => apiRequest(`${EXAM_BATCHES}/${id}/whatsapp-opened`, { method: "POST", body: { memberIds } }),
};

const INVITATIONS = "/api/organization/invitations";
type InvitationStep = "PENDING" | "REQUESTED" | "RECEIVED";
interface InvitationDates { entryDate: string; expiryDate: string }

export const invitationsApi = {
  list: (query?: BatchQuery) => apiRequest(INVITATIONS, { query }),
  summary: () => apiRequest(`${INVITATIONS}/summary`),
  /** The dates are needed for RECEIVED, and only then. */
  setStatus: (applicationIds: string[], from: InvitationStep, to: InvitationStep, dates?: InvitationDates) =>
    apiRequest(`${INVITATIONS}/status`, { method: "POST", body: { applicationIds, from, to, ...(dates ? { dates } : {}) } }),
  setDates: (applicationId: string, dates: InvitationDates) => apiRequest(`${INVITATIONS}/${applicationId}/dates`, { method: "PUT", body: dates }),
  uploadFile: (applicationId: string, file: File, dates: InvitationDates, onUploadProgress?: (percent: number) => void) => {
    const fd = new FormData();
    fd.append("entryDate", dates.entryDate);
    fd.append("expiryDate", dates.expiryDate);
    fd.append("file", file);
    return apiRequest(`${INVITATIONS}/${applicationId}/file`, { method: "POST", body: fd, onUploadProgress });
  },
  /** For openBlob. */
  filePath: (applicationId: string) => `/api/organization/admissions/applications/${applicationId}/invitation/file`,
};

const TRANSLATIONS = "/api/organization/translations";

export const translationsApi = {
  list: (query?: BatchQuery) => apiRequest(TRANSLATIONS, { query }),
  summary: () => apiRequest(`${TRANSLATIONS}/summary`),
  referenceData: () => apiRequest(`${TRANSLATIONS}/reference-data`),
  detail: (applicationId: string) => apiRequest(`${TRANSLATIONS}/${applicationId}`),
  apply: (body: { applicationIds: string[]; translatorId: string; remarks: string | null }) =>
    apiRequest(`${TRANSLATIONS}/apply`, { method: "POST", body }),
  receive: (applicationIds: string[]) =>
    apiRequest(`${TRANSLATIONS}/receive`, { method: "POST", body: { applicationIds } }),
  undo: (applicationId: string, from: "APPLIED" | "RECEIVED") =>
    apiRequest(`${TRANSLATIONS}/${applicationId}/undo`, { method: "POST", body: { from } }),
  /** For openBlob and saveBlob. */
  documentPath: (applicationId: string, documentId: string) =>
    `/api/organization/admissions/applications/${applicationId}/documents/${documentId}/file`,
  exportPath: (query: BatchQuery) => {
    const params = new URLSearchParams();
    for (const [key, value] of Object.entries(query))
      if (value !== undefined && value !== "") params.set(key, String(value));
    return `${TRANSLATIONS}/export?${params}`;
  },
};

export const agentsApi = {
  list: (query?: Record<string, string | number | boolean | undefined>) =>
    apiRequest("/api/organization/admissions/agents", { query }),
  referenceData: () =>
    apiRequest("/api/organization/admissions/agents/reference-data"),
  create: (body: Record<string, unknown>) =>
    apiRequest("/api/organization/admissions/agents", { method: "POST", body }),
  update: (id: string, body: Record<string, unknown>) =>
    apiRequest(`/api/organization/admissions/agents/${id}`, {
      method: "PATCH",
      body,
    }),
  setStatus: (id: string, isActive: boolean) =>
    apiRequest(`/api/organization/admissions/agents/${id}/status`, {
      method: "PATCH",
      body: { isActive },
    }),
  listStudents: (query?: Record<string, string | number | undefined>) =>
    apiRequest("/api/organization/admissions/agent-students", { query }),
  createStudent: (body: Record<string, unknown>) =>
    apiRequest("/api/organization/admissions/agent-students", {
      method: "POST",
      body,
    }),
  updateStudentStatus: (
    id: string,
    body: { statusId: string; remarks?: string | null },
  ) =>
    apiRequest(`/api/organization/admissions/agent-students/${id}`, {
      method: "PATCH",
      body,
    }),
  reassignStudent: (
    id: string,
    body: { assigneeId: string; reason?: string | null },
  ) =>
    apiRequest(`/api/organization/admissions/agent-students/${id}/reassign`, {
      method: "POST",
      body,
    }),
  assignees: () =>
    apiRequest("/api/organization/admissions/agent-students/assignees"),
  importCsv: (
    file: File,
    defaultAgentId: string,
    defaultAssigneeId?: string,
  ) => {
    const fd = new FormData();
    fd.append("file", file);
    fd.append("defaultAgentId", defaultAgentId);
    if (defaultAssigneeId) fd.append("defaultAssigneeId", defaultAssigneeId);
    return apiRequest("/api/organization/admissions/agent-students/import", {
      method: "POST",
      body: fd,
    });
  },
  importBatches: (query?: { page?: number; pageSize?: number }) =>
    apiRequest("/api/organization/admissions/agent-students/import/batches", {
      query,
    }),
  duplicateReviews: (query?: { page?: number; pageSize?: number }) =>
    apiRequest("/api/organization/admissions/agent-students/duplicate-review", {
      query,
    }),
  attachDuplicate: (reviewId: string) =>
    apiRequest(
      `/api/organization/admissions/agent-students/duplicate-review/${reviewId}/attach`,
      { method: "POST" },
    ),
  rejectDuplicate: (reviewId: string) =>
    apiRequest(
      `/api/organization/admissions/agent-students/duplicate-review/${reviewId}/reject`,
      { method: "POST" },
    ),
};

export const studentsApi = {
  portalMe: () => apiRequest("/api/student/me"),
  updates: () => apiRequest("/api/student/me/updates"),
  /** `through` is the newest update on screen, so one that arrives meanwhile stays unread. */
  markUpdatesSeen: (through: string) =>
    apiRequest("/api/student/me/updates/seen", { method: "POST", body: { through } }),
  updatePreferences: (collegeIds: string[]) =>
    apiRequest("/api/student/me/preferences", {
      method: "PUT",
      body: { collegeIds },
    }),
  updateProfile: (body: Record<string, unknown>) =>
    apiRequest("/api/student/me/profile", { method: "PUT", body }),
  uploadDocument: (file: File, kind: string, docTypeId?: string, onUploadProgress?: (percent: number) => void) => {
    const fd = new FormData();
    fd.append("file", file);
    fd.append("kind", kind);
    if (docTypeId) fd.append("docTypeId", docTypeId);
    return apiRequest("/api/student/me/documents", {
      method: "POST",
      body: fd,
      onUploadProgress,
    });
  },
  uploadPaymentProof: (
    file: File,
    meta: { stage?: string; amount: string; paidOn: string; utr: string },
  ) => {
    const fd = new FormData();
    fd.append("file", file);
    fd.append("amount", meta.amount);
    if (meta.stage) fd.append("stage", meta.stage);
    fd.append("paidOn", meta.paidOn);
    fd.append("utr", meta.utr);
    return apiRequest("/api/student/me/payments/proof", {
      method: "POST",
      body: fd,
    });
  },
  checkOwnPaymentLink: () => apiRequest("/api/student/me/payment-link/check", { method: "POST" }),
  listStaff: (query?: { search?: string; page?: number; pageSize?: number }) =>
    apiRequest("/api/organization/students", { query }),
  getStaff: (id: string) => apiRequest(`/api/organization/students/${id}`),
  updatePaymentLink: (studentId: string, linkId: string, action: "check" | "cancel") =>
    apiRequest(`/api/organization/students/${studentId}/payment-links/${linkId}/${action}`, {
      method: "POST",
    }),
  /** `confirmPaid` is needed for a student who has paid. */
  cancelRegistration: (studentId: string, reason: string, confirmPaid: boolean) =>
    apiRequest(`/api/organization/students/${studentId}/cancel-registration`, {
      method: "POST",
      body: { reason, confirmPaid },
    }),
  restoreRegistration: (studentId: string) =>
    apiRequest(`/api/organization/students/${studentId}/restore-registration`, {
      method: "POST",
    }),
  reviewDocument: (
    studentId: string,
    documentId: string,
    body: { decision: "VERIFIED" | "REJECTED"; reason?: string },
  ) =>
    apiRequest(
      `/api/organization/students/${studentId}/documents/${documentId}/review`,
      { method: "PATCH", body },
    ),
  uploadDocumentForStudent: (studentId: string, file: File, docTypeId: string, onUploadProgress?: (percent: number) => void) => {
    const fd = new FormData();
    fd.append("file", file);
    fd.append("docTypeId", docTypeId);
    return apiRequest(`/api/organization/students/${studentId}/documents`, { method: "POST", body: fd, onUploadProgress });
  },
  uploadAdmissionLetter: (studentId: string, file: File) => {
    const fd = new FormData();
    fd.append("file", file);
    return apiRequest(
      `/api/organization/students/${studentId}/admission-letter`,
      {
        method: "POST",
        body: fd,
      },
    );
  },
  countries: () => apiRequest("/api/organization/students/countries"),
  createCountry: (body: {
    name: string;
    isoCode: string;
    phoneCode?: string;
  }) =>
    apiRequest("/api/organization/students/countries", {
      method: "POST",
      body,
    }),
  colleges: () => apiRequest("/api/organization/students/colleges"),
  // Backend (staff-routes) requires countryId for INTERNAL college creation.
  createCollege: (body: {
    name: string;
    code?: string | null;
    city: string;
    country: string;
    countryId: string;
  }) =>
    apiRequest("/api/organization/students/colleges", { method: "POST", body }),
};

export const paymentsApi = {
  list: (status?: string) =>
    apiRequest("/api/organization/payments", {
      query: status ? { status } : undefined,
    }),
  counts: () => apiRequest("/api/organization/payments/counts"),
  onlineDetails: (paymentId: string) => apiRequest(`/api/organization/payments/${paymentId}/online-details`),
  verify: (
    paymentId: string,
    body: {
      decision: "VERIFIED" | "REJECTED";
      utr?: string;
      amountPaid?: number;
      reason?: string;
      remarks?: string;
    },
  ) =>
    apiRequest(`/api/organization/payments/${paymentId}/verify`, {
      method: "PATCH",
      body,
    }),
};

export const orgApi = {
  branchesRef: () => apiRequest("/api/organization/branches/reference-data"),
  branches: (query: { search: string; stateId: string; status: string; page: number }) =>
    apiRequest("/api/organization/branches", { query }),
  createBranch: (body: Record<string, unknown>) =>
    apiRequest("/api/organization/branches", { method: "POST", body }),
  updateBranch: (id: string, body: Record<string, unknown>) =>
    apiRequest(`/api/organization/branches/${id}`, { method: "PUT", body }),
  getBranchTeam: (id: string) =>
    apiRequest(`/api/organization/branches/${id}/team`),
  updateBranchTeam: (id: string, userIds: string[]) =>
    apiRequest(`/api/organization/branches/${id}/team`, {
      method: "PUT",
      body: { userIds },
    }),
  updateBranchAreas: (id: string, areas: Array<Record<string, unknown>>) =>
    apiRequest(`/api/organization/branches/${id}/areas`, {
      method: "PUT",
      body: { areas },
    }),
  colleges: (query?: { search?: string; includeInactive?: boolean }) =>
    apiRequest("/api/organization/colleges", { query }),
  createCollege: (body: Record<string, unknown>) =>
    apiRequest("/api/organization/colleges", { method: "POST", body }),
  updateCollege: (id: string, body: Record<string, unknown>) =>
    apiRequest(`/api/organization/colleges/${id}`, { method: "PATCH", body }),
  deactivateCollege: (id: string) =>
    apiRequest(`/api/organization/colleges/${id}/deactivate`, {
      method: "PATCH",
    }),
  collegeEmployees: (id: string) =>
    apiRequest(`/api/organization/colleges/${id}/employees`),
  grantCollegeEmployee: (id: string, employeeId: string) =>
    apiRequest(`/api/organization/colleges/${id}/employees/${employeeId}`, {
      method: "POST",
    }),
  revokeCollegeEmployee: (id: string, employeeId: string) =>
    apiRequest(`/api/organization/colleges/${id}/employees/${employeeId}`, {
      method: "DELETE",
    }),
  employees: (query?: Record<string, string | number | undefined>) =>
    apiRequest("/api/organization/employees", { query }),
  managedEmployees: (query: { page: number; limit: number; search?: string; type?: string; status?: string }) =>
    apiRequest("/api/organization/employees/manage", { query }),
  employeeOptions: () => apiRequest("/api/organization/employees/manage/options"),
  employeeSummary: (id: string) => apiRequest(`/api/organization/employees/${id}/summary`),
  createEmployee: (body: {
    name: string;
    email: string;
    phone: string;
    department: string;
    branchIds: string[];
    password: string;
    designation: string | null;
    managerId: string | null;
    permissions: string[];
  }) => apiRequest("/api/organization/employees", { method: "POST", body }),
  /** Emails the saved password to the employee again. */
  sendEmployeeLogin: (id: string) =>
    apiRequest(`/api/organization/employees/${id}/login-details`, { method: "POST" }),
  updateEmployee: (
    id: string,
    body: { name: string; phone: string | null; designation: string | null; managerId: string | null; branchIds: string[] },
  ) => apiRequest(`/api/organization/employees/${id}`, { method: "PATCH", body }),
  setEmployeeStatus: (id: string, status: "ACTIVE" | "INACTIVE") =>
    apiRequest(`/api/organization/employees/${id}/status`, { method: "PUT", body: { status } }),
  resetEmployeePassword: (id: string, password: string) =>
    apiRequest(`/api/organization/employees/${id}/password`, { method: "PUT", body: { password } }),
  revealEmployeePassword: (id: string) =>
    apiRequest(`/api/organization/employees/${id}/password/reveal`, { method: "POST" }),
  deleteEmployee: (id: string) =>
    apiRequest(`/api/organization/employees/${id}`, { method: "DELETE" }),
  employeePermissions: (id: string) =>
    apiRequest(`/api/organization/employees/${id}/permissions`),
  updateEmployeePermissions: (
    id: string,
    body: { enabled: string[]; reset?: boolean },
  ) =>
    apiRequest(`/api/organization/employees/${id}/permissions`, {
      method: "PUT",
      body,
    }),
  roles: () => apiRequest("/api/roles"),
  createRole: (body: {
    name: string;
    code: string;
    description?: string | null;
  }) => apiRequest("/api/roles", { method: "POST", body }),
  updateRole: (id: string, body: Record<string, unknown>) =>
    apiRequest(`/api/roles/${id}`, { method: "PATCH", body }),
  deleteRole: (id: string) =>
    apiRequest(`/api/roles/${id}`, { method: "DELETE" }),
  updateRoleGrants: (
    id: string,
    grants: Array<{
      permission: string;
      scope: "ALL" | "TEAM" | "SELF" | "NONE";
    }>,
  ) =>
    apiRequest(`/api/roles/${id}/grants`, {
      method: "PUT",
      body: { grants },
    }),
  assignRoleUser: (roleId: string, userId: string) =>
    apiRequest(`/api/roles/${roleId}/users/${userId}`, { method: "PUT" }),
  lookups: (query?: { category?: string; includeInactive?: boolean }) =>
    apiRequest("/api/organization/lookups", { query }),
  createLookup: (body: {
    category: string;
    code: string;
    label: string;
    sortOrder?: number;
  }) => apiRequest("/api/organization/lookups", { method: "POST", body }),
  updateLookup: (id: string, body: Record<string, unknown>) =>
    apiRequest(`/api/organization/lookups/${id}`, { method: "PATCH", body }),
  deactivateLookup: (id: string) =>
    apiRequest(`/api/organization/lookups/${id}/deactivate`, {
      method: "PATCH",
    }),
  fieldBindings: () => apiRequest("/api/organization/lookups/field-bindings"),
  upsertFieldBinding: (fieldKey: string, category: string) =>
    apiRequest(`/api/organization/lookups/field-bindings/${fieldKey}`, {
      method: "PUT",
      body: { category },
    }),
  deleteFieldBinding: (fieldKey: string) =>
    apiRequest(`/api/organization/lookups/field-bindings/${fieldKey}`, {
      method: "DELETE",
    }),
};

export const youTubersApi = {
  states: () => apiRequest("/api/organization/youtubers/states"),
  list: (query: { page: number; limit: number; search?: string }) =>
    apiRequest("/api/organization/youtubers", { query }),
  create: (body: { name: string; email: string; phone: string; stateId: string }) =>
    apiRequest("/api/organization/youtubers", { method: "POST", body }),
  resendInvite: (id: string) =>
    apiRequest(`/api/organization/youtubers/${id}/resend-invite`, { method: "POST" }),
  setActive: (id: string, active: boolean) =>
    apiRequest(`/api/organization/youtubers/${id}/status`, { method: "PATCH", body: { active } }),
  dashboard: () => apiRequest("/api/youtuber/me/dashboard"),
  students: (query: { page: number; limit: number; search?: string }) => apiRequest("/api/youtuber/me/students", { query }),
  student: (id: string) => apiRequest(`/api/youtuber/me/students/${encodeURIComponent(id)}`),
  profile: () => apiRequest("/api/youtuber/me/profile"),
  updateProfile: (body: { name: string; email: string; phone: string; stateId: string; currentPassword?: string }) =>
    apiRequest("/api/youtuber/me/profile", { method: "PATCH", body }),
  changePassword: (body: { currentPassword: string; newPassword: string }) =>
    apiRequest("/api/youtuber/me/password", { method: "POST", body }),
  photoPath: "/api/youtuber/me/photo",
  uploadPhoto: (file: File) => {
    const fd = new FormData();
    fd.append("file", file);
    return apiRequest("/api/youtuber/me/photo", { method: "PUT", body: fd });
  },
  removePhoto: () => apiRequest("/api/youtuber/me/photo", { method: "DELETE" }),
};

export const notificationsApi = {
  list: () => apiRequest("/api/notifications"),
  markRead: (notificationId: string) =>
    apiRequest(`/api/notifications/${notificationId}/read`, {
      method: "PATCH",
    }),
};
