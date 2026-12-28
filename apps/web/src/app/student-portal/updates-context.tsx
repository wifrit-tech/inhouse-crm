"use client";

import { createContext, useCallback, useContext, useMemo, useState } from "react";
import { studentsApi } from "@/lib/api";
import { unwrapData } from "@/lib/api-client";
import type { StudentUpdateItem } from "@/lib/types";
import { useLiveData, type LiveRun } from "@/lib/useLiveData";

interface StudentUpdates {
  updates: StudentUpdateItem[];
  unreadCount: number;
  state: "loading" | "ready" | "failed";
  markSeen: (through: string) => Promise<void>;
}

const UpdatesContext = createContext<StudentUpdates>({ updates: [], unreadCount: 0, state: "loading", markSeen: async () => undefined });

/** Loads the updates once for the whole portal, so the sidebar count and the Updates page always agree. */
export function StudentUpdatesProvider({ children }: { children: React.ReactNode }) {
  const [feed, setFeed] = useState<{ updates: StudentUpdateItem[]; unreadCount: number } | null>(null);
  const [failed, setFailed] = useState(false);
  const reload = useLiveData(useCallback(async (run: LiveRun) => {
    try {
      const data = unwrapData<{ updates: StudentUpdateItem[]; unreadCount: number }>(await studentsApi.updates());
      if (!run.isCurrent()) return;
      setFeed(data);
      setFailed(false);
    } catch {
      if (run.isCurrent()) setFailed(true);
    }
  }, []));
  const markSeen = useCallback(async (through: string) => {
    try {
      await studentsApi.markUpdatesSeen(through);
      await reload();
    } catch {
      // They stay unread and are marked the next time the page is open.
    }
  }, [reload]);
  const value = useMemo<StudentUpdates>(() => ({
    updates: feed?.updates ?? [],
    unreadCount: feed?.unreadCount ?? 0,
    state: feed ? "ready" : failed ? "failed" : "loading",
    markSeen,
  }), [failed, feed, markSeen]);
  return <UpdatesContext.Provider value={value}>{children}</UpdatesContext.Provider>;
}

export const useStudentUpdates = () => useContext(UpdatesContext);

export function UnreadUpdatesCount() {
  const { unreadCount } = useStudentUpdates();
  if (!unreadCount) return null;
  return <span className="rounded-full bg-brand px-1.5 py-0.5 text-[11px] font-semibold leading-none text-white lg:ml-auto">
    {unreadCount > 99 ? "99+" : unreadCount}<span className="sr-only"> new</span>
  </span>;
}
