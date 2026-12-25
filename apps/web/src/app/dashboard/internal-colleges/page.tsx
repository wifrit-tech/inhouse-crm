"use client";

import Link from "next/link";
import { MAX_ADMISSION_COLLEGES_PER_EMPLOYEE } from "@crm/shared";
import { useCallback, useEffect, useMemo, useState } from "react";
import {
  workspaceApi,
  type CollegeEmployeeAccess,
  type Employee,
  type ManagedCollege,
} from "../../../lib/crm-workspace";
import { ConfirmDialog, safeUserMessage, useToast } from "../../../components/ui";

type Country = {
  id: string;
  name: string;
  isoCode: string;
  phoneCode: string | null;
  isActive: boolean;
};
const input =
  "mt-1 min-h-10 w-full rounded-lg border border-slate-300 px-3 text-sm";
const button =
  "rounded-lg bg-teal-700 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50";

export default function CollegeManagementPage() {
  const [deactivateTarget, setDeactivateTarget] = useState<ManagedCollege | null>(null);
  const toast = useToast();
  const [countries, setCountries] = useState<Country[]>([]);
  const [colleges, setColleges] = useState<ManagedCollege[]>([]);
  const [employees, setEmployees] = useState<Employee[]>([]);
  const [employeeLoadError, setEmployeeLoadError] = useState("");
  const [assignments, setAssignments] = useState<CollegeEmployeeAccess[]>([]);
  const [selectedId, setSelectedId] = useState("");
  const [editValues, setEditValues] = useState<ManagedCollege | null>(null);
  const [showInactive, setShowInactive] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const admissionEmployees = useMemo(
    () => employees.filter((employee) => employee.role === "ADMISSION"),
    [employees],
  );
  const admissionAssignments = useMemo(
    () =>
      assignments.filter(
        (assignment) => assignment.employee.role === "ADMISSION",
      ),
    [assignments],
  );

  const refresh = useCallback(async () => {
    const [countryResult, collegeResult, employeeResult] =
      await Promise.allSettled([
        workspaceApi.studentCountries(),
        workspaceApi.colleges(showInactive),
        workspaceApi.admissionEmployees(),
      ]);
    const failedLists: string[] = [];
    if (countryResult.status === "fulfilled")
      setCountries(countryResult.value.data ?? []);
    else failedLists.push("countries");
    if (collegeResult.status === "fulfilled")
      setColleges(collegeResult.value.data ?? []);
    else failedLists.push("colleges");
    if (employeeResult.status === "fulfilled") {
      setEmployees(employeeResult.value.data ?? []);
      setEmployeeLoadError("");
    } else {
      setEmployees([]);
      setEmployeeLoadError(
        employeeResult.reason instanceof Error
          ? employeeResult.reason.message
          : "Could not load employees.",
      );
    }
    return failedLists;
  }, [showInactive]);

  const getCollegeEmployees = useCallback(async (collegeId: string) => {
    const result = await workspaceApi.collegeEmployees(collegeId);
    return result.data ?? [];
  }, []);

  useEffect(() => {
    void Promise.resolve()
      .then(refresh)
      .then((failedLists) => {
        if (failedLists.length)
          setError(
            `Could not load ${failedLists.join(" and ")}. Please try again.`,
          );
      })
      .catch((reason) =>
        setError(
          reason instanceof Error
            ? reason.message
            : "Could not load college information.",
        ),
      );
  }, [refresh]);

  useEffect(() => {
    if (!selectedId) return;
    void Promise.all([
      workspaceApi.college(selectedId),
      getCollegeEmployees(selectedId),
    ])
      .then(([collegeResult, employeeAssignments]) => {
        setEditValues(collegeResult.data ?? null);
        setAssignments(employeeAssignments);
      })
      .catch((reason) =>
        setError(
          reason instanceof Error
            ? reason.message
            : "Could not load college details and assignments.",
        ),
      );
  }, [selectedId, getCollegeEmployees]);

  useEffect(() => {
    if (!selectedId) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") {
        setSelectedId("");
        setEditValues(null);
        setAssignments([]);
        setFieldErrors({});
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selectedId]);

  function closeCollegePanels() {
    setSelectedId("");
    setEditValues(null);
    setAssignments([]);
    setFieldErrors({});
    setError("");
    setNotice("");
  }

  async function retryEmployees() {
    setEmployeeLoadError("");
    try {
      const result = await workspaceApi.admissionEmployees();
      setEmployees(result.data ?? []);
    } catch (reason) {
      setEmployees([]);
      setEmployeeLoadError(
        reason instanceof Error ? reason.message : "Could not load employees.",
      );
    }
  }

  async function addCountry(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    const formElement = event.currentTarget;
    const form = new FormData(event.currentTarget);
    try {
      await workspaceApi.createStudentCountry({
        name: form.get("countryName"),
        isoCode: form.get("isoCode"),
        phoneCode: form.get("phoneCode") || null,
      });
      formElement.reset();
      const failedLists = await refresh();
      setNotice("Country added.");
      toast({ title: "Country added.", tone: "success" });
      if (failedLists.length)
        setError(
          `Country added, but could not refresh ${failedLists.join(" and ")}.`,
        );
    } catch (reason) {
      const message = safeUserMessage(reason instanceof Error ? reason.message : undefined, "Could not add country."); setError(message); toast({ title: message, tone: "error" });
    } finally {
      setBusy(false);
    }
  }

  async function addCollege(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    setBusy(true);
    setError("");
    setNotice("");
    setFieldErrors({});
    const formElement = event.currentTarget;
    const form = new FormData(event.currentTarget);
    const countryId = String(form.get("countryId") ?? "");
    const country = countries.find(
      (item) => item.id === countryId && item.isActive !== false,
    );
    if (!country) {
      setFieldErrors({ countryId: "Choose an active country." });
      setBusy(false);
      return;
    }
    try {
      const result = await workspaceApi.createCollege({
        name: String(form.get("name") ?? ""),
        city: String(form.get("city") ?? ""),
        country: country.name,
        countryId,
        code: String(form.get("code") ?? "").trim() || null,
      });
      formElement.reset();
      const failedLists = await refresh();
      setSelectedId(result.data?.id ?? "");
      setNotice("College added.");
      toast({ title: "College added.", tone: "success" });
      if (failedLists.length)
        setError(
          `College added, but could not refresh ${failedLists.join(" and ")}.`,
        );
    } catch (reason) {
      const message = safeUserMessage(reason instanceof Error ? reason.message : undefined, "Could not add college."); setError(message); toast({ title: message, tone: "error" });
    } finally {
      setBusy(false);
    }
  }

  async function saveCollege(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editValues) return;
    setBusy(true);
    setError("");
    setNotice("");
    setFieldErrors({});
    const form = new FormData(event.currentTarget);
    const countryId = String(form.get("countryId") ?? "");
    const country = countries.find(
      (item) => item.id === countryId && item.isActive !== false,
    );
    if (!country) {
      setFieldErrors({ editCountryId: "Choose an active country." });
      setBusy(false);
      return;
    }
    const changed: Record<string, string | null> = {};
    const name = String(form.get("name") ?? "").trim();
    const city = String(form.get("city") ?? "").trim();
    const code = String(form.get("code") ?? "").trim() || null;
    if (name !== editValues.name) changed.name = name;
    if (city !== editValues.city) changed.city = city;
    if (code !== editValues.code) changed.code = code;
    if (country.name !== editValues.country) changed.country = country.name;
    if (country.id !== editValues.countryId) changed.countryId = country.id;
    if (Object.keys(changed).length === 0) {
      setNotice("No changes to save.");
      setBusy(false);
      return;
    }
    try {
      const result = await workspaceApi.updateCollege(
        editValues.id,
        changed as Parameters<typeof workspaceApi.updateCollege>[1],
      );
      setEditValues(result.data ?? editValues);
      const failedLists = await refresh();
      setNotice("College updated.");
      toast({ title: "College updated.", tone: "success" });
      if (failedLists.length)
        setError(
          `College updated, but could not refresh ${failedLists.join(" and ")}.`,
        );
    } catch (reason) {
      const message = safeUserMessage(reason instanceof Error ? reason.message : undefined, "Could not update college."); setError(message); toast({ title: message, tone: "error" });
    } finally {
      setBusy(false);
    }
  }

  async function deactivate(college: ManagedCollege) {
    setDeactivateTarget(college);
  }

  async function confirmDeactivate() {
    const college = deactivateTarget;
    if (!college) return;
    setDeactivateTarget(null);
    setBusy(true);
    setError("");
    setNotice("");
    try {
      await workspaceApi.deactivateCollege(college.id);
      if (selectedId === college.id) setSelectedId("");
      const failedLists = await refresh();
      setNotice(
        "College deactivated. Existing student preferences and applications are kept.",
      );
      toast({ title: "College deactivated.", description: "Existing student preferences and applications are kept.", tone: "success" });
      if (failedLists.length)
        setError(
          `College deactivated, but could not refresh ${failedLists.join(" and ")}.`,
        );
    } catch (reason) {
      const message = safeUserMessage(reason instanceof Error ? reason.message : undefined, "Could not deactivate college."); setError(message); toast({ title: message, tone: "error" });
    } finally {
      setBusy(false);
    }
  }

  async function setEmployeeAssignment(employeeId: string, assigned: boolean) {
    if (!selectedId) return;
    setBusy(true);
    setError("");
    setNotice("");
    try {
      if (assigned)
        await workspaceApi.unassignCollegeEmployee(selectedId, employeeId);
      else await workspaceApi.assignCollegeEmployee(selectedId, employeeId);
      setAssignments(await getCollegeEmployees(selectedId));
      setNotice(
        assigned
          ? "Admission employee unassigned."
          : "Admission employee assigned.",
      );
      toast({ title: assigned ? "Admission employee unassigned." : "Admission employee assigned.", tone: "success" });
    } catch (reason) {
      const message = safeUserMessage(reason instanceof Error ? reason.message : undefined, "Could not update employee assignment."); setError(message); toast({ title: message, tone: "error" });
    } finally {
      setBusy(false);
    }
  }

  const activeCountries = countries.filter(
    (country) => country.isActive !== false,
  );

  return (
    <main className="mx-auto max-w-6xl space-y-5 p-4 md:p-8">
      <header>
        <p className="text-xs font-semibold uppercase tracking-wider text-teal-700">
          Internal CRM
        </p>
        <h1 className="mt-1 text-2xl font-semibold">Countries and colleges</h1>
      </header>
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
      <div className="grid gap-5 lg:grid-cols-2">
        <section className="rounded-xl border bg-white p-5">
          <h2 className="font-semibold">Add country</h2>
          <form onSubmit={addCountry} className="mt-4 space-y-3">
            <label className="block text-sm">
              Country name
              <input name="countryName" required className={input} />
            </label>
            <label className="block text-sm">
              ISO code
              <input
                name="isoCode"
                required
                minLength={2}
                maxLength={3}
                className={input}
              />
            </label>
            <label className="block text-sm">
              Phone code
              <input name="phoneCode" className={input} />
            </label>
            <button disabled={busy} className={button}>
              Add country
            </button>
          </form>
          <ul className="mt-5 max-h-56 space-y-2 overflow-auto text-sm">
            {countries.map((country) => (
              <li key={country.id}>
                {country.name}{" "}
                <span className="text-slate-500">({country.isoCode})</span>
                {country.isActive === false && " · Inactive"}
              </li>
            ))}
          </ul>
        </section>
        <section className="rounded-xl border bg-white p-5">
          <h2 className="font-semibold">Add college</h2>
          <form onSubmit={addCollege} className="mt-4 space-y-3">
            <label className="block text-sm">
              College name
              <input name="name" required maxLength={200} className={input} />
            </label>
            <label className="block text-sm">
              City
              <input name="city" required maxLength={120} className={input} />
            </label>
            <label className="block text-sm">
              Country
              <select
                name="countryId"
                required
                defaultValue=""
                className={input}
              >
                <option value="">Select country</option>
                {activeCountries.map((country) => (
                  <option key={country.id} value={country.id}>
                    {country.name}
                  </option>
                ))}
              </select>
              {fieldErrors.countryId && (
                <span className="text-xs text-rose-700">
                  {fieldErrors.countryId}
                </span>
              )}
            </label>
            <label className="block text-sm">
              Code (optional)
              <input name="code" maxLength={80} className={input} />
            </label>
            <button
              disabled={busy || activeCountries.length === 0}
              className={button}
            >
              Add college
            </button>
          </form>
        </section>
      </div>
      <section className="rounded-xl border bg-white p-5">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <h2 className="font-semibold">Colleges</h2>
          <label className="flex items-center gap-2 text-sm">
            <input
              type="checkbox"
              checked={showInactive}
              onChange={(event) => {
                setError("");
                setShowInactive(event.target.checked);
              }}
            />
            Show inactive
          </label>
        </div>
        {showInactive && (
          <p className="mt-2 text-sm text-amber-800">
            Inactive colleges are shown for reference. Reactivation is not
            available yet.
          </p>
        )}
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          {colleges.map((college) => (
            <button
              key={college.id}
              type="button"
              onClick={() => {
                setEditValues(null);
                setAssignments([]);
                setSelectedId(college.id);
                setError("");
                setNotice("");
              }}
              className={`rounded-lg border p-3 text-left ${selectedId === college.id ? "border-teal-600 bg-teal-50" : "border-slate-200"}`}
            >
              <span className="block font-medium">
                {college.name}
                {!college.isActive && (
                  <span className="ml-2 text-xs text-amber-700">Inactive</span>
                )}
              </span>
              <span className="text-sm text-slate-500">
                {college.city}, {college.country}
                {college.code ? ` · ${college.code}` : ""}
              </span>
            </button>
          ))}
        </div>
        {colleges.length === 0 && (
          <p className="mt-4 text-sm text-slate-500">No colleges to show.</p>
        )}
      </section>
      {editValues && selectedId && (
        <section className="grid gap-5 lg:grid-cols-2">
          <div className="rounded-xl border bg-white p-5">
            <div className="flex items-center justify-between">
              <h2 className="font-semibold">Edit college</h2>
              <button
                type="button"
                aria-label="Close edit college panel"
                onClick={closeCollegePanels}
                className="rounded-md px-2 py-1 text-xl text-slate-500 hover:bg-slate-100"
              >
                ×
              </button>
            </div>
            <form onSubmit={saveCollege} className="mt-4 space-y-3">
              <label className="block text-sm">
                Name
                <input
                  name="name"
                  required
                  maxLength={200}
                  defaultValue={editValues.name}
                  className={input}
                />
              </label>
              <label className="block text-sm">
                City
                <input
                  name="city"
                  required
                  maxLength={120}
                  defaultValue={editValues.city}
                  className={input}
                />
              </label>
              <label className="block text-sm">
                Country
                <select
                  name="countryId"
                  required
                  defaultValue={editValues.countryId ?? ""}
                  className={input}
                >
                  <option value="">Select country</option>
                  {activeCountries.map((country) => (
                    <option key={country.id} value={country.id}>
                      {country.name}
                    </option>
                  ))}
                </select>
                {fieldErrors.editCountryId && (
                  <span className="text-xs text-rose-700">
                    {fieldErrors.editCountryId}
                  </span>
                )}
              </label>
              <label className="block text-sm">
                Code (optional)
                <input
                  name="code"
                  maxLength={80}
                  defaultValue={editValues.code ?? ""}
                  className={input}
                />
              </label>
              <div className="flex flex-wrap gap-2">
                <button
                  disabled={busy || !editValues.isActive}
                  className={button}
                >
                  Save changes
                </button>
                {editValues.isActive && (
                  <button
                    type="button"
                    disabled={busy}
                    onClick={() => void deactivate(editValues)}
                    className="rounded-lg border border-rose-300 px-4 py-2.5 text-sm font-semibold text-rose-700"
                  >
                    Deactivate
                  </button>
                )}
              </div>
              <p className="text-xs text-slate-500">
                Deactivation keeps existing student preferences and
                applications. Reactivation is not available yet.
              </p>
            </form>
          </div>
          <div className="rounded-xl border bg-white p-5">
            <div className="flex items-center justify-between">
              <h2 className="font-semibold">Assign admission employees</h2>
              <button
                type="button"
                aria-label="Close admission employee panel"
                onClick={closeCollegePanels}
                className="rounded-md px-2 py-1 text-xl text-slate-500 hover:bg-slate-100"
              >
                ×
              </button>
            </div>
            <p className="mt-2 text-sm text-slate-600">
              Only active employees with the Admission role appear here. Each
              employee can access up to {MAX_ADMISSION_COLLEGES_PER_EMPLOYEE}{" "}
              colleges.
            </p>
            {employeeLoadError ? (
              <p
                role="alert"
                className="mt-3 rounded-lg bg-rose-50 p-3 text-sm text-rose-800"
              >
                Could not load employees: {employeeLoadError}
                <button
                  type="button"
                  onClick={() => void retryEmployees()}
                  className="ml-2 font-semibold underline"
                >
                  Retry
                </button>
              </p>
            ) : admissionEmployees.length === 0 ? (
              <p className="mt-3 text-sm">
                Is organization mein koi Admission employee nahi hai. Pehle
                employee ka role Admission set karein.{" "}
                <Link
                  className="font-semibold text-teal-700 underline"
                  href="/dashboard/employees"
                >
                  Employees page
                </Link>
              </p>
            ) : (
              <ul className="mt-3 space-y-3">
                {admissionEmployees.map((employee) => {
                  const assigned = admissionAssignments.some(
                    (item) => item.employeeId === employee.id,
                  );
                  const count = employee.assignedCollegeCount ?? 0;
                  const atLimit = count >= MAX_ADMISSION_COLLEGES_PER_EMPLOYEE;
                  return (
                    <li
                      key={employee.id}
                      className="flex items-center justify-between gap-3 rounded-lg border p-3"
                    >
                      <span>
                        <span className="block font-medium">
                          {employee.name}
                        </span>
                        <span className="text-xs text-slate-500">
                          {employee.email} · {employee.role} · {count}/
                          {MAX_ADMISSION_COLLEGES_PER_EMPLOYEE} colleges
                        </span>
                      </span>
                      <button
                        disabled={
                          busy || !editValues.isActive || (!assigned && atLimit)
                        }
                        title={
                          !assigned && atLimit
                            ? `This employee already has ${MAX_ADMISSION_COLLEGES_PER_EMPLOYEE} assigned colleges.`
                            : undefined
                        }
                        type="button"
                        onClick={() =>
                          void setEmployeeAssignment(employee.id, assigned)
                        }
                        className="rounded-lg border px-3 py-2 text-sm font-medium disabled:cursor-not-allowed disabled:opacity-50"
                      >
                        {assigned
                          ? "Unassign"
                          : atLimit
                            ? "Limit reached"
                            : "Assign"}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
            {!editValues.isActive && (
              <p className="mt-3 text-sm text-slate-500">
                Assignments cannot be changed while this college is inactive.
              </p>
            )}
          </div>
        </section>
      )}
      <ConfirmDialog open={Boolean(deactivateTarget)} onClose={() => setDeactivateTarget(null)} onConfirm={() => void confirmDeactivate()} title="Deactivate college" description={deactivateTarget ? `Deactivate ${deactivateTarget.name}? Existing student preferences and applications will be kept. Reactivation is not available yet.` : "Confirm deactivation."} loading={busy} />
    </main>
  );
}
