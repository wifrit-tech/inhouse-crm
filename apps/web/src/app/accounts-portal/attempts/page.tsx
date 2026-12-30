"use client";

import { PaymentAttempts } from "@/features/payments/registration/PaymentAttempts";
import { PortalHeading } from "../portal-ui";

export default function PaymentAttemptsPage() {
  return (
    <div className="space-y-6 pt-6">
      <PortalHeading title="Payment Attempts" subtitle="Every try to pay the registration fee, with its result and reference." />
      <PaymentAttempts />
    </div>
  );
}
