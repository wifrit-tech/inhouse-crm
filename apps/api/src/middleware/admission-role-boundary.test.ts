import assert from "node:assert/strict";
import test from "node:test";
import { isAdmissionRoleApiAllowed, isAdmissionRoleSecurityApiAllowed, shouldDenyAdmissionRoleApi } from "./admission-role-boundary.js";

test("Admission role boundary permits security, notifications, assigned application workflows, and assigned college reads", () => {
  for (const [method, path] of [
    ["GET", "/api/csrf"],
    ["POST", "/api/auth/change-password"],
    ["GET", "/api/auth/sessions"],
    ["DELETE", "/api/auth/sessions/session-a"],
    ["GET", "/api/notifications"],
    ["PATCH", "/api/notifications/notice-a/read"],
    ["GET", "/api/organization/admissions/colleges"],
    ["GET", "/api/organization/admissions/colleges/college-a/applications"],
    ["GET", "/api/organization/admissions/applications/app-a"],
    ["GET", "/api/organization/admissions/applications/by-slug/asha-college-a"],
    ["GET", "/api/auth/accept-invite/open"],
    ["GET", "/api/auth/reset-password/open"],
    ["PATCH", "/api/organization/admissions/applications/app-a/status"],
    ["PATCH", "/api/organization/admissions/applications/app-a/exam"],
    ["PATCH", "/api/organization/admissions/applications/app-a/invitation"],
    ["PATCH", "/api/organization/admissions/applications/app-a/visa"],
    ["PATCH", "/api/organization/admissions/applications/app-a/documents/doc-a/review"],
    ["GET", "/api/organization/admissions/applications/app-a/documents/doc-a/file"],
    ["POST", "/api/organization/admissions/applications/app-a/letter"],
    ["GET", "/api/organization/admissions/applications/app-a/letter/file"],
    ["POST", "/api/organization/admissions/applications/app-a/invitation/file"],
    ["GET", "/api/organization/admissions/applications/app-a/invitation/file"],
    ["POST", "/api/organization/admissions/applications/app-a/visa/file"],
    ["GET", "/api/organization/admissions/applications/app-a/visa/file"],
    ["PATCH", "/api/organization/admissions/students/student-a/flight-ticket"],
    ["POST", "/api/organization/admissions/students/student-a/flight-ticket/file"],
    ["GET", "/api/organization/admissions/students/student-a/flight-ticket/file"],
    ["GET", "/api/organization/admissions/portal/overview"],
    ["GET", "/api/organization/admissions/portal/applications"],
    ["GET", "/api/organization/admissions/portal/students/student-a"],
    ["GET", "/api/organization/admissions/agents/reference-data"],
    ["GET", "/api/organization/admissions/agent-students"],
    ["POST", "/api/organization/admissions/agent-students"],
    ["PATCH", "/api/organization/admissions/agent-students/student-a"],
    ["POST", "/api/organization/admissions/agent-students/student-a/reassign"],
    ["POST", "/api/organization/admissions/agent-students/import"],
    ["GET", "/api/organization/admissions/agent-students/import/batches"],
    ["GET", "/api/organization/admissions/agent-students/duplicate-review"],
    ["POST", "/api/organization/admissions/agent-students/duplicate-review/review-a/attach"],
    ["POST", "/api/organization/admissions/agent-students/duplicate-review/review-a/reject"],
    ["GET", "/api/organization/batches"],
    ["GET", "/api/organization/batches/summary"],
    ["GET", "/api/organization/batches/reference-data"],
    ["GET", "/api/organization/batches/students/apply"],
    ["GET", "/api/organization/batches/students/assigned"],
    ["GET", "/api/organization/batches/students/final"],
    ["GET", "/api/organization/batches/students/student-a/files/visa"],
    ["GET", "/api/organization/batches/export/final"],
    ["GET", "/api/organization/batches/batch-a/history"],
    ["GET", "/api/organization/batches/batch-a/eligible-students"],
    ["POST", "/api/organization/batches"],
    ["PUT", "/api/organization/batches/batch-a"],
    ["DELETE", "/api/organization/batches/batch-a"],
    ["POST", "/api/organization/batches/batch-a/students"],
    ["POST", "/api/organization/batches/batch-a/students/remove"],
    ["GET", "/api/organization/documents/reference-data"],
    ["GET", "/api/organization/documents/students"],
    ["GET", "/api/organization/documents/export/students"],
    ["GET", "/api/organization/documents/reports/steps"],
    ["GET", "/api/organization/documents/reports/documents"],
    ["GET", "/api/organization/documents/students/student-a"],
    ["GET", "/api/organization/documents/students/student-a/files/doc-a"],
    ["PATCH", "/api/organization/documents/students/student-a/files/doc-a/review"],
    ["GET", "/api/organization/admission-cell/applications"],
    ["GET", "/api/organization/admission-cell/reference-data"],
  ] as const) assert.equal(isAdmissionRoleApiAllowed(method, path), true, `${method} ${path}`);
});

