import type { NextFunction, Request, Response } from "express";
import { ACCESS_COOKIE } from "../lib/cookies.js";
import { tenantTransaction } from "../lib/prisma.js";
import { sendError } from "../lib/errors.js";
import { verifyAccessToken } from "../lib/tokens.js";

export const isAdmissionRoleSecurityApiAllowed = (method: string, path: string) => {
  if (method === "POST" && ["/api/auth/login", "/api/auth/mfa/verify", "/api/auth/refresh", "/api/auth/logout", "/api/auth/forgot-password", "/api/auth/reset-password", "/api/auth/change-password"].includes(path)) return true;
  if (method === "POST" && ["/api/auth/mfa/setup", "/api/auth/mfa/confirm", "/api/auth/mfa/disable"].includes(path)) return true;
  if (method === "GET" && ["/api/auth/me", "/api/auth/mfa", "/api/auth/sessions"].includes(path)) return true;
  if (method === "GET" && ["/api/auth/accept-invite/open", "/api/auth/reset-password/open"].includes(path)) return true;
  return method === "DELETE" && (path === "/api/auth/sessions" || /^\/api\/auth\/sessions\/[^/]+$/.test(path));
};

/** Only what the Agent Students page uses. The routes still limit staff without agents:manage to their own work. */
const isAdmissionAgentStudentApiAllowed = (method: string, path: string) => {
  if (method === "GET") return [
    "/api/organization/admissions/agents/reference-data",
    "/api/organization/admissions/agent-students",
    "/api/organization/admissions/agent-students/import/batches",
    "/api/organization/admissions/agent-students/duplicate-review",
  ].includes(path);
  if (method === "POST") return ["/api/organization/admissions/agent-students", "/api/organization/admissions/agent-students/import"].includes(path)
    || /^\/api\/organization\/admissions\/agent-students\/[^/]+\/reassign$/.test(path)
    || /^\/api\/organization\/admissions\/agent-students\/duplicate-review\/[^/]+\/(attach|reject)$/.test(path);
  return method === "PATCH" && /^\/api\/organization\/admissions\/agent-students\/[^/]+$/.test(path);
};

/**
 * The Batch module. Passing here gives no access: each route then needs the batch permissions an Organization Admin
 * granted to that employee. Permission history and the drawer's own batch route stay closed.
 */
const isAdmissionBatchApiAllowed = (method: string, path: string) => {
  const base = "/api/organization/batches";
  if (method === "GET") return [base, `${base}/summary`, `${base}/reference-data`].includes(path)
    || /^\/api\/organization\/batches\/students\/(apply|assigned|final)$/.test(path)
    || /^\/api\/organization\/batches\/students\/[^/]+\/files\/(invitation|visa|ticket)$/.test(path)
    || /^\/api\/organization\/batches\/export\/(batches|apply|assigned|final)$/.test(path)
    || /^\/api\/organization\/batches\/[^/]+\/(history|eligible-students)$/.test(path);
  if (method === "POST") return path === base || /^\/api\/organization\/batches\/[^/]+\/students(\/remove|\/[^/]+\/luggage)?$/.test(path);
  return ["PUT", "DELETE"].includes(method) && /^\/api\/organization\/batches\/[^/]+$/.test(path);
};

/**
 * The Documents module. As with batches, passing here gives no access: each route needs its own documents
 * permission, and shows only students of the employee's own branches.
 */
const isAdmissionDocumentApiAllowed = (method: string, path: string) => {
  const base = "/api/organization/documents";
  if (method === "GET") return [`${base}/reference-data`, `${base}/students`, `${base}/export/students`, `${base}/export/documents`, `${base}/reports/documents`].includes(path)
    || /^\/api\/organization\/documents\/(reports\/)?verification\/[12]$/.test(path)
    || /^\/api\/organization\/documents\/verification\/[12]\/students\/[^/]+$/.test(path)
    || /^\/api\/organization\/documents\/export\/verification-[12]$/.test(path)
    || /^\/api\/organization\/documents\/students\/[^/]+(\/files\/[^/]+)?$/.test(path);
  return method === "PATCH" && /^\/api\/organization\/documents\/verification\/[12]\/[^/]+$/.test(path);
};

/** The Admission Cell lists. Each route needs admission-cell:read, and shows only applications the employee can also open. */
const isAdmissionCellApiAllowed = (method: string, path: string) =>
  method === "GET" && ["/api/organization/admission-cell/applications", "/api/organization/admission-cell/reference-data"].includes(path);

/**
 * The Hard Copy page. Passing here gives no access: each route needs leads:read and its hard-copies permission, which an
 * Organization Admin gives to that employee. The leads themselves stay closed.
 */
