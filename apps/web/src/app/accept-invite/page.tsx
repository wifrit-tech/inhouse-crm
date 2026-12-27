"use client";

import React, { useState } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { authApi } from "@/lib/api";
import { useToast } from "@/components/ui/ToastProvider";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Card } from "@/components/ui/Card";
import { useAuth } from "@/components/AuthProvider";
import { PASSWORD_HINT, PASSWORD_MIN_LENGTH, passwordPolicyError } from "@crm/shared/password";

function AcceptInviteForm() {
  const params = useSearchParams();
  const router = useRouter();
  const toast = useToast();
  const { refresh } = useAuth();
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
      await authApi.acceptInvite({ token: token.trim(), password, confirmPassword });
      await refresh();
      toast.success("Invitation accepted", "Your account is now active.");
      router.push("/");
    } catch (err) {
      toast.error("Could not accept invite", err instanceof Error ? err.message : "Invalid link.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-canvas p-4">
      <Card className="w-full max-w-md p-7 shadow-floating">
        <h1 className="text-xl font-semibold text-ink">Accept your invitation</h1>
        <p className="mt-1 text-sm text-ink-secondary">
          Create a strong password to activate your EduFlow CRM workspace account.
        </p>
        <form onSubmit={onSubmit} className="mt-5 space-y-4">
          <Input
            label="Invite token"
            required
            value={token}
            onChange={(e) => setToken(e.target.value)}
          />
          <Input
            label="New password"
            type="password"
            required
            minLength={PASSWORD_MIN_LENGTH}
            hint={PASSWORD_HINT}
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          <Input
            label="Confirm password"
            type="password"
            required
            minLength={PASSWORD_MIN_LENGTH}
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
          />
          <Button type="submit" loading={loading} className="w-full" size="lg">
            Activate Account
          </Button>
        </form>
      </Card>
    </div>
  );
}

export default function AcceptInvitePage() {
  return (
    <Suspense>
      <AcceptInviteForm />
    </Suspense>
  );
}
