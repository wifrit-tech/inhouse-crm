"use client";

import React, { Suspense, useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { PASSWORD_HINT, PASSWORD_MIN_LENGTH, passwordPolicyError } from "@crm/shared/password";
import { authApi } from "@/lib/api";
import { ApiError } from "@/lib/api-client";
import { useToast } from "@/components/ui/ToastProvider";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Card } from "@/components/ui/Card";

/** The API's answers to a token that is expired, already used, or not a real token. */
const BAD_LINK_CODES = ["INVALID_LINK", "VALIDATION_ERROR"];

function ResetPasswordForm() {
  const token = useSearchParams().get("token")?.trim() ?? "";
  const router = useRouter();
  const toast = useToast();
  const [linkError, setLinkError] = useState(token ? "" : "This page needs the link from your password reset email. Open that link again, or request a new one.");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [loading, setLoading] = useState(false);

  const onSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const policyError = passwordPolicyError(password);
    if (policyError) {
      toast.error("Password does not meet policy", policyError);
      return;
    }
    if (password !== confirmPassword) {
      toast.error("Passwords do not match");
      return;
    }
    setLoading(true);
    try {
      await authApi.resetPassword({ token, password, confirmPassword });
      toast.success("Password reset", "Please sign in with your new password.");
      router.push("/login");
    } catch (err) {
      if (err instanceof ApiError && BAD_LINK_CODES.includes(err.code ?? ""))
        setLinkError("This reset link has expired or was already used. Links work once, for 30 minutes. Request a new one.");
      else toast.error("Reset failed", err instanceof Error ? err.message : "Please try again.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-canvas p-4">
      <Card className="w-full max-w-md p-7 shadow-floating">
        <h1 className="text-xl font-semibold text-ink">Set a new password</h1>
        {linkError ? (
          <div role="alert" className="mt-3 space-y-4 text-sm text-ink-secondary">
            <p>{linkError}</p>
            <p>On the sign-in page, choose <span className="font-medium text-ink">Forgot password?</span></p>
            <Link href="/login" className="inline-block font-medium text-brand hover:underline">Go to sign in</Link>
          </div>
        ) : (
          <form onSubmit={onSubmit} className="mt-5 space-y-4">
            <Input label="New password" type="password" autoComplete="new-password" required minLength={PASSWORD_MIN_LENGTH} hint={PASSWORD_HINT} value={password} onChange={(e) => setPassword(e.target.value)} />
            <Input label="Confirm password" type="password" autoComplete="new-password" required minLength={PASSWORD_MIN_LENGTH} value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} />
            <Button type="submit" loading={loading} className="w-full" size="lg">
              Reset Password
            </Button>
          </form>
        )}
      </Card>
    </div>
  );
}

export default function ResetPasswordPage() {
  return (
    <Suspense>
      <ResetPasswordForm />
    </Suspense>
  );
}
