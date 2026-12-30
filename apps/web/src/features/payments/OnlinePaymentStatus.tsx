"use client";

import { useEffect, useRef, useState } from "react";
import { CheckCircle2, Clock, Loader2 } from "lucide-react";
import { studentsApi } from "@/lib/api";
import { unwrapData } from "@/lib/api-client";
import type { PaymentLink } from "@/lib/types";

/** Waits before each check. After the last one, the webhook or background check confirms the payment. */
const CHECK_DELAYS_MS = [0, 3_000, 5_000, 8_000];

type View = "confirming" | "waiting" | "paid" | "review" | "closed";

const messages: Record<View, { title: string; detail: string }> = {
  confirming: { title: "Confirming payment", detail: "Please wait while we check with Razorpay." },
  waiting: { title: "Payment not confirmed yet", detail: "If you have paid, do not pay again. Confirmation can take up to 10 minutes, and this page will show it." },
  paid: { title: "Payment received", detail: "No receipt upload is needed. The payment section shows what is left to pay." },
  review: { title: "Payment is being checked", detail: "Do not pay again. The Accounts team will check this payment. Contact your counsellor if you need help." },
  closed: { title: "This payment link is closed", detail: "No payment was recorded for it. You can pay in the payment section below." },
};

const viewFor = (status: PaymentLink["status"]): View =>
  status === "PAID" ? "paid" : status === "REVIEW" ? "review" : "closed";

/** Shown when Razorpay sends the student back. The address only opens this box; the API decides the result. */
export function OnlinePaymentStatus({ confirmed, onResult }: { confirmed: boolean; onResult: () => void }) {
  const [result, setView] = useState<View | null>(null);
  // The webhook may confirm the payment after the checks here have stopped.
  const view = result === "waiting" && confirmed ? "paid" : result;
  const reportResult = useRef(onResult);
  reportResult.current = onResult;

  useEffect(() => {
    if (new URLSearchParams(window.location.search).get("payment") !== "return") return;
    setView("confirming");
    let stopped = false;
    const confirm = async () => {
      for (const delay of CHECK_DELAYS_MS) {
        await new Promise((resolve) => setTimeout(resolve, delay));
        if (stopped) return;
        // Refreshing the page must not start the checks again.
        window.history.replaceState(null, "", window.location.pathname);
        const link = await studentsApi.checkOwnPaymentLink().then((response) => unwrapData<PaymentLink>(response), () => null);
        if (stopped) return;
        if (link && link.status !== "ACTIVE") {
          setView(viewFor(link.status));
          reportResult.current();
          return;
        }
      }
      setView("waiting");
    };
    void confirm();
    return () => {
      stopped = true;
    };
  }, []);

  if (!view) return null;
  const Icon = view === "confirming" ? Loader2 : view === "paid" ? CheckCircle2 : Clock;
  const tone = view === "paid" ? "border-emerald-200 bg-emerald-50 text-emerald-700" : view === "confirming" ? "border-borderline bg-brand-soft/40 text-brand" : "border-amber-200 bg-amber-50 text-amber-700";
  return (
    <div role="status" className={`flex items-start gap-3 rounded-xl border p-4 ${tone}`}>
      <Icon className={`mt-0.5 h-5 w-5 shrink-0 ${view === "confirming" ? "animate-spin" : ""}`} />
      <div>
        <p className="text-sm font-semibold">{messages[view].title}</p>
        <p className="mt-0.5 text-xs text-ink-secondary">{messages[view].detail}</p>
      </div>
    </div>
  );
}
