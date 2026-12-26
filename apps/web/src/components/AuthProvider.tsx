"use client";

import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { authApi } from "@/lib/api";
import { ApiError, onSessionEnded } from "@/lib/api-client";
import { useToast } from "@/components/ui/ToastProvider";
import type { SessionInfo } from "@/lib/types";

const RETRY_DELAY_MS = 10_000;

/** Network failures are not ApiErrors. None of these mean the user is signed out. */
const isTemporaryFailure = (error: unknown) =>
  !(error instanceof ApiError) || error.status === 429 || error.status >= 500;

interface AuthContextValue {
  session: SessionInfo | null;
  loading: boolean;
  refresh: () => Promise<void>;
  logout: () => Promise<void>;
  can: (permission: string) => boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

export function AuthProvider({ children }: { children: React.ReactNode }) {
  const [session, setSessionState] = useState<SessionInfo | null>(null);
  const [loading, setLoading] = useState(true);
  const hasSession = useRef(false);
  const retryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const warned = useRef(false);
  const router = useRouter();
  // Only this function is stable between renders; the full toast object is not.
  const { toast } = useToast();

  const setSession = useCallback((next: SessionInfo | null) => {
    hasSession.current = next !== null;
    setSessionState(next);
  }, []);

  const cancelRetry = useCallback(() => {
    if (retryTimer.current) clearTimeout(retryTimer.current);
    retryTimer.current = null;
  }, []);

  const refresh = useCallback(async () => {
    cancelRetry();
    try {
      const data = await authApi.me();
      warned.current = false;
      setSession(data);
    } catch (error) {
      // A confirmed end of session is handled by onSessionEnded below.
      if (isTemporaryFailure(error) && !hasSession.current) {
        // Stay in the loading state: pages send users without a session to login.
        setLoading(true);
        if (!warned.current) {
          warned.current = true;
          toast("warning", "Can't reach the server", "We will keep trying to restore your session.");
        }
        cancelRetry();
        retryTimer.current = setTimeout(() => void refresh(), RETRY_DELAY_MS);
        return;
      }
    }
    setLoading(false);
  }, [cancelRetry, setSession, toast]);

  useEffect(() => onSessionEnded(() => setSession(null)), [setSession]);

  useEffect(() => {
    void refresh();
    return cancelRetry;
  }, [cancelRetry, refresh]);

  const logout = useCallback(async () => {
    try {
      await authApi.logout();
    } catch {
      // Ignore logout error
    }
    setSession(null);
    router.push("/login");
  }, [router, setSession]);

  const can = useCallback(
    (permission: string) => {
      if (!session) return false;
      if (session.user.role === "CRM_ORGANIZATION_ADMIN") return true;
      const scope = session.permissions?.[permission];
      return Boolean(scope && scope !== "NONE");
    },
    [session],
  );

  return (
    <AuthContext.Provider value={{ session, loading, refresh, logout, can }}>
      {children}
    </AuthContext.Provider>
  );
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);
  if (!ctx) throw new Error("useAuth must be used inside AuthProvider");
  return ctx;
}
