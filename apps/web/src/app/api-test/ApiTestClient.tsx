"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { api } from "../../lib/api";
import {
  apiTestSections,
  type ApiTestField,
  type ApiTestOperation,
} from "../../lib/api-test/catalog";
import {
  redactSensitiveValues,
  sendApiTestRequest,
  type ApiTestResult,
} from "../../lib/api-test/request";

type SavedId = { key: string; value: string };
const getIds = (value: unknown, found: SavedId[] = []) => {
  if (Array.isArray(value)) {
    value.forEach((item) => getIds(item, found));
    return found;
  }
  if (!value || typeof value !== "object") return found;
  for (const [key, item] of Object.entries(value)) {
    if (
      typeof item === "string" &&
      /(^id$|id$)/i.test(key) &&
      item.length < 160 &&
      !item.includes("[REDACTED]")
    )
      found.push({ key, value: item });
    else getIds(item, found);
  }
  return found;
};

export default function ApiTestClient() {
  const [busyId, setBusyId] = useState<string | null>(null);
  const [values, setValues] = useState<Record<string, Record<string, string>>>(
    {},
  );
  const [files, setFiles] = useState<Record<string, Record<string, File>>>({});
  const [results, setResults] = useState<Record<string, ApiTestResult>>({});
  const [savedIds, setSavedIds] = useState<SavedId[]>([]);
  const [loginStatus, setLoginStatus] = useState("Checking session…");

  const operationById = useMemo(
    () =>
      new Map(
        apiTestSections.flatMap((section) =>
          section.operations.map(
            (operation) => [operation.id, operation] as const,
          ),
        ),
      ),
    [],
  );
  const fetchLoginStatus = useCallback(async () => {
    try {
      const response = await fetch(`${api.replace(/\/$/, "")}/api/auth/me`, {
        credentials: "include",
        cache: "no-store",
      });
      const body = await response.json().catch(() => null);
      return response.ok
        ? `Signed in${body?.user?.email ? ` as ${body.user.email}` : ""}`
        : "Signed out";
    } catch {
      return "API unavailable";
    }
  }, []);

  const checkLogin = useCallback(
    async () => setLoginStatus(await fetchLoginStatus()),
    [fetchLoginStatus],
  );

  useEffect(() => {
    void fetchLoginStatus().then(setLoginStatus);
  }, [fetchLoginStatus]);

  const run = async (operation: ApiTestOperation) => {
    if (
      operation.confirm &&
      !window.confirm(
        `This request may change CRM data or trigger an email/import. Continue with ${operation.method} ${operation.path}?`,
      )
    )
      return;
    setBusyId(operation.id);
    const result = await sendApiTestRequest(
      operation,
      values[operation.id] ?? {},
      files[operation.id] ?? {},
    );
    setResults((current) => ({ ...current, [operation.id]: result }));
    if (typeof result.response === "object" && result.response !== null)
      setSavedIds((current) => {
        const merged = [...current, ...getIds(result.response)];
        return merged
          .filter(
            (item, index) =>
              merged.findIndex(
                (other) => other.key === item.key && other.value === item.value,
              ) === index,
          )
          .slice(-80);
      });
    if (
      ["login", "mfa-verify", "accept-invite", "logout"].includes(operation.id)
    )
      await checkLogin();
    setBusyId(null);
  };

  const updateValue = (
    operationId: string,
    field: ApiTestField,
    value: string,
  ) =>
    setValues((current) => ({
      ...current,
      [operationId]: { ...current[operationId], [field.name]: value },
    }));

  return (
    <main className="mx-auto max-w-6xl space-y-6 px-5 py-8">
      <header className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-300 pb-5">
        <div>
          <p className="text-sm font-semibold uppercase tracking-wide text-indigo-700">
            Development only
          </p>
          <h1 className="mt-1 text-3xl font-semibold">API test console</h1>
          <p className="mt-2 text-sm text-slate-600">Base URL: {api}</p>
        </div>
        <div className="flex items-center gap-3">
          <span className="text-sm" role="status">
            {loginStatus}
          </span>
          <button
            className="rounded border border-slate-400 bg-white px-3 py-2 text-sm disabled:opacity-50"
            disabled={busyId !== null}
            onClick={() => void run(operationById.get("logout")!)}
          >
            Logout
          </button>
        </div>
      </header>
      <p className="rounded border border-amber-300 bg-amber-50 p-3 text-sm text-amber-950">
        Mutating requests ask for confirmation. Use a local/test organization.
        Response secrets and session tokens are masked. Webhook signatures/keys
        must be supplied by you and are never saved by this page.
      </p>
      {savedIds.length > 0 && (
        <section className="rounded border border-slate-300 bg-white p-4">
          <h2 className="font-semibold">IDs from responses</h2>
          <p className="text-sm text-slate-600">
            Use these as route IDs, lead IDs, or user IDs in the forms below.
          </p>
          <div className="mt-2 flex flex-wrap gap-2">
            {savedIds.slice(-12).map((item, index) => (
              <code
                key={`${item.key}-${item.value}-${index}`}
                className="rounded bg-slate-100 px-2 py-1 text-xs"
              >
                {item.key}: {item.value}
              </code>
            ))}
          </div>
        </section>
      )}
      {apiTestSections.map((section) => (
        <section key={section.title} className="space-y-3">
          <h2 className="border-b border-slate-300 pb-2 text-xl font-semibold">
            {section.title}
          </h2>
          {section.operations.map((operation) => {
            const busy = busyId === operation.id;
            const current = values[operation.id] ?? {};
            const result = results[operation.id];
            return (
              <article
                key={operation.id}
                className="rounded border border-slate-300 bg-white p-4"
              >
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="font-semibold">{operation.summary}</h3>
                    <code className="mt-1 block break-all text-xs text-slate-600">
                      {operation.method} {operation.path}
                    </code>
                  </div>
                  <button
                    className="rounded bg-indigo-700 px-4 py-2 text-sm font-medium text-white disabled:opacity-50"
                    disabled={busyId !== null}
                    onClick={() => void run(operation)}
                  >
                    {busy ? "Loading…" : "Send request"}
                  </button>
                </div>
                {(operation.fields?.length ?? 0) > 0 && (
                  <div className="mt-4 grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
                    {operation.fields?.map((field) => (
                      <label
                        key={field.name}
                        className="block text-sm font-medium"
                      >
                        <span>
                          {field.label ?? field.name}
                          {field.location === "path"
                            ? " (path)"
                            : field.location === "query"
                              ? " (query)"
                              : field.location === "header"
                                ? " (header)"
                                : ""}
                        </span>
                        {field.kind === "file" ? (
                          <input
                            type="file"
                            accept=".csv,text/csv"
                            className="mt-1 block w-full text-sm"
                            disabled={busyId !== null}
                            onChange={(event) => {
                              const file = event.currentTarget.files?.[0];
                              if (file)
                                setFiles((state) => ({
                                  ...state,
                                  [operation.id]: {
                                    ...state[operation.id],
                                    [field.name]: file,
                                  },
                                }));
                            }}
                          />
                        ) : field.kind === "json" ? (
                          <textarea
                            className="mt-1 min-h-24 w-full rounded border border-slate-300 p-2 font-mono text-xs"
                            value={current[field.name] ?? field.sample ?? ""}
                            disabled={busyId !== null}
                            onChange={(event) =>
                              updateValue(
                                operation.id,
                                field,
                                event.target.value,
                              )
                            }
                          />
                        ) : (
                          <>
                            <input
                              className="mt-1 w-full rounded border border-slate-300 px-2 py-2"
                              type={field.secret ? "password" : "text"}
                              placeholder={field.sample || "Enter value"}
                              value={current[field.name] ?? ""}
                              disabled={busyId !== null}
                              onChange={(event) =>
                                updateValue(
                                  operation.id,
                                  field,
                                  event.target.value,
                                )
                              }
                              list={
                                field.location === "path" ||
                                /id$/i.test(field.name)
                                  ? `saved-${operation.id}-${field.name}`
                                  : undefined
                              }
                            />
                            {(field.location === "path" ||
                              /id$/i.test(field.name)) && (
                              <datalist
                                id={`saved-${operation.id}-${field.name}`}
                              >
                                {savedIds.map((item, index) => (
                                  <option
                                    key={`${item.value}-${index}`}
                                    value={item.value}
                                  >
                                    {item.key}
                                  </option>
                                ))}
                              </datalist>
                            )}
                          </>
                        )}
                      </label>
                    ))}
                  </div>
                )}
                {result && (
                  <div className="mt-4 rounded bg-slate-50 p-3 text-sm">
                    <p>
                      <strong>Request:</strong> {result.method}{" "}
                      <span className="break-all">{result.url}</span>
                    </p>
                    <p className="mt-1">
                      <strong>Status:</strong> {result.status}
                    </p>
                    <pre className="mt-2 max-h-96 overflow-auto whitespace-pre-wrap break-words rounded border border-slate-200 bg-white p-3 text-xs">
                      {JSON.stringify(
                        redactSensitiveValues(result.response),
                        null,
                        2,
                      )}
                    </pre>
                  </div>
                )}
              </article>
            );
          })}
        </section>
      ))}
    </main>
  );
}
