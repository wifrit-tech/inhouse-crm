
export const api =
  process.env.NEXT_PUBLIC_API_URL ?? "http://localhost:4000";

const getCsrfToken = () => {
  const match = document.cookie.match(/(?:^|;\s*)crm_csrf=([^;]+)/);
  return match ? decodeURIComponent(match[1]) : null;
};

const refreshFlights = new Map<string, Promise<boolean>>();
const sessionGenerations = new Map<string, number>();

const isRefreshExempt = (path: string) =>
  /\/api\/(auth\/(login|mfa\/verify|refresh|logout)|platform\/auth\/(login|refresh|logout))$/.test(path);

const isExpiredAccessResponse = async (response: Response) => {
  if (response.status !== 401) return false;
  const payload = await response.clone().json().catch(() => ({}));
  return payload?.error === "ACCESS_TOKEN_EXPIRED";
};

const endInvalidSession = (platform: boolean) => {
  const key = platform ? "crm:platform-logout" : "crm:logout";
  const login = platform ? "/platform/login" : "/login";
  try {
    localStorage.setItem(key, String(Date.now()));
  } finally {
    if (window.location.pathname !== login) window.location.replace(login);
  }
};

const refreshSession = async (platform: boolean) => {
  const key = platform ? "platform" : "tenant";
  const existing = refreshFlights.get(key);
  if (existing) return existing;

  const flight = (async () => {
    try {
      await initializeCsrf();
      const csrfToken = getCsrfToken();
      if (!csrfToken) return false;
      const path = platform ? "/api/platform/auth/refresh" : "/api/auth/refresh";
      const response = await fetch(`${api}${path}`, {
        method: "POST",
        credentials: "include",
        headers: { "X-CSRF-Token": csrfToken },
        cache: "no-store",
      });
      if (response.ok) {
        sessionGenerations.set(key, (sessionGenerations.get(key) ?? 0) + 1);
        return true;
      }
      if (response.status === 401) {
        const payload = await response.clone().json().catch(() => ({}));
        if (payload?.error === "INVALID_SESSION") endInvalidSession(platform);
      }
      return false;
    } catch {
      return false;
    } finally {
      refreshFlights.delete(key);
    }
  })();
  refreshFlights.set(key, flight);
  return flight;
};

const initializeCsrf = async () => {
  if (getCsrfToken()) return;

  const response = await fetch(`${api}/api/health`, {
    method: "GET",
    credentials: "include",
    cache: "no-store",
  });

  if (!response.ok) {
    throw new Error("CSRF initialization failed");
  }

  if (!getCsrfToken()) {
    throw new Error("CSRF cookie was not created");
  }
};

export const csrfFetch = async (
  input: RequestInfo | URL,
  init: RequestInit = {},
) => {
  const method = (init.method ?? "GET").toUpperCase();

  const headers = new Headers(init.headers);

  if (
    ["POST", "PUT", "PATCH", "DELETE"].includes(method)
  ) {
    await initializeCsrf();

    const csrfToken = getCsrfToken();

    if (!csrfToken) {
      throw new Error("CSRF token missing");
    }

    headers.set("X-CSRF-Token", csrfToken);
  }

  if (input instanceof Request) {
    throw new Error("Pass a URL instead of a Request object to csrfFetch");
  }
  const url = new URL(input.toString(), api).toString();

  const requestInit: RequestInit = {
    ...init,
    method,
    headers,
    credentials: "include",
  };
  const path = new URL(url).pathname;
  const platform = path.startsWith("/api/platform/");
  const generationKey = platform ? "platform" : "tenant";
  const generation = sessionGenerations.get(generationKey) ?? 0;
  const response = await fetch(url, requestInit);
  if (isRefreshExempt(path) || !(await isExpiredAccessResponse(response))) return response;

  if ((sessionGenerations.get(generationKey) ?? 0) === generation) {
    if (!(await refreshSession(platform))) return response;
  }
  return fetch(url, requestInit);
};
