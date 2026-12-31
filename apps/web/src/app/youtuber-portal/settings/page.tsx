"use client";

import { useEffect, useRef, useState } from "react";
import { Camera, KeyRound, Trash2, User } from "lucide-react";
import { PASSWORD_HINT, passwordPolicyError } from "@crm/shared/password";
import { useAuth } from "@/components/AuthProvider";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";
import { Input, Select } from "@/components/ui/Input";
import { useToast } from "@/components/ui/ToastProvider";
import { youTubersApi } from "@/lib/api";
import type { YouTuberProfile } from "@/lib/types";
import { LoadState } from "../dashboard-data";
import { useProfile } from "../profile-context";

const MAX_PHOTO_BYTES = 2 * 1024 * 1024;
const errorText = (error: unknown) => (error instanceof Error ? error.message : "Please try again.");

export default function YouTuberSettingsPage() {
  const { profile, error, reload } = useProfile();
  if (!profile) return <LoadState error={error} onRetry={reload} />;
  return (
    <div className="mx-auto max-w-3xl space-y-5">
      <h1 className="sr-only">Personal Settings</h1>
      <PhotoCard profile={profile} />
      <DetailsCard profile={profile} />
      <PasswordCard />
    </div>
  );
}

function PhotoCard({ profile }: { profile: YouTuberProfile }) {
  const toast = useToast();
  const { photoUrl, reload } = useProfile();
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);

  const save = async (action: () => Promise<unknown>, done: string) => {
    setBusy(true);
    try {
      await action();
      await reload();
      toast.success(done);
    } catch (error) {
      toast.error("Could not update photo", errorText(error));
    } finally {
      setBusy(false);
    }
  };

  const choose = (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    // Choosing the same file again must still count as a change.
    event.target.value = "";
    if (!file) return;
    if (!["image/jpeg", "image/png"].includes(file.type)) return toast.error("Choose a JPG or PNG photo");
    if (file.size > MAX_PHOTO_BYTES) return toast.error("Photo is too large", "Choose a photo of 2 MB or less.");
    void save(() => youTubersApi.uploadPhoto(file), "Photo updated");
  };

  return (
    <Card className="overflow-hidden">
      <div className="h-20 bg-gradient-to-r from-brand to-violet-500" />
      <div className="flex flex-col items-center gap-4 px-5 pb-5 text-center sm:flex-row sm:items-end sm:text-left">
        <div className="-mt-10 flex h-24 w-24 shrink-0 items-center justify-center overflow-hidden rounded-full bg-brand-soft text-brand ring-4 ring-white">
          {photoUrl ? <img src={photoUrl} alt="Your photo" className="h-full w-full object-cover" /> : <User className="h-10 w-10" />}
        </div>
        <div className="min-w-0 flex-1">
          <p className="truncate font-semibold text-ink">{profile.name}</p>
          <p className="text-xs text-ink-muted">JPG or PNG, up to 2 MB</p>
        </div>
        <div className="flex gap-2">
          <input ref={input} type="file" accept="image/jpeg,image/png" aria-label="Choose photo" className="hidden" onChange={choose} />
          <Button size="sm" variant="soft" loading={busy} icon={<Camera className="h-3.5 w-3.5" />} onClick={() => input.current?.click()}>
            {profile.hasPhoto ? "Change Photo" : "Add Photo"}
          </Button>
          {profile.hasPhoto && (
            <Button size="sm" variant="secondary" disabled={busy} icon={<Trash2 className="h-3.5 w-3.5" />} onClick={() => void save(youTubersApi.removePhoto, "Photo removed")}>
              Remove
            </Button>
          )}
        </div>
      </div>
    </Card>
  );
}

const toForm = (profile: YouTuberProfile) => ({
  name: profile.name,
  email: profile.email,
  phone: profile.phone ?? "",
  stateId: profile.stateId ?? "",
});

