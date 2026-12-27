"use client";

import React, { useState } from "react";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { Suspense } from "react";
import { authApi } from "@/lib/api";
import { isBadLinkError } from "@/lib/api-client";
import { useToast } from "@/components/ui/ToastProvider";
import { Button } from "@/components/ui/Button";
import { Input } from "@/components/ui/Input";
import { Card } from "@/components/ui/Card";
import { useAuth } from "@/components/AuthProvider";
import { PASSWORD_HINT, PASSWORD_MIN_LENGTH, passwordPolicyError } from "@crm/shared/password";

function AcceptInviteForm() {
  const token = useSearchParams().get("token")?.trim() ?? "";
  const router = useRouter();
  const toast = useToast();
  const { refresh } = useAuth();
  const [linkError, setLinkError] = useState(token ? "" : "This page needs the link from your invitation email. Open that link again.");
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
      await authApi.acceptInvite({ token, password, confirmPassword });
      await refresh();
      toast.success("Invitation accepted", "Your account is now active.");
      router.push("/");
    } catch (err) {
      if (isBadLinkError(err))
        setLinkError("This invitation link no longer works. It may have expired after 7 days, been used already, or been replaced by a newer invitation.");
      else toast.error("Could not accept invite", err instanceof Error ? err.message : "Please try again.");
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-canvas p-4">
      <Card className="w-full max-w-md p-7 shadow-floating">
        <h1 className="text-xl font-semibold text-ink">Accept your invitation</h1>
        {linkError ? (
          <div role="alert" className="mt-3 space-y-4 text-sm text-ink-secondary">
            <p>{linkError}</p>
            <p>If you already created your password, sign in. Otherwise, ask the person who invited you for a new invitation.</p>
            <Link href="/login" className="inline-block font-medium text-brand hover:underline">Go to sign in</Link>
          </div>
        ) : (
          <>
            <p className="mt-1 text-sm text-ink-secondary">
              Create a strong password to activate your EduFlow CRM workspace account.
            </p>
            <form onSubmit={onSubmit} className="mt-5 space-y-4">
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
          </>
        )}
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
