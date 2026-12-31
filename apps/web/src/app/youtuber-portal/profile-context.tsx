"use client";

import { createContext, useCallback, useContext, useEffect, useState } from "react";
import { youTubersApi } from "@/lib/api";
import { apiBlob, unwrapData } from "@/lib/api-client";
import type { YouTuberProfile } from "@/lib/types";

interface ProfileValue {
  profile: YouTuberProfile | null;
  photoUrl: string;
  error: string;
  reload: () => Promise<void>;
}

const ProfileContext = createContext<ProfileValue | null>(null);

/** Shares the profile between the account icon and the settings page, so a new photo shows in both. */
export function ProfileProvider({ children }: { children: React.ReactNode }) {
  const [profile, setProfile] = useState<YouTuberProfile | null>(null);
  const [photoUrl, setPhotoUrl] = useState("");
  const [error, setError] = useState("");

  const reload = useCallback(async () => {
    try {
      const next = unwrapData<YouTuberProfile>(await youTubersApi.profile());
      setProfile(next);
      setError("");
      // A photo that cannot be loaded only means the icon is shown instead.
      setPhotoUrl(next.hasPhoto ? await apiBlob(youTubersApi.photoPath).then(({ url }) => url, () => "") : "");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Could not load your settings. Please try again.");
    }
  }, []);

  useEffect(() => void reload(), [reload]);
  useEffect(() => () => {
    if (photoUrl) URL.revokeObjectURL(photoUrl);
  }, [photoUrl]);

  return <ProfileContext.Provider value={{ profile, photoUrl, error, reload }}>{children}</ProfileContext.Provider>;
}

export function useProfile() {
  const value = useContext(ProfileContext);
  if (!value) throw new Error("useProfile must be used inside ProfileProvider");
  return value;
}
