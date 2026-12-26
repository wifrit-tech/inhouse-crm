"use client";

import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { useToast } from "@/components/ui/ToastProvider";
import { paymentsApi } from "@/lib/api";
import { unwrapData } from "@/lib/api-client";
import type { PaymentRecord } from "@/lib/types";

export type PaymentStatusKey = "PENDING" | "VERIFIED" | "REJECTED";

interface PaymentsContextValue {
  /** Every submitted payment, newest submission first. */
  payments: PaymentRecord[];
  counts: Record<"ALL" | PaymentStatusKey, number>;
  totalCollected: number;
  canDecide: boolean;
  status: "loading" | "ready" | "error";
  reload: () => Promise<void>;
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
  const latestRequest = useRef(0);

  const reload = useCallback(async () => {
    const request = ++latestRequest.current;
    try {
      const data = unwrapData<{ payments?: PaymentRecord[]; canDecide?: boolean }>(await paymentsApi.list());
      if (request !== latestRequest.current) return;
      setRows(data?.payments || []);
      setCanDecide(Boolean(data?.canDecide));
      setStatus("ready");
    } catch (err) {
      if (request !== latestRequest.current) return;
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
      reload,
    };
  }, [rows, canDecide, status, reload]);

  return <PaymentsContext.Provider value={value}>{children}</PaymentsContext.Provider>;
}

/** Call once per page: opening the page refreshes the shared list. */
export function usePayments(): PaymentsContextValue {
  const ctx = useContext(PaymentsContext);
  if (!ctx) throw new Error("usePayments must be used inside PaymentsProvider");
  const { reload } = ctx;
  useEffect(() => {
    void reload();
  }, [reload]);
  return ctx;
}
