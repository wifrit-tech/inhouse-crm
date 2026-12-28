"use client";

import { useState } from "react";
import { Copy, Eye, KeyRound, Mail, MessageCircle } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/ToastProvider";
import { authApi } from "@/lib/api";
import { formatDateTime, passwordPolicyError } from "@/lib/cn";
import type { LeadRecord, LeadStudent, StudentLoginChannel } from "@/lib/types";

interface StudentLoginDialogProps {
  lead: LeadRecord;
  student: LeadStudent;
  /** Only the assigned counsellor may set a password. The API enforces the same rule. */
  canSet: boolean;
  onClose: () => void;
  onChanged: () => Promise<void>;
}

const statusText: Record<LeadStudent["loginStatus"], string> = {
  NOT_SET: "No temporary password is saved. Set one to send the login details.",
  TEMPORARY: "",
  EXPIRED: "The temporary password expired after 72 hours. Set a new one.",
  SET_BY_STUDENT: "Password set by student. Resetting it replaces their password.",
  CANCELLED: "This registration is cancelled.",
};

export function StudentLoginDialog({ lead, student, canSet, onClose, onChanged }: StudentLoginDialogProps) {
  const toast = useToast();
  const [password, setPassword] = useState("");
  const [viewed, setViewed] = useState<{ loginId: string; password?: string } | null>(null);
  const [replacing, setReplacing] = useState(false);
  const [notice, setNotice] = useState("");
  const [busy, setBusy] = useState<StudentLoginChannel | "SET" | null>(null);
  const active = student.loginStatus === "TEMPORARY" && !replacing;

  const save = async () => {
    const problem = passwordPolicyError(password);
    if (problem) {
      toast.error("Choose a stronger password", problem);
      return;
    }
    setBusy("SET");
    try {
      await authApi.setStudentPassword({ leadId: lead.id, password });
      setPassword("");
      setViewed(null);
      setNotice("Password saved. It has not been sent yet.");
      await onChanged();
      setReplacing(false);
    } catch (err) {
      toast.error("Could not set password", err instanceof Error ? err.message : "Please try again.");
    } finally {
      setBusy(null);
    }
  };

  const share = async (channel: StudentLoginChannel) => {
    // Browsers block a window opened after the request, so open it first.
    const chat = channel === "WHATSAPP" ? window.open("about:blank", "_blank") : null;
    setBusy(channel);
    setNotice("");
    try {
      if (channel === "WHATSAPP" && !chat) throw new Error("Allow pop-ups for this site to open WhatsApp.");
      const login = await authApi.shareStudentLogin(lead.id, channel);
      if (channel === "VIEW") setViewed(login);
      if (channel === "EMAIL") setNotice(`Login details emailed to ${login.loginId}.`);
      if (channel === "COPY") {
        await navigator.clipboard.writeText(login.message ?? "");
        setNotice("Login details copied.");
      }
      if (chat) {
        chat.opener = null;
        chat.location.href = `https://wa.me/${(lead.phone ?? "").replace(/\D/g, "")}?text=${encodeURIComponent(login.message ?? "")}`;
        setNotice(`WhatsApp opened for ${lead.phone}. Press Send there to deliver the message.`);
      }
    } catch (err) {
      chat?.close();
      toast.error("Could not share the login details", err instanceof Error ? err.message : "Please try again.");
    } finally {
      setBusy(null);
    }
  };

  const action = (channel: StudentLoginChannel, label: string, icon: React.ReactNode) => (
    <Button size="sm" variant="secondary" loading={busy === channel} disabled={Boolean(busy)} icon={icon} onClick={() => void share(channel)}>
      {label}
    </Button>
  );

  return (
    <Modal open onClose={onClose} title="Student Login Details" subtitle={`Registration ID: ${student.registrationId || "—"}`} size="sm">
      <div className="space-y-4">
        {active ? (
          <>
            <p className="text-xs text-ink-secondary">
              Temporary password active until {formatDateTime(student.loginExpiresAt)}. Sending it again does not change it.
            </p>
            {viewed && (
              <div className="space-y-1 rounded-xl border border-borderline bg-slate-50/70 p-3 text-sm text-ink">
                <p>Login ID: <span className="select-all font-medium">{viewed.loginId}</span></p>
                <p>Password: <span className="select-all font-mono">{viewed.password}</span></p>
              </div>
            )}
            <div className="flex flex-wrap gap-2">
              {!viewed && action("VIEW", "View", <Eye className="h-3.5 w-3.5" />)}
              {action("EMAIL", "Send by Email", <Mail className="h-3.5 w-3.5" />)}
              {action("WHATSAPP", "Send by WhatsApp", <MessageCircle className="h-3.5 w-3.5" />)}
              {action("COPY", "Copy", <Copy className="h-3.5 w-3.5" />)}
            </div>
            {canSet && (
              <button type="button" className="text-xs font-medium text-brand hover:underline" onClick={() => { setReplacing(true); setNotice(""); }}>
                Set a different password
              </button>
            )}
          </>
        ) : (
          <>
            {statusText[student.loginStatus] && <p className="text-xs text-ink-secondary">{statusText[student.loginStatus]}</p>}
            {canSet && student.loginStatus !== "CANCELLED" && (
              <form className="space-y-3" onSubmit={(e) => { e.preventDefault(); void save(); }}>
                <Input
                  label="Temporary Password"
                  hint="At least 12 characters with uppercase, lowercase, a number and a special character."
                  autoComplete="off"
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                />
                <Button type="submit" size="sm" loading={busy === "SET"} icon={<KeyRound className="h-3.5 w-3.5" />}>
                  Save Password
                </Button>
              </form>
            )}
          </>
        )}
        {notice && <p role="status" className="text-xs font-medium text-emerald-700">{notice}</p>}
      </div>
    </Modal>
  );
}