const isAdmissionHardCopyApiAllowed = (method: string, path: string) => {
  const base = "/api/organization/hard-copies";
  if (method === "GET") return [base, `${base}/stats`, `${base}/summary`, `${base}/reference-data`, `${base}/export`].includes(path)
    || /^\/api\/organization\/hard-copies\/students\/[^/]+$/.test(path);
  return method === "POST" && /^\/api\/organization\/hard-copies\/students\/[^/]+\/(receive|remove)$/.test(path);
};

/** Document Handover, in the same way: passing here gives no access. */
const isAdmissionHandoverApiAllowed = (method: string, path: string) => {
  const base = "/api/organization/document-handovers";
  const isStudent = /^\/api\/organization\/document-handovers\/students\/[^/]+$/.test(path);
  if (method === "GET") return isStudent || [base, `${base}/stats`, `${base}/history`, `${base}/reference-data`].includes(path)
    || /^\/api\/organization\/document-handovers\/[^/]+\/receipt$/.test(path);
  return method === "POST" && isStudent;
};

export const isAdmissionRoleApiAllowed = (method: string, path: string) => {
  if (isAdmissionRoleSecurityApiAllowed(method, path)) return true;
  if (method === "GET" && path === "/api/csrf") return true;
  if (method === "GET" && path === "/api/notifications") return true;
  if (method === "PATCH" && /^\/api\/notifications\/[^/]+\/read$/.test(path)) return true;
  if (method === "GET" && [
    "/api/organization/admissions/me",
    "/api/organization/admissions/overview",
    "/api/organization/admissions/colleges",
    "/api/organization/admissions/applications",
    "/api/organization/admissions/portal/overview",
    "/api/organization/admissions/portal/applications",
  ].includes(path)) return true;
  if (method === "GET" && /^\/api\/organization\/admissions\/colleges\/[^/]+\/applications$/.test(path)) return true;
  if (method === "GET" && /^\/api\/organization\/admissions\/applications\/[^/]+$/.test(path)) return true;
  if (method === "GET" && /^\/api\/organization\/admissions\/applications\/by-slug\/[^/]+$/.test(path)) return true;
  if (method === "GET" && /^\/api\/organization\/admissions\/portal\/students\/[^/]+$/.test(path)) return true;
  if (method === "PATCH" && /^\/api\/organization\/admissions\/applications\/[^/]+\/(status|exam|invitation|visa)$/.test(path)) return true;
  if (method === "PATCH" && /^\/api\/organization\/admissions\/applications\/[^/]+\/custom-fields$/.test(path)) return true;
  if (method === "PATCH" && /^\/api\/organization\/admissions\/applications\/[^/]+\/documents\/[^/]+\/review$/.test(path)) return true;
  if (method === "GET" && /^\/api\/organization\/admissions\/applications\/[^/]+\/(letter|invitation|visa)\/file$/.test(path)) return true;
  if (method === "GET" && /^\/api\/organization\/admissions\/applications\/[^/]+\/documents\/[^/]+\/file$/.test(path)) return true;
  if (method === "POST" && /^\/api\/organization\/admissions\/applications\/[^/]+\/(letter|invitation\/file|visa\/file)$/.test(path)) return true;
  if (method === "PATCH" && /^\/api\/organization\/admissions\/students\/[^/]+\/flight-ticket$/.test(path)) return true;
  if (isAdmissionAgentStudentApiAllowed(method, path)) return true;
  if (isAdmissionBatchApiAllowed(method, path)) return true;
  if (isAdmissionDocumentApiAllowed(method, path)) return true;
  if (isAdmissionCellApiAllowed(method, path)) return true;
  if (isAdmissionHardCopyApiAllowed(method, path)) return true;
  if (isAdmissionHandoverApiAllowed(method, path)) return true;
  return ["GET", "POST"].includes(method) && /^\/api\/organization\/admissions\/students\/[^/]+\/flight-ticket\/file$/.test(path);
};

export const shouldDenyAdmissionRoleApi = (role: string, method: string, path: string) =>
  role === "ADMISSION" && !isAdmissionRoleApiAllowed(method, path);

/** Restricts exact ADMISSION-role accounts to admission work, regardless of broad grants. */
export const admissionRoleApiBoundary = (req: Request, res: Response, next: NextFunction) => {
  const path = req.originalUrl.split("?")[0] ?? req.path;
  if (isAdmissionRoleApiAllowed(req.method, path)) return next();
  const accessToken = req.cookies?.[ACCESS_COOKIE];
  if (!accessToken) return next();
  let claims;
  try {
    claims = verifyAccessToken(accessToken);
  } catch {
    return next();
  }
  void tenantTransaction(claims.organizationId, (tx) => tx.user.findFirst({
    where: { id: claims.userId, organizationId: claims.organizationId, status: "ACTIVE" },
    select: { role: true },
  })).then((user) => {
    if (user && shouldDenyAdmissionRoleApi(user.role, req.method, path)) {
      sendError(req, res, 403, "FORBIDDEN", "Admission staff can access only assigned admission work.");
      return;
    }
    next();
  }).catch(next);
};
