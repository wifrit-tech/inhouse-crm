"use client";

import React, { useEffect, useState } from "react";
import Link from "next/link";
import { ArrowLeft, KeyRound, ShieldCheck, Smartphone, Trash2 } from "lucide-react";
import { AppShell } from "@/components/layout/AppShell";
import { PageHeader } from "@/components/layout/PageHeader";
import { Card } from "@/components/ui/Card";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Badge } from "@/components/ui/Badge";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/ToastProvider";
import { authApi } from "@/lib/api";
import { useAuth } from "@/components/AuthProvider";
import { unwrapList } from "@/lib/api-client";
import { formatDateTime } from "@/lib/cn";
import { PASSWORD_HINT, PASSWORD_MIN_LENGTH, passwordPolicyError } from "@crm/shared/password";
import { canUseSecurity } from "@/lib/nav-access";
import type { SessionRecord } from "@/lib/types";

export default function SecurityPage() {
  const toast = useToast();
  const auth = useAuth();
  const { session, logout } = auth;
  const canMfa = canUseSecurity(auth, "security:mfa");
  const canSessions = canUseSecurity(auth, "security:sessions");
  // Backend change-password is only for forced-change INTERNAL students.
  const showChangePassword =
    session?.workspaceType === "INTERNAL" && session?.user?.role === "STUDENT";
  const isAdmission = session?.user?.role?.toUpperCase() === "ADMISSION";
  const [mfaEnabled, setMfaEnabled] = useState(false);
  const [sessions, setSessions] = useState<SessionRecord[]>([]);
  const [setupData, setSetupData] = useState<{ secret: string; qrCode: string } | null>(null);
  const [confirmCode, setConfirmCode] = useState("");
  const [disableOpen, setDisableOpen] = useState(false);
  const [disablePassword, setDisablePassword] = useState("");
  const [disableCode, setDisableCode] = useState("");
  const [recoveryCodes, setRecoveryCodes] = useState<string[] | null>(null);
  const [pwOpen, setPwOpen] = useState(false);
  const [currentPassword, setCurrentPassword] = useState("");
  const [newPassword, setNewPassword] = useState("");
  const [busy, setBusy] = useState(false);

  const load = async () => {
    try {
      const mfa = await authApi.getMfa();
      setMfaEnabled(Boolean(mfa?.enabled));
    } catch {
      // ignore permission
    }
    try {
      const res = await authApi.getSessions();
      setSessions(unwrapList<SessionRecord>(res).items);
    } catch {
      // ignore
    }
  };

  useEffect(() => {
    load();
  }, []);

  const startSetup = async () => {
    setBusy(true);
    try {
      const res = await authApi.setupMfa();
      setSetupData({ secret: res.secret, qrCode: res.qrCode });
      toast.info("Scan QR code", "Confirm with a 6-digit code from your app.");
    } catch (err) {
      toast.error("MFA setup failed", err instanceof Error ? err.message : "Error");
    } finally {
      setBusy(false);
    }
  };

  const confirmMfa = async () => {
    setBusy(true);
    try {
      const res = await authApi.confirmMfa(confirmCode.trim());
      setSetupData(null);
      setConfirmCode("");
      setMfaEnabled(true);
      setRecoveryCodes(res.recoveryCodes || []);
      toast.success("MFA enabled", "Save your recovery codes now — they are shown only once.");
    } catch (err) {
      toast.error("Verification failed", err instanceof Error ? err.message : "Invalid code");
    } finally {
      setBusy(false);
    }
  };

  const disableMfa = async () => {
    setBusy(true);
    try {
      await authApi.disableMfa({ password: disablePassword, code: disableCode });
      setDisableOpen(false);
      setMfaEnabled(false);
      toast.success("MFA disabled", "Sessions were signed out. Please sign in again.");
      // Backend revokes all refresh tokens + clears cookies on disable.
      await logout();
    } catch (err) {
      toast.error("Could not disable MFA", err instanceof Error ? err.message : "Error");
    } finally {
      setBusy(false);
    }
  };

  const changePassword = async () => {
    const policyError = passwordPolicyError(newPassword);
    if (policyError) {
      toast.error("Password does not meet policy", policyError);
      return;
    }
    setBusy(true);
    try {
      await authApi.changePassword({ currentPassword, newPassword });
      setPwOpen(false);
      setCurrentPassword("");
      setNewPassword("");
      toast.success("Password updated successfully");
    } catch (err) {
      toast.error("Password update failed", err instanceof Error ? err.message : "Error");
    } finally {
      setBusy(false);
    }
  };

  const revokeOne = async (s: SessionRecord) => {
    try {
      await authApi.revokeSession(s.id);
      toast.success("Session revoked");
      if (s.current) {
        await logout();
        return;
      }
      load();
    } catch (err) {
      toast.error("Revoke failed", err instanceof Error ? err.message : "Error");
    }
  };

  const revokeAll = async () => {
    try {
      await authApi.revokeAllSessions();
      toast.success("All sessions revoked", "Please sign in again.");
      await logout();
    } catch (err) {
      toast.error("Revoke failed", err instanceof Error ? err.message : "Error");
    }
  };

  return (
    <AppShell>
      <PageHeader
        title="Security & Sessions"
        subtitle="Manage password, two-factor authentication (MFA), and active device sessions."
        actions={
          isAdmission ? (
            <Link href="/admission-portal"><Button variant="secondary" icon={<ArrowLeft className="h-4 w-4" />}>Back</Button></Link>
          ) : showChangePassword ? (
            <Button variant="secondary" icon={<KeyRound className="h-4 w-4" />} onClick={() => setPwOpen(true)}>
              Change Password
            </Button>
          ) : undefined
        }
      />

      {!canMfa && !canSessions && (
        <Card className="p-5 text-sm text-ink-secondary">
          Two-factor authentication and session settings are not turned on for your account. Ask your organization admin if you need them.
        </Card>
      )}

      <div className="grid gap-5 lg:grid-cols-2">
        {canMfa && <Card className="p-5">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand-soft text-brand">
                <ShieldCheck className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-sm font-semibold text-ink">Two-Factor Authentication</h2>
                <p className="text-xs text-ink-secondary">Protect your account with TOTP MFA.</p>
              </div>
            </div>
            <Badge tone={mfaEnabled ? "emerald" : "amber"}>{mfaEnabled ? "Enabled" : "Not Enabled"}</Badge>
          </div>
          <div className="mt-4 flex gap-2">
            {mfaEnabled ? (
              <Button variant="danger" onClick={() => setDisableOpen(true)}>
                Disable MFA
              </Button>
            ) : (
              <Button loading={busy} onClick={startSetup}>
                Enable MFA
              </Button>
            )}
          </div>
        </Card>}

        {canSessions && <Card className="p-5">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-3">
              <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-sky-50 text-sky-600">
                <Smartphone className="h-5 w-5" />
              </div>
              <div>
                <h2 className="text-sm font-semibold text-ink">Active Sessions</h2>
                <p className="text-xs text-ink-secondary">{sessions.length} device(s) signed in</p>
              </div>
            </div>
            {sessions.length > 0 && (
              <Button variant="danger" size="sm" onClick={revokeAll}>
                Revoke All
              </Button>
            )}
          </div>
          <div className="mt-4 divide-y divide-borderline">
            {sessions.map((s) => (
              <div key={s.id} className="flex items-center justify-between gap-3 py-2.5">
                <div className="min-w-0">
                  <p className="truncate text-xs font-medium text-ink">
                    {s.userAgent || "Browser Session"}{" "}
                    {s.current && <Badge tone="emerald" className="ml-1">Current</Badge>}
                  </p>
                  <p className="text-[11px] text-ink-muted">
                    {s.ipAddress || "—"} • Last active {formatDateTime(s.lastUsedAt || s.signedInAt)}
                  </p>
                </div>
                <Button variant="ghost" size="sm" onClick={() => revokeOne(s)} icon={<Trash2 className="h-3.5 w-3.5 text-rose-500" />}>
                  Revoke
                </Button>
              </div>
            ))}
          </div>
        </Card>}
      </div>

      {/* MFA Setup Modal */}
      <Modal
        open={Boolean(setupData)}
        onClose={() => setSetupData(null)}
        title="Configure Authenticator App"
        subtitle="Scan the QR code below and enter the 6-digit confirmation code."
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setSetupData(null)}>Cancel</Button>
            <Button loading={busy} onClick={confirmMfa}>Confirm & Enable</Button>
          </>
        }
      >
        {setupData && (
          <div className="space-y-4 text-center">
            {setupData.qrCode && (
              <img src={setupData.qrCode} alt="MFA QR Code" className="mx-auto h-44 w-44 rounded-lg border border-borderline p-2" />
            )}
            <p className="rounded-lg bg-slate-50 p-2 font-mono text-xs text-ink-secondary break-all">
              {setupData.secret}
            </p>
            <Input
              label="6-digit verification code"
              value={confirmCode}
              onChange={(e) => setConfirmCode(e.target.value)}
              placeholder="123456"
            />
          </div>
        )}
      </Modal>

      {/* Recovery Codes Modal (shown once after MFA confirm) */}
      <Modal
        open={Boolean(recoveryCodes)}
        onClose={() => setRecoveryCodes(null)}
        title="MFA Recovery Codes"
        subtitle="Save these codes somewhere safe. Each can be used once if you lose your authenticator."
        size="sm"
        footer={<Button onClick={() => setRecoveryCodes(null)}>Done</Button>}
      >
        <div className="space-y-2">
          {(recoveryCodes || []).map((code) => (
            <p key={code} className="rounded-lg bg-slate-50 p-2 text-center font-mono text-sm text-ink">
              {code}
            </p>
          ))}
        </div>
      </Modal>

      {/* Disable MFA Modal */}
      <Modal
        open={disableOpen}
        onClose={() => setDisableOpen(false)}
        title="Disable MFA"
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setDisableOpen(false)}>Cancel</Button>
            <Button variant="danger" loading={busy} onClick={disableMfa}>Disable MFA</Button>
          </>
        }
      >
        <div className="space-y-3">
          <Input label="Current password" type="password" value={disablePassword} onChange={(e) => setDisablePassword(e.target.value)} />
          <Input label="6-digit MFA code" maxLength={20} value={disableCode} onChange={(e) => setDisableCode(e.target.value)} />
        </div>
      </Modal>

      {/* Change Password Modal */}
      <Modal
        open={pwOpen}
        onClose={() => setPwOpen(false)}
        title="Change Password"
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setPwOpen(false)}>Cancel</Button>
            <Button loading={busy} onClick={changePassword}>Save Password</Button>
          </>
        }
      >
        <div className="space-y-3">
          <Input label="Current password" type="password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} />
          <Input label="New password" type="password" minLength={PASSWORD_MIN_LENGTH} hint={PASSWORD_HINT} value={newPassword} onChange={(e) => setNewPassword(e.target.value)} />
        </div>
      </Modal>
    </AppShell>
  );
}
