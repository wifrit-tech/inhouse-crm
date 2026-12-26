"use client";

export interface ApiErrorShape {
  status: number;
  message: string;
  code?: string;
  issues?: Array<{
    path?: (string | number)[];
    field?: string;
    message: string;
  }>;
  existingLeadId?: string;
}

export class ApiError extends Error implements ApiErrorShape {
  status: number;
  code?: string;
  issues?: Array<{
    path?: (string | number)[];
    field?: string;
    message: string;
  }>;
  existingLeadId?: string;

  constructor(payload: ApiErrorShape) {
    super(payload.message);
    this.name = "ApiError";
    this.status = payload.status;
    this.code = payload.code;
    this.issues = payload.issues;
    this.existingLeadId = payload.existingLeadId;
  }
}

export interface ApiEnvelope<T = unknown> {
  success?: boolean;
  statusCode?: number;
  message?: string;
  data?: T;
  meta?: Record<string, unknown>;
}

let cachedCsrfToken: string | null = null;
let csrfInflight: Promise<string> | null = null;

function readCsrfCookie(): string | null {
  if (typeof document === "undefined") return null;
  const match = document.cookie
    .split("; ")
    .find((row) => row.startsWith("crm_csrf="));
  return match ? decodeURIComponent(match.split("=")[1] ?? "") : null;
}

export async function ensureCsrfToken(force = false): Promise<string> {
  if (!force) {
    const fromCookie = readCsrfCookie();
    if (fromCookie) {
      cachedCsrfToken = fromCookie;
      return fromCookie;
    }
    if (cachedCsrfToken) return cachedCsrfToken;
  }
  if (csrfInflight) return csrfInflight;

  csrfInflight = fetch("/api/csrf", {
    method: "GET",
    credentials: "include",
    cache: "no-store",
  })
    .then(async (res) => {
      if (!res.ok) throw new Error("Failed to fetch CSRF token");
      const json = (await res.json()) as { csrfToken?: string };
      const token = json.csrfToken ?? readCsrfCookie() ?? "";
      cachedCsrfToken = token;
      return token;
    })
    .finally(() => {
      csrfInflight = null;
    });

  return csrfInflight;
}

interface RequestOptions extends Omit<RequestInit, "body"> {
  body?: unknown;
  query?: Record<string, string | number | boolean | undefined | null>;
  isPlatform?: boolean;
  skipRefresh?: boolean;
  rawResponse?: boolean;
}

function buildUrl(path: string, query?: RequestOptions["query"]): string {
  const url = path.startsWith("/") ? path : `/${path}`;
  if (!query) return url;
  const params = new URLSearchParams();
  Object.entries(query).forEach(([k, v]) => {
    if (v !== undefined && v !== null && v !== "") {
      params.set(k, String(v));
    }
  });
  const qs = params.toString();
  return qs ? `${url}?${qs}` : url;
}

async function parseError(res: Response): Promise<ApiError> {
  let message = res.statusText || "Request failed";
  let code: string | undefined;
  let issues: ApiErrorShape["issues"];
  let existingLeadId: string | undefined;
  try {
    const body = (await res.json()) as {
      message?: string;
      error?: string;
      code?: string;
      issues?: ApiErrorShape["issues"];
      errors?: Array<{ field?: string; message: string }>;
      existingLeadId?: string;
    };
    message = body.message || body.error || message;
    code = body.code || body.error;
    existingLeadId = body.existingLeadId;
    // Lead errors use errors[{field,message}]; shared errors use issues[{field,message}].
    const fieldErrors =
      body.errors && body.errors.length ? body.errors : body.issues;
    if (fieldErrors && fieldErrors.length) {
      issues = fieldErrors.map((e) => ({
        field: e.field,
        path: e.field ? [e.field] : undefined,
        message: e.message,
      }));
      const detail = issues
        .map((i) =>
          i.field && i.field !== "request"
            ? `${i.field}: ${i.message}`
            : i.message,
        )
        .join(" ");
      // Backend validation replies are generic ("Validation failed"); surface field detail.
      if (
        !message ||
        message === "Validation failed" ||
        message === "VALIDATION_ERROR"
      ) {
        message = detail;
      } else if (detail && !message.includes(detail)) {
        message = `${message} ${detail}`;
      }
    } else {
      issues = body.issues;
    }
  } catch {
    // Non-JSON error response
  }
  return new ApiError({
    status: res.status,
    message,
    code,
    issues,
    existingLeadId,
  });
}

