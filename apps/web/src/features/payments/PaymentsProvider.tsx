"use client";

import React, { createContext, useCallback, useContext, useMemo, useState } from "react";
import { useToast } from "@/components/ui/ToastProvider";
import { paymentsApi } from "@/lib/api";
import { unwrapData } from "@/lib/api-client";
import type { PaymentRecord } from "@/lib/types";
import { useLiveData, type LiveRun } from "@/lib/useLiveData";

export type PaymentStatusKey = "PENDING" | "VERIFIED" | "REJECTED";

interface PaymentsContextValue {
  /** Every submitted payment, newest submission first. */
  payments: PaymentRecord[];
  counts: Record<"ALL" | PaymentStatusKey, number>;
  totalCollected: number;
  canDecide: boolean;
  status: "loading" | "ready" | "error";
  load: (run: LiveRun) => Promise<void>;
}

const PaymentsContext = createContext<PaymentsContextValue | null>(null);

/** The API also returns placeholder rows created before a student uploads any proof. */
const isSubmitted = (p: PaymentRecord) =>
  p.status !== "PENDING" || (Boolean(p.hasProof) && Number(p.amount) > 0);

const submittedTime = (p: PaymentRecord) => new Date(p.submittedAt || p.createdAt || 0).getTime();

export function PaymentsProvider({ children }: { children: React.ReactNode }) {
  const toast = useToast();
  const [rows, setRows] = useState<PaymentRecord[]>([]);
  const [canDecide, setCanDecide] = useState(false);
  const [status, setStatus] = useState<PaymentsContextValue["status"]>("loading");

  const load = useCallback(async (run: LiveRun) => {
    try {
      const data = unwrapData<{ payments?: PaymentRecord[]; canDecide?: boolean }>(await paymentsApi.list());
      if (!run.isCurrent()) return;
      setRows(data?.payments || []);
      setCanDecide(Boolean(data?.canDecide));
      setStatus("ready");
    } catch (err) {
      if (run.kind === "background" || !run.isCurrent()) return;
      setStatus("error");
      toast.error("Failed to load payments", err instanceof Error ? err.message : "Error");
    }
  }, [toast]);

  const value = useMemo<PaymentsContextValue>(() => {
    const payments = rows.filter(isSubmitted).sort((a, b) => submittedTime(b) - submittedTime(a));
    const withStatus = (key: PaymentStatusKey) => payments.filter((p) => p.status === key);
    const verified = withStatus("VERIFIED");
    return {
      payments,
      counts: {
        ALL: payments.length,
        PENDING: withStatus("PENDING").length,
        VERIFIED: verified.length,
        REJECTED: withStatus("REJECTED").length,
      },
      totalCollected: verified.reduce((sum, p) => sum + Number(p.amountPaid ?? p.amount ?? 0), 0),
      canDecide,
      status,
      load,
    };
  }, [rows, canDecide, status, load]);

  return <PaymentsContext.Provider value={value}>{children}</PaymentsContext.Provider>;
}

/** Call once per page: the open page keeps the shared list fresh. */
export function usePayments() {
  const ctx = useContext(PaymentsContext);
  if (!ctx) throw new Error("usePayments must be used inside PaymentsProvider");
  return { ...ctx, reload: useLiveData(ctx.load) };
}
