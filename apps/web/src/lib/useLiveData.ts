"use client";

import { useCallback, useEffect, useRef } from "react";

const REFRESH_INTERVAL_MS = 15_000;

export interface LiveRun {
  /**
   * "load": the screen opened or its filters changed. "action": the user changed something.
   * "background": the timer or a return to the tab. It must not show spinners or errors, or fill in forms.
   */
  kind: "load" | "action" | "background";
  /** False once a newer request has started or the screen has closed. Ignore the reply then. */
  isCurrent: () => boolean;
}

/**
 * Loads a screen's data and keeps it fresh: when `load` changes, when the user returns to the tab, and every
 * 15 seconds while the tab is visible. Wrap `load` in useCallback. Returns a function to call after an action.
 */
export function useLiveData(load: (run: LiveRun) => Promise<void>, enabled = true): () => Promise<void> {
  const latestLoad = useRef(load);
  latestLoad.current = load;
  const state = useRef({ version: 0, running: null as Promise<void> | null, queued: null as Promise<void> | null });

  const start = useCallback((kind: LiveRun["kind"]) => {
    const current = state.current;
    const version = ++current.version;
    const isCurrent = () => version === current.version;
    current.running = latestLoad.current({ kind, isCurrent }).catch(() => undefined).finally(() => {
      if (isCurrent()) current.running = null;
    });
    return current.running;
  }, []);

  useEffect(() => {
    if (!enabled) return;
    const current = state.current;
    void start("load");
    return () => {
      current.version += 1;
      current.running = null;
    };
  }, [load, enabled, start]);

  useEffect(() => {
    if (!enabled) return;
    let timer: ReturnType<typeof setInterval> | undefined;
    const refresh = () => {
      if (!state.current.running) void start("background");
    };
    const updateTimer = () => {
      clearInterval(timer);
      timer = document.visibilityState === "visible" ? setInterval(refresh, REFRESH_INTERVAL_MS) : undefined;
    };
    const onReturn = () => {
      updateTimer();
      if (document.visibilityState === "visible") refresh();
    };
    // The browser may bring back a saved copy of the page, for example with the Back button.
    const onPageShow = (event: PageTransitionEvent) => {
      if (event.persisted) onReturn();
    };
    updateTimer();
    document.addEventListener("visibilitychange", onReturn);
    window.addEventListener("focus", onReturn);
    window.addEventListener("pageshow", onPageShow);
    return () => {
      clearInterval(timer);
      document.removeEventListener("visibilitychange", onReturn);
      window.removeEventListener("focus", onReturn);
      window.removeEventListener("pageshow", onPageShow);
    };
  }, [enabled, start]);

  /** A request already running may have read old data, so this waits for it and then reads again. */
  return useCallback(() => {
    const current = state.current;
    current.queued ??= Promise.resolve(current.running).then(() => {
      current.queued = null;
      return start("action");
    });
    return current.queued;
  }, [start]);
}
