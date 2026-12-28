"use client";

import React, { Suspense, useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { authApi } from "@/lib/api";
import { useToast } from "@/components/ui/ToastProvider";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Card } from "@/components/ui/Card";
import { passwordPolicyError } from "@/lib/cn";

function ResetPasswordForm() {
  const params = useSearchParams();
  const router = useRouter();
  const toast = useToast();
  const [token, setToken] = useState(params.get("token") || "");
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
      await authApi.resetPassword({ token: token.trim(), password, confirmPassword });
      toast.success("Password reset", "Please sign in with your new password.");
      router.push("/login");
    } catch (err) {
      toast.error("Reset failed", err instanceof Error ? err.message : "Invalid or expired link.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-canvas p-4">
      <Card className="w-full max-w-md p-7 shadow-floating">
        <h1 className="text-xl font-semibold text-ink">Set a new password</h1>
        <p className="mt-1 text-sm text-ink-secondary">
          Enter your reset token and choose a new password.
        </p>
        <form onSubmit={onSubmit} className="mt-5 space-y-4">
          <Input
            label="Reset token"
            required
            value={token}
            onChange={(e) => setToken(e.target.value)}
          />
          <Input
            label="New password"
            type="password"
            required
            minLength={12}
            hint="12+ characters with upper, lower, number & special character"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <Input
            label="Confirm password"
            type="password"
            required
            minLength={12}
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
          />
          <Button type="submit" loading={loading} className="w-full" size="lg">
            Reset Password
          </Button>
        </form>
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