function DetailsCard({ profile }: { profile: YouTuberProfile }) {
  const toast = useToast();
  const { reload } = useProfile();
  const { refresh } = useAuth();
  const { name, email, phone, stateId } = toForm(profile);
  const [form, setForm] = useState(toForm(profile));
  const [currentPassword, setCurrentPassword] = useState("");
  const [saving, setSaving] = useState(false);

  // Depends on the values, so a photo change does not clear unsaved typing.
  useEffect(() => setForm({ name, email, phone, stateId }), [name, email, phone, stateId]);

  const emailChanged = form.email.trim().toLowerCase() !== email;
  const dirty = emailChanged || form.name !== name || form.phone !== phone || form.stateId !== stateId;

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setSaving(true);
    try {
      await youTubersApi.updateProfile({ ...form, ...(emailChanged ? { currentPassword } : {}) });
      setCurrentPassword("");
      await Promise.all([reload(), refresh()]);
      toast.success("Details updated", emailChanged ? "Use your new email the next time you sign in." : undefined);
    } catch (error) {
      toast.error("Could not update details", errorText(error));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card className="p-5">
      <h2 className="mb-4 flex items-center gap-2 text-sm font-semibold text-ink"><User className="h-4 w-4 text-brand" /> Personal Details</h2>
      <form onSubmit={submit} className="space-y-4">
        <div className="grid gap-4 sm:grid-cols-2">
          <Input label="Name" aria-label="Name" autoComplete="name" required minLength={2} maxLength={160} value={form.name} onChange={(e) => setForm({ ...form, name: e.target.value })} />
          <Input label="Email" aria-label="Email" type="email" autoComplete="email" required maxLength={254} value={form.email} onChange={(e) => setForm({ ...form, email: e.target.value })} />
          <Input label="Phone Number" aria-label="Phone Number" type="tel" autoComplete="tel" required maxLength={20} value={form.phone} onChange={(e) => setForm({ ...form, phone: e.target.value })} />
          <Select label="State" aria-label="State" required placeholder="Select state" value={form.stateId} onChange={(e) => setForm({ ...form, stateId: e.target.value })} options={profile.states.map((s) => ({ value: s.id, label: s.name }))} />
        </div>
        {emailChanged && (
          <div className="rounded-xl border border-amber-200 bg-amber-50 p-4">
            <p className="mb-3 text-xs text-amber-900">You sign in with this email. Check the spelling, then enter your current password to confirm.</p>
            <Input label="Current Password" aria-label="Current password to change email" type="password" autoComplete="current-password" required value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} />
          </div>
        )}
        <div className="flex justify-end">
          <Button type="submit" loading={saving} disabled={!dirty}>Save Changes</Button>
        </div>
      </form>
    </Card>
  );
}

const EMPTY = { currentPassword: "", newPassword: "", confirm: "" };

function PasswordCard() {
  const toast = useToast();
  const [form, setForm] = useState(EMPTY);
  const [saving, setSaving] = useState(false);
  const mismatch = Boolean(form.confirm) && form.confirm !== form.newPassword;

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const problem = passwordPolicyError(form.newPassword) || (form.confirm !== form.newPassword ? "The new passwords do not match." : "");
    if (problem) {
      toast.error("Check the new password", problem);
      return;
    }
    setSaving(true);
    try {
      await youTubersApi.changePassword({ currentPassword: form.currentPassword, newPassword: form.newPassword });
      setForm(EMPTY);
      toast.success("Password changed", "Your other devices were signed out.");
    } catch (error) {
      toast.error("Could not change password", errorText(error));
    } finally {
      setSaving(false);
    }
  };

  return (
    <Card className="p-5">
      <h2 className="mb-4 flex items-center gap-2 text-sm font-semibold text-ink"><KeyRound className="h-4 w-4 text-brand" /> Change Password</h2>
      <form onSubmit={submit} className="space-y-4">
        <Input label="Current Password" aria-label="Current Password" type="password" autoComplete="current-password" required value={form.currentPassword} onChange={(e) => setForm({ ...form, currentPassword: e.target.value })} />
        <div className="grid gap-4 sm:grid-cols-2">
          <Input label="New Password" aria-label="New Password" type="password" autoComplete="new-password" required hint={PASSWORD_HINT} value={form.newPassword} onChange={(e) => setForm({ ...form, newPassword: e.target.value })} />
          <Input label="Confirm New Password" aria-label="Confirm New Password" type="password" autoComplete="new-password" required error={mismatch ? "The passwords do not match." : undefined} value={form.confirm} onChange={(e) => setForm({ ...form, confirm: e.target.value })} />
        </div>
        <div className="flex justify-end">
          <Button type="submit" loading={saving}>Change Password</Button>
        </div>
      </form>
    </Card>
  );
}
