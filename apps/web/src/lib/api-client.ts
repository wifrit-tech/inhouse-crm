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

/** True when an emailed invitation or reset link is expired, already used or incomplete. */
export const isBadLinkError = (error: unknown) =>
  error instanceof ApiError && ["INVALID_LINK", "VALIDATION_ERROR"].includes(error.code ?? "");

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

const ORGANIZATION_REFRESH_URL = "/api/auth/refresh";
const PLATFORM_REFRESH_URL = "/api/platform/auth/refresh";

// Lead routes report an expired session as UNAUTHORIZED. Wrong passwords and
// MFA codes also return 401 but use other codes, so they never cause a refresh.
const EXPIRED_SESSION_CODES = new Set(["ACCESS_TOKEN_EXPIRED", "UNAUTHORIZED"]);

type RefreshOutcome = "refreshed" | "ended" | "unavailable";

interface RefreshState {
  inflight: Promise<RefreshOutcome> | null;
  /** Successful refreshes so far, so a late 401 can reuse a finished refresh. */
  completed: number;
}

const refreshStates: Record<string, RefreshState> = {
  [ORGANIZATION_REFRESH_URL]: { inflight: null, completed: 0 },
  [PLATFORM_REFRESH_URL]: { inflight: null, completed: 0 },
};

const sessionEndedListeners = new Set<() => void>();

/** Runs when the API confirms the organization session is over. Returns an unsubscribe function. */
export function onSessionEnded(listener: () => void): () => void {
  sessionEndedListeners.add(listener);
  return () => {
    sessionEndedListeners.delete(listener);
  };
}

/** Never rejects: anything other than a confirmed invalid session is "unavailable". */
async function requestRefresh(url: string): Promise<RefreshOutcome> {
  try {
    const csrf = await ensureCsrfToken();
    const res = await fetch(url, {
      method: "POST",
      credentials: "include",
      cache: "no-store",
      headers: { "X-CSRF-Token": csrf },
    });
    if (res.ok) return "refreshed";
    if (res.status !== 401) return "unavailable";
    const { code } = await parseError(res);
    return code === "INVALID_SESSION" ? "ended" : "unavailable";
  } catch {
    return "unavailable";
  }
}

/**
 * Refresh tokens are single use and shared by every tab, so tabs take turns.
 * A waiting tab then sends the new cookie. Browsers without Web Locks (or pages
 * on plain HTTP other than localhost) are only protected within one tab.
 */
async function refreshInTurn(url: string): Promise<RefreshOutcome> {
  if (typeof navigator === "undefined" || !navigator.locks) {
    return requestRefresh(url);
  }
  try {
    return await navigator.locks.request(`crm-refresh:${url}`, () =>
      requestRefresh(url),
    );
  } catch {
    // requestRefresh never rejects, so the lock itself was refused.
    return requestRefresh(url);
  }
}

function refreshSession(
  url: string,
  completedAtStart: number,
): Promise<RefreshOutcome> {
  const state = refreshStates[url]!;
  if (state.completed !== completedAtStart) return Promise.resolve("refreshed");
  if (!state.inflight) {
    state.inflight = refreshInTurn(url)
      .then((outcome) => {
        if (outcome === "refreshed") state.completed += 1;
        if (outcome === "ended" && url === ORGANIZATION_REFRESH_URL) {
          sessionEndedListeners.forEach((listener) => listener());
        }
        return outcome;
      })
      .finally(() => {
        state.inflight = null;
      });
  }
  return state.inflight;
}

interface RequestOptions extends Omit<RequestInit, "body"> {
  body?: unknown;
  query?: Record<string, string | number | boolean | undefined | null>;
  isPlatform?: boolean;
  skipRefresh?: boolean;
  rawResponse?: boolean;
  /** Called with 0 to 100 while the request body is sent. */
  onUploadProgress?: (percent: number) => void;
}

/** `fetch` cannot report how much of a file was sent, so uploads with a progress bar use XMLHttpRequest. */
const sendWithProgress = (url: string, method: string, headers: Headers, body: FormData, onProgress: (percent: number) => void) =>
  new Promise<Response>((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open(method, url);
    xhr.withCredentials = true;
    headers.forEach((value, key) => xhr.setRequestHeader(key, value));
    xhr.upload.onprogress = ({ loaded, total, lengthComputable }) => {
      if (lengthComputable) onProgress(Math.round((loaded / total) * 100));
    };
    xhr.onload = () =>
      resolve(new Response(xhr.status === 204 ? null : xhr.responseText, {
        status: xhr.status,
        headers: { "content-type": xhr.getResponseHeader("content-type") ?? "" },
      }));
    xhr.onerror = () => reject(new TypeError("Could not reach the server. Check your connection and try again."));
    xhr.send(body);
  });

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

  const refreshUrl = options.isPlatform
    ? PLATFORM_REFRESH_URL
    : ORGANIZATION_REFRESH_URL;
  const completedAtStart = refreshStates[refreshUrl]!.completed;

  const { onUploadProgress, ...fetchOptions } = options;
  const url = buildUrl(path, options.query);
  const res = onUploadProgress && isFormData ? await sendWithProgress(url, method, headers, options.body as FormData, onUploadProgress) : await fetch(url, {
    ...fetchOptions,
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

  if (res.status === 401 && !options.skipRefresh) {
    const { code } = await parseError(res.clone());
    if (code && EXPIRED_SESSION_CODES.has(code)) {
      const outcome = await refreshSession(refreshUrl, completedAtStart);
      if (outcome === "refreshed") {
        return apiRequest<T>(path, { ...options, skipRefresh: true });
      }
      if (outcome === "unavailable") {
        // The session may still be valid, so do not report this as a 401.
        throw new ApiError({
          status: 503,
          code: "SESSION_CHECK_UNAVAILABLE",
          message:
            "We could not reach the server to keep you signed in. Please try again in a moment.",
        });
      }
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
