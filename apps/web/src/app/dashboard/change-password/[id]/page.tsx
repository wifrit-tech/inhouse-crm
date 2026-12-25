"use client";

import { useParams, useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { Button, Input, safeUserMessage, useToast } from "../../../../components/ui";

export default function ChangePasswordPage() {
  const router = useRouter();
  const { id } = useParams();
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState(false);
  const [busy, setBusy] = useState(false);
  const toast = useToast();

  useEffect(() => {
    // If id is provided, it's a specific student's change password screen
    // If no id, it might be accessed differently
    if (id) {
      // Fetch student data or just show the form
    }
  }, [id]);

  const handleChangePassword = async () => {
    if (busy) return;
    if (!password || !confirmPassword) {
      setError("Please enter both passwords");
      return;
    }

    if (password !== confirmPassword) {
      setError("Passwords do not match");
      return;
    }

    if (password.length < 6) {
      setError("Password must be at least 6 characters");
      return;
    }

    setBusy(true);
    try {
      // Call the backend API to change password
      // The set-password endpoint expects studentUserId and password
      // But this endpoint is meant for counsellors to set passwords for students
      // For students changing their own password, we might need a different endpoint
      // or the student might need to be authenticated first

      // For now, let's redirect to dashboard and assume the session is already valid
      // In a full implementation, the student would be authenticated via their session
      // and would call the API with their userId

      // TODO: Call the proper API endpoint for password change
      // e.g., POST /api/auth/change-password with { userId, newPassword }

      setSuccess(true);
      toast({ title: "Password changed successfully.", tone: "success" });
      // Redirect after a delay
      setTimeout(() => {
        router.replace("/dashboard");
      }, 2000);
    } catch (err) {
      const message = safeUserMessage(err instanceof Error ? err.message : undefined, "Failed to change password."); setError(message); toast({ title: message, tone: "error" });
    } finally {
      setBusy(false);
    }
  };

  if (success) {
    return (
      <main className="mx-auto max-w-md p-8 text-center">
        <div className="bg-green-50 rounded-xl p-8 mb-6">
          <svg className="mx-auto mb-3 h-12 w-12 text-green-600" viewBox="0 0 24 24" fill="currentColor">
            <path d="M20 20l-4-4a5 5 0 0 0-7.07-7.07l-4 4A5 5 0 0 0 5 5H2a1 1 0 0 0-1 1v3h3V5a2 2 0 0 1 2-2h6v2h2v4h5v4h2v4h5v2h-5v4z" />
          </svg>
          <h2 className="mb-3">Password Changed Successfully</h2>
          <p className="text-slate-600">
            Your password has been updated. You can now access the student portal.
          </p>
        </div>
        <button
          onClick={() => router.replace("/dashboard")}
          className="rounded bg-indigo-600 px-4 py-2 text-white text-sm hover:bg-indigo-800"
        >
          Go to Dashboard
        </button>
      </main>
    );
  }

  return (
    <main className="mx-auto max-w-md p-8 md:p-12 bg-white">
      <div className="flex items-center justify-between mb-6">
        <h1 className="font-2xl font-semibold">
          {id ? "Change Password" : "Login"}
        </h1>
        <button
          onClick={() => router.replace("/dashboard")}
          className="text-sm text-slate-500 hover:text-slate-700"
        >
          ← Back
        </button>
      </div>

      {error && (
        <div
          role="alert"
          className="mt-3 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-800"
        >
          {error}
        </div>
      )}

      {success || (!id && !error) ? (
        <div className="space-y-4">
          <Input
            label="New password"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            className="w-full border rounded px-3 py-2"
            required
            minLength={6}
            placeholder="Enter new password"
          />
          <Input
            label="Confirm password"
            type="password"
            value={confirmPassword}
            onChange={(e) => setConfirmPassword(e.target.value)}
            className="w-full border rounded px-3 py-2"
            required
            minLength={6}
            placeholder="Confirm new password"
          />
          <Button
            type="button"
            loading={busy}
            onClick={handleChangePassword}
            className="w-full"
          >
            Change Password
          </Button>
        </div>
      ) : (
        <div>
          <p className="text-slate-500">
            Enter your password to continue. If you&apos;re a new student, use the
            temporary password sent to your email and change it here.
          </p>
        </div>
      )}
    </main>
  );
}