test("Admission role boundary rejects non-admission modules and assignment/admin-only routes", () => {
  for (const [method, path] of [
    ["GET", "/api/crm/leads"],
    ["GET", "/api/organization/students"],
    ["GET", "/api/organization/admissions/agents"],
    ["POST", "/api/organization/admissions/agents"],
    ["PATCH", "/api/organization/admissions/agents/agent-a"],
    ["PATCH", "/api/organization/admissions/agents/agent-a/status"],
    ["GET", "/api/organization/admissions/agents/agent-a/students"],
    ["GET", "/api/organization/admissions/agent-students/assignees"],
    ["GET", "/api/organization/admissions/agent-students/student-a"],
    ["GET", "/api/organization/admissions/agent-students/import/batches/batch-a"],
    ["DELETE", "/api/organization/admissions/agent-students/student-a"],
    ["GET", "/api/organization/lookups"],
    ["PUT", "/api/organization/students/student-a/batch"],
    ["GET", "/api/organization/batches/permission-history"],
    ["GET", "/api/organization/translations"],
    ["POST", "/api/organization/translations/apply"],
    ["GET", "/api/organization/batches/batch-a"],
    ["GET", "/api/organization/batches/students/student-a"],
    ["GET", "/api/organization/batches/students/student-a/files/letter"],
    ["GET", "/api/organization/batches/export/leads"],
    ["DELETE", "/api/organization/batches/batch-a/students"],
    ["PATCH", "/api/organization/batches/batch-a"],
    ["GET", "/api/organization/documents"],
    ["GET", "/api/organization/admission-cell"],
    ["POST", "/api/organization/admission-cell/applications"],
    ["GET", "/api/organization/admission-cell/applications/app-a"],
    ["PATCH", "/api/organization/documents/students/student-a"],
    ["DELETE", "/api/organization/documents/students/student-a/files/doc-a"],
    ["GET", "/api/organization/students/student-a/documents/doc-a/file"],
    ["GET", "/api/organization/employees"],
    ["PUT", "/api/organization/employees/employee-a/permissions"],
    ["GET", "/api/organization/colleges"],
    ["GET", "/api/organization/payments"],
    ["POST", "/api/organization/admissions/applications/app-a/assignment"],
    ["GET", "/api/organization/admissions/applications/app-a/assignees"],
    ["POST", "/api/organization/admissions/applications/app-a/withdraw-and-replace"],
    ["POST", "/api/auth/invite"],
  ] as const) assert.equal(isAdmissionRoleApiAllowed(method, path), false, `${method} ${path}`);
});

test("Security permission bypass is limited to own auth/security routes", () => {
  assert.equal(isAdmissionRoleSecurityApiAllowed("POST", "/api/auth/mfa/setup"), true);
  assert.equal(isAdmissionRoleSecurityApiAllowed("POST", "/api/auth/invite"), false);
  assert.equal(isAdmissionRoleSecurityApiAllowed("GET", "/api/auth/me"), true);
});

test("Admission role denial does not change admin or other staff route behavior", () => {
  assert.equal(shouldDenyAdmissionRoleApi("ADMISSION", "GET", "/api/crm/leads"), true);
  assert.equal(shouldDenyAdmissionRoleApi("CRM_ORGANIZATION_ADMIN", "GET", "/api/crm/leads"), false);
  assert.equal(shouldDenyAdmissionRoleApi("COUNSELLOR", "GET", "/api/crm/leads"), false);
});
