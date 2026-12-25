"use client";

import { useParams, useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import {
  leadRegistrationAccess,
  workspaceApi,
  type Lead,
  type WorkspaceProfile,
} from "../../../../../lib/crm-workspace";
import { Button, Input, safeUserMessage, useToast } from "../../../../../components/ui";

type RegisteredStudent = {
  studentId: string;
  studentUserId: string;
  registrationId: string;
};

export default function RegisterStudentPage() {
  const toast = useToast();
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const leadId = Array.isArray(params.id) ? params.id[0] : params.id;
  const [lead, setLead] = useState<Lead | null>(null);
  const [profile, setProfile] = useState<WorkspaceProfile | null>(null);
  const [student, setStudent] = useState<RegisteredStudent | null>(null);
  const [existingRegistrationId, setExistingRegistrationId] = useState<string | null>(null);
  const [password, setPassword] = useState("");
  const [passwordSaved, setPasswordSaved] = useState(false);
  const [deliveryNotice, setDeliveryNotice] = useState("");
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  const load = useCallback(async () => {
    if (!leadId) return;
    setLoading(true);
    setError("");
    try {
      const [leadResult, profileResult] = await Promise.all([
        workspaceApi.getLead(leadId),
        workspaceApi.currentUser(),
      ]);
      setLead(leadResult.data as Lead);
      setProfile(profileResult.data as WorkspaceProfile);
      const registeredStudent = (leadResult.data as Lead).studentProfiles?.[0];
      setExistingRegistrationId(registeredStudent?.registrationId ?? null);
    } catch (reason) {
      setLead(null);
      setError(safeUserMessage(reason instanceof Error ? reason.message : undefined, "Could not load lead details."));
    } finally {
      setLoading(false);
    }
  }, [leadId]);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load, reloadKey]);

  const register = async () => {
    if (!lead || !lead.email) {
      setError("A lead email is required to register a student account.");
      return;
    }
    setBusy(true);
    setError("");
    try {
      const result = await workspaceApi.registerStudent({ leadId: lead.id });
      if (!result.data?.studentUserId)
        throw new Error("Registration did not return a student account.");
      setStudent(result.data);
      setPassword(crypto.randomUUID());
      setPasswordSaved(false);
      toast({ title: "Student registered.", tone: "success" });
    } catch (reason) {
      const message = safeUserMessage(reason instanceof Error ? reason.message : undefined, "Student registration failed."); setError(message); toast({ title: message, tone: "error" });
    } finally {
      setBusy(false);
    }
  };

  const sharePassword = async (method: "email" | "whatsapp") => {
    if (!lead || !student || !password) return;
    const whatsappWindow = method === "whatsapp" ? window.open("about:blank", "_blank") : null;
    setBusy(true);
    setError("");
    setDeliveryNotice("");
    try {
      const passwordResult = await workspaceApi.setStudentPassword(lead.id, password, method === "email");
      setPasswordSaved(true);
      const portal = `${window.location.origin}/student/portal`;
      const loginId = passwordResult.data?.loginId ?? lead.email;
      const message = `Hello ${lead.name}, your student portal login is ready.\nPortal login link: ${portal}\nLogin ID: ${loginId}\nTemporary password: ${password}\nPlease change your password after signing in.`;
      if (method === "whatsapp") {
        const phone = (lead.phone ?? "").replace(/\D/g, "");
        if (!whatsappWindow) throw new Error("Allow pop-ups to open WhatsApp.");
        whatsappWindow.opener = null;
        whatsappWindow.location.href = `https://wa.me/${phone}?text=${encodeURIComponent(message)}`;
        setDeliveryNotice("Password saved. WhatsApp opened with the login details.");
      } else {
        setDeliveryNotice(`Login email accepted by SMTP for ${lead.email}.`);
      }
      toast({ title: method === "email" ? "Login email sent." : "WhatsApp opened with the login details.", tone: "success" });
    } catch (reason) {
      whatsappWindow?.close();
      const messageText = safeUserMessage(reason instanceof Error ? reason.message : undefined, "Could not set the student password."); setError(messageText); toast({ title: messageText, tone: "error" });
    } finally {
      setBusy(false);
    }
  };

  if (loading)
    return (
      <main className="mx-auto max-w-2xl p-8 text-center text-slate-500">
        Loading lead details…
      </main>
    );
  if (!lead || !profile)
    return (
      <main className="mx-auto max-w-2xl p-8 text-center">
        <p role="alert" className="mb-4 text-rose-700">
          {error || "Lead not found."}
        </p>
        <button
          className="rounded-lg bg-teal-700 px-4 py-2 text-white"
          onClick={() => setReloadKey((value) => value + 1)}
        >
          Retry
        </button>
      </main>
    );
  const registrationAccess = leadRegistrationAccess(profile, lead);
  if (!registrationAccess.canView)
    return (
      <main className="mx-auto max-w-2xl p-8 text-center text-slate-700">
        Registration is available only to the assigned counsellor for Internal CRM leads.
      </main>
    );

  return (
    <main className="mx-auto max-w-3xl space-y-5 p-5 md:p-9">
      <div className="flex items-center justify-between">
        <h1 className="text-3xl font-semibold">Register student</h1>
        <button
          className="text-sm text-teal-800 hover:underline"
          onClick={() => router.back()}
        >
          Back to lead
        </button>
      </div>
      {error && (
        <p
          role="alert"
          className="rounded-lg border border-rose-200 bg-rose-50 p-3 text-sm text-rose-800"
        >
          {error}
        </p>
      )}
      <section className="rounded-xl border border-slate-200 bg-white p-6 shadow-sm">
        <h2 className="mb-4 text-xl font-semibold">{lead.name}</h2>
        <p>
          <span className="text-slate-500">Email: </span>
          {lead.email || "—"}
        </p>
        {student && <p className="mt-3 font-medium">Login ID: {lead.email}</p>}
        <p>
          <span className="text-slate-500">Phone: </span>
          {lead.phone || "—"}
        </p>
        {registrationAccess.registered ? (
          <p role="status" className="mt-5 text-sm text-emerald-800">
            Registered · Registration ID: {existingRegistrationId ?? lead.studentProfiles?.[0]?.registrationId ?? "—"}
          </p>
        ) : !student ? (
          <Button
            type="button"
            disabled={busy || !lead.email}
            loading={busy}
            className="mt-5"
            onClick={() => void register()}
          >
            Register student
          </Button>
        ) : (
          <div className="mt-5 space-y-4">
            <p role="status" className="text-sm text-emerald-800">
              Student account created · Registration ID:{" "}
              {student.registrationId}
            </p>
            <div>
              <div className="flex gap-2">
                <Input
                  label="Temporary password"
                  className="px-3 py-2"
                  type="text"
                  autoComplete="off"
                  value={password}
                  onChange={(event) => {
                    setPassword(event.target.value);
                    setPasswordSaved(false);
                  }}
                />
                <button
                  className="rounded-lg border border-slate-300 px-3 py-2"
                  onClick={() => {
                    setPassword(crypto.randomUUID());
                    setPasswordSaved(false);
                  }}
                >
                  Generate
                </button>
              </div>
              <p className="mt-1 text-xs text-slate-500">
                This value exists only on this screen until you leave. The API
                never returns a password.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <button
                disabled={busy || !password}
                className="rounded-lg bg-teal-700 px-4 py-2 text-white disabled:opacity-50"
                onClick={() => void sharePassword("email")}
              >
                Send by Email
              </button>
              <button
                disabled={busy || !password}
                className="rounded-lg bg-emerald-700 px-4 py-2 text-white disabled:opacity-50"
                onClick={() => void sharePassword("whatsapp")}
              >
                Send by WhatsApp
              </button>
            </div>
            {passwordSaved && (
              <p role="status" className="text-sm text-emerald-800">
                Password saved. The student must change it after signing in.
              </p>
            )}
            {deliveryNotice && (
              <p role="status" className="text-sm text-emerald-800">
                {deliveryNotice}
              </p>
            )}
          </div>
        )}
      </section>
    </main>
  );
}