export async function apiRequest<T = unknown>(
  path: string,
  options: RequestOptions = {},
): Promise<T> {
  const method = (options.method || "GET").toUpperCase();
  const isWrite = ["POST", "PUT", "PATCH", "DELETE"].includes(method);
  const isFormData =
    typeof FormData !== "undefined" && options.body instanceof FormData;

  const headers = new Headers(options.headers);
  if (isWrite) {
    const csrf = await ensureCsrfToken();
    if (csrf) headers.set("X-CSRF-Token", csrf);
  }
  if (
    !isFormData &&
    options.body !== undefined &&
    !headers.has("Content-Type")
  ) {
    headers.set("Content-Type", "application/json");
  }

  const res = await fetch(buildUrl(path, options.query), {
    ...options,
    method,
    headers,
    credentials: "include",
    cache: "no-store",
    body: isFormData
      ? (options.body as FormData)
      : options.body !== undefined
        ? JSON.stringify(options.body)
        : undefined,
  });

  if (res.status === 403 && isWrite && !options.skipRefresh) {
    const cloned = res.clone();
    try {
      const errBody = (await cloned.json()) as {
        code?: string;
        error?: string;
      };
      if (
        errBody.code === "CSRF_VALIDATION_FAILED" ||
        errBody.error === "CSRF_VALIDATION_FAILED"
      ) {
        await ensureCsrfToken(true);
        return apiRequest<T>(path, { ...options, skipRefresh: true });
      }
    } catch {
      // Ignore parse failure
    }
  }

  if (
    res.status === 401 &&
    !options.skipRefresh &&
    !path.includes("/auth/login") &&
    !path.includes("/auth/refresh")
  ) {
    const refreshUrl = options.isPlatform
      ? "/api/platform/auth/refresh"
      : "/api/auth/refresh";
    try {
      const csrf = await ensureCsrfToken();
      const refreshRes = await fetch(refreshUrl, {
        method: "POST",
        credentials: "include",
        headers: { "X-CSRF-Token": csrf },
      });
      if (refreshRes.ok) {
        return apiRequest<T>(path, { ...options, skipRefresh: true });
      }
    } catch {
      // Refresh failed; fall through to throwing original 401
    }
  }

  if (!res.ok) {
    throw await parseError(res);
  }

  if (options.rawResponse) {
    return res as unknown as T;
  }

  if (res.status === 204) {
    return null as T;
  }

  const contentType = res.headers.get("content-type") || "";
  if (contentType.includes("application/json")) {
    return (await res.json()) as T;
  }
  return (await res.text()) as unknown as T;
}

export async function apiBlob(
  path: string,
): Promise<{ url: string; contentType: string }> {
  const res = await apiRequest<Response>(path, { rawResponse: true });
  const blob = await res.blob();
  return {
    url: URL.createObjectURL(blob),
    contentType:
      res.headers.get("content-type") ||
      blob.type ||
      "application/octet-stream",
  };
}

/** Open an authorized file/preview via api-client (credentials + 401 refresh) instead of a raw anchor. */
export async function openBlob(path: string): Promise<void> {
  const { url } = await apiBlob(path);
  window.open(url, "_blank", "noopener,noreferrer");
}

/** Download an authorized file via api-client (credentials + 401 refresh). */
export async function saveBlob(path: string, filename: string): Promise<void> {
  const { url } = await apiBlob(path);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Extract array items cleanly from either envelope { data: [...] } or raw [...] */
export function unwrapList<T>(res: unknown): {
  items: T[];
  meta?: Record<string, unknown>;
} {
  if (Array.isArray(res)) return { items: res as T[] };
  if (res && typeof res === "object") {
    const obj = res as Record<string, unknown>;
    if (Array.isArray(obj.data)) {
      return {
        items: obj.data as T[],
        meta: (obj.meta as Record<string, unknown>) || undefined,
      };
    }
    if (obj.data && typeof obj.data === "object") {
      const inner = obj.data as Record<string, unknown>;
      if (Array.isArray(inner.items)) {
        return { items: inner.items as T[], meta: inner };
      }
      if (Array.isArray(inner.notifications)) {
        return { items: inner.notifications as T[], meta: inner };
      }
      if (Array.isArray(inner.payments)) {
        return { items: inner.payments as T[], meta: inner };
      }
      if (Array.isArray(inner.sessions)) {
        return { items: inner.sessions as T[], meta: inner };
      }
    }
    if (Array.isArray(obj.items)) {
      return { items: obj.items as T[], meta: obj };
    }
  }
  return { items: [] };
}

export function unwrapData<T>(res: unknown): T {
  if (res && typeof res === "object" && "data" in res) {
    return (res as { data: T }).data;
  }
  return res as T;
}
