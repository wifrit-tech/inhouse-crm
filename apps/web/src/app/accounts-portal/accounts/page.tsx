"use client";

import { ReceivingAccounts } from "@/features/payments/registration/ReceivingAccounts";
import { PortalHeading } from "../portal-ui";

export default function ReceivingAccountsPage() {
  return (
    <div className="space-y-6 pt-6">
      <PortalHeading title="Receiving Accounts" subtitle="Where students pay the registration fee. The first account that is on and has room today is offered first." />
      <ReceivingAccounts />
    </div>
  );
}
