"use client";

import React, { useState } from "react";
import { useRouter } from "next/navigation";
import { Eye, EyeOff, GraduationCap, ShieldCheck } from "lucide-react";
import { authApi } from "@/lib/api";
import { useAuth } from "@/components/AuthProvider";
import { useToast } from "@/components/ui/ToastProvider";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { Badge } from "@/components/ui/Badge";

export default function LoginPage() {
  const router = useRouter();
  const toast = useToast();
  const { refresh } = useAuth();

  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [showPass, setShowPass] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  const [mfaOpen, setMfaOpen] = useState(false);
  const [mfaCode, setMfaCode] = useState("");
  const [mfaLoading, setMfaLoading] = useState(false);

  const [forgotOpen, setForgotOpen] = useState(false);
  const [forgotEmail, setForgotEmail] = useState("");
  const [forgotLoading, setForgotLoading] = useState(false);

  const handleLogin = async (e: React.FormEvent) => {
    e.preventDefault();
    setSubmitting(true);
    try {
      const res = await authApi.login({ email: email.trim(), password });
      if (res?.mfaRequired) {
        setMfaOpen(true);
        toast.warning("MFA code required", "Enter the 6-digit code from your authenticator app.");
        return;
      }
      const loginUser = (res as { data?: { user?: { role?: string; mustChangePassword?: boolean } } })?.data?.user;
      await refresh();
      if (loginUser?.mustChangePassword) {
        toast.warning("Password change required", "Set a new password to continue.");
        router.push("/settings/security");
        return;
      }
      toast.success("Signed in successfully", "Session is now active.");
      router.push(loginUser?.role?.toUpperCase() === "STUDENT" ? "/student-portal" : loginUser?.role?.toUpperCase() === "ADMISSION" ? "/admission-portal" : loginUser?.role?.toUpperCase() === "ACCOUNTS" ? "/accounts-portal" : loginUser?.role?.toUpperCase() === "YOUTUBER" ? "/youtuber-portal" : "/");
    } catch (err) {
      toast.error("Sign in failed", err instanceof Error ? err.message : "Invalid credentials.");
    } finally {
      setSubmitting(false);
    }
  };

  const handleMfaVerify = async (e: React.FormEvent) => {
    e.preventDefault();
    setMfaLoading(true);
    try {
      const mfaRes = await authApi.verifyMfa(mfaCode.trim());
      const mfaUser = (mfaRes as { data?: { user?: { role?: string; mustChangePassword?: boolean } } })?.data?.user;
      await refresh();
      setMfaOpen(false);
      if (mfaUser?.mustChangePassword) {
        toast.warning("Password change required", "Set a new password to continue.");
        router.push("/settings/security");
        return;
      }
      toast.success("MFA verified", "Welcome back to EduFlow CRM.");
      router.push(mfaUser?.role?.toUpperCase() === "STUDENT" ? "/student-portal" : mfaUser?.role?.toUpperCase() === "ADMISSION" ? "/admission-portal" : mfaUser?.role?.toUpperCase() === "ACCOUNTS" ? "/accounts-portal" : mfaUser?.role?.toUpperCase() === "YOUTUBER" ? "/youtuber-portal" : "/");
    } catch (err) {
      toast.error("Invalid MFA code", err instanceof Error ? err.message : "Try again.");
    } finally {
      setMfaLoading(false);
    }
  };

  const handleForgot = async (e: React.FormEvent) => {
    e.preventDefault();
    setForgotLoading(true);
    try {
      await authApi.forgotPassword(forgotEmail.trim());
      setForgotOpen(false);
      setForgotEmail("");
      toast.info("Reset link requested", "If the email exists, a reset link has been sent.");
    } catch (err) {
      toast.error("Request failed", err instanceof Error ? err.message : "Try again later.");
    } finally {
      setForgotLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen flex-col bg-canvas lg:flex-row">
      {/* Left Branding Panel */}
      <div className="hidden flex-1 flex-col justify-between border-r border-borderline bg-gradient-to-br from-indigo-50/90 via-white to-slate-50 p-10 lg:flex">
        <div className="flex items-center gap-2.5">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-brand text-white shadow-sm">
            <GraduationCap className="h-5 w-5" />
          </div>
          <div>
            <p className="text-base font-bold text-ink">EduFlow CRM</p>
            <p className="text-xs text-ink-secondary">Global Admissions & CRM Platform</p>
          </div>
        </div>

        <div className="max-w-md space-y-5">
          <Badge tone="indigo">
            <ShieldCheck className="h-3.5 w-3.5" />
            Tenant Isolated • RLS Protected
          </Badge>
          <h1 className="text-3xl font-bold tracking-tight text-ink">
            Manage leads, admissions, agents & payments in one calm workspace.
          </h1>
          <p className="text-sm leading-relaxed text-ink-secondary">
            Built for both SAAS CRM teams and INTERNAL study-abroad organizations with
            cookie-based sessions, CSRF protection, and role-scoped access control.
          </p>
          <div className="grid grid-cols-2 gap-3 pt-2">
            <div className="rounded-xl border border-borderline bg-white/90 p-3.5 shadow-card">
              <p className="text-xs font-semibold text-ink">SAAS & INTERNAL</p>
              <p className="mt-0.5 text-xs text-ink-muted">Dynamic module gating</p>
            </div>
            <div className="rounded-xl border border-borderline bg-white/90 p-3.5 shadow-card">
              <p className="text-xs font-semibold text-ink">MFA & Sessions</p>
              <p className="mt-0.5 text-xs text-ink-muted">15m access • 30d refresh</p>
            </div>
          </div>
        </div>

        <p className="text-xs text-ink-muted">© 2026 EduFlow CRM. All rights reserved.</p>
      </div>

      {/* Right Login Card */}
      <div className="flex flex-1 items-center justify-center p-6">
        <div className="w-full max-w-md rounded-modal border border-borderline bg-white p-7 shadow-floating sm:p-8">
          <div className="mb-6">
            <h2 className="text-xl font-semibold text-ink">Sign in to your account</h2>
            <p className="mt-1 text-sm text-ink-secondary">
              Use your organization email and password to continue.
            </p>
          </div>

          <form onSubmit={handleLogin} className="space-y-4">
            <Input
              label="Email address"
              type="email"
              required
              autoComplete="email"
              placeholder="name@company.com"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
            />

            <div className="relative">
              <Input
                label="Password"
                type={showPass ? "text" : "password"}
                required
                autoComplete="current-password"
                placeholder="••••••••"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
              />
              <button
                type="button"
                onClick={() => setShowPass((v) => !v)}
                className="absolute right-2.5 top-[30px] rounded p-1 text-ink-muted hover:text-ink"
                aria-label="Toggle password visibility"
              >
                {showPass ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>

            <div className="flex items-center justify-between pt-1">
              <button
                type="button"
                onClick={() => setForgotOpen(true)}
                className="text-xs font-medium text-brand hover:underline"
              >
                Forgot password?
              </button>
              <a href="/platform" className="text-xs font-medium text-ink-secondary hover:text-ink">
                Platform Admin →
              </a>
            </div>

            <Button type="submit" loading={submitting} className="w-full" size="lg">
              Sign In
            </Button>
          </form>
        </div>
      </div>

      {/* MFA Verification Modal */}
      <Modal
        open={mfaOpen}
        onClose={() => setMfaOpen(false)}
        title="Two-Factor Authentication"
        subtitle="Enter the 6-digit verification code from your authenticator app."
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setMfaOpen(false)}>
              Cancel
            </Button>
            <Button loading={mfaLoading} onClick={handleMfaVerify}>
              Verify & Continue
            </Button>
          </>
        }
      >
        <form onSubmit={handleMfaVerify} className="space-y-4">
          <Input
            label="6-digit MFA code or recovery code"
            placeholder="000000"
            maxLength={20}
            value={mfaCode}
            onChange={(e) => setMfaCode(e.target.value)}
            autoFocus
            className="text-center font-mono text-lg tracking-[0.35em]"
          />
        </form>
      </Modal>

      {/* Forgot Password Modal */}
      <Modal
        open={forgotOpen}
        onClose={() => setForgotOpen(false)}
        title="Reset your password"
        subtitle="We will send a password reset link if your email is registered."
        size="sm"
        footer={
          <>
            <Button variant="secondary" onClick={() => setForgotOpen(false)}>
              Cancel
            </Button>
            <Button loading={forgotLoading} onClick={handleForgot}>
              Send Reset Link
            </Button>
          </>
        }
      >
        <form onSubmit={handleForgot}>
          <Input
            label="Work email"
            type="email"
            required
            placeholder="you@organization.com"
            value={forgotEmail}
            onChange={(e) => setForgotEmail(e.target.value)}
          />
        </form>
      </Modal>
    </div>
  );
}
