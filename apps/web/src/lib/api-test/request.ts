import { api, csrfFetch } from "../api";
import type { ApiTestField, ApiTestOperation } from "./catalog";

export type ApiTestResult = {
  method: string;
  url: string;
  status: number | "Request error" | "Network error";
  response: unknown;
};

const sensitiveKey =
  /(token|secret|password|key|signature|qrcode|recoverycode)/i;
const redactUrl = (value: string) => {
  const url = new URL(value);
  for (const key of [...url.searchParams.keys()])
    if (sensitiveKey.test(key)) url.searchParams.set(key, "[REDACTED]");
  return url.toString();
};
export const redactSensitiveValues = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(redactSensitiveValues);
  if (!value || typeof value !== "object") return value;
  return Object.fromEntries(
    Object.entries(value).map(([key, item]) => [
      key,
      sensitiveKey.test(key) ? "[REDACTED]" : redactSensitiveValues(item),
    ]),
  );
};

const valueFor = (field: ApiTestField, values: Record<string, string>) =>
  values[field.name]?.trim() ?? "";

export async function sendApiTestRequest(
  operation: ApiTestOperation,
  values: Record<string, string>,
  files: Record<string, File>,
): Promise<ApiTestResult> {
  let url = `${api.replace(/\/$/, "")}${operation.path}`;
  try {
    let path = operation.path;
    const query = new URLSearchParams();
    const headers = new Headers();
    for (const field of operation.fields ?? []) {
      const value = valueFor(field, values);
      if (field.location === "path" && value)
        path = path.replace(`:${field.name}`, encodeURIComponent(value));
      if (field.location === "query" && value) query.set(field.name, value);
      if (field.location === "header" && value) headers.set(field.name, value);
    }
    const suffix = query.toString();
    url = `${api.replace(/\/$/, "")}${path}${suffix ? `?${suffix}` : ""}`;
    const bodyFields = (operation.fields ?? []).filter(
      (field) => (field.location ?? "body") === "body",
    );
    const fileFields = bodyFields.filter((field) => field.kind === "file");
    let body: BodyInit | undefined;
    if (fileFields.length) {
      const form = new FormData();
      for (const field of bodyFields) {
        if (field.kind === "file") {
          const file = files[field.name];
          if (file) form.append(field.name, file);
        } else {
          const value =
            valueFor(field, values) ||
            (operation.id === "lead-import" && field.name === "dryRun"
              ? "true"
              : "");
          if (value) form.append(field.name, value);
        }
      }
      body = form;
    } else if (operation.rawJson) {
      const rawField = bodyFields.find((field) => field.kind === "json");
      const rawValue = rawField ? valueFor(rawField, values) : "";
      body = rawValue ? JSON.stringify(JSON.parse(rawValue)) : "{}";
      headers.set("Content-Type", "application/json");
    } else if (bodyFields.length) {
      const payload: Record<string, unknown> = {};
      for (const field of bodyFields) {
        const value = valueFor(field, values);
        if (!value) continue;
        payload[field.name] =
          field.kind === "json"
            ? JSON.parse(value)
            : field.kind === "boolean"
              ? value === "true"
              : field.kind === "number"
                ? Number(value)
                : value;
      }
      if (operation.id === "lead-import" && payload.dryRun === undefined)
        payload.dryRun = "true";
      body = JSON.stringify(payload);
      headers.set("Content-Type", "application/json");
    }
    const response = await csrfFetch(url, {
      method: operation.method,
      headers,
      ...(body ? { body } : {}),
    });
    const text = await response.text();
    let responseBody: unknown;
    try {
      responseBody = text ? JSON.parse(text) : null;
    } catch {
      responseBody = { text: text.slice(0, 16_000) };
    }
    const safe = redactSensitiveValues(responseBody);
    const display = JSON.stringify(safe);
    return {
      method: operation.method,
      url: redactUrl(url),
      status: response.status,
      response:
        display.length > 16_000
          ? `${display.slice(0, 16_000)}… [response clipped]`
          : safe,
    };
  } catch (error) {
    return {
      method: operation.method,
      url: redactUrl(url),
      status: error instanceof SyntaxError ? "Request error" : "Network error",
      response: {
        error: error instanceof Error ? error.message : "Request failed",
      },
    };
  }
}
