import { PaymentsProvider } from "@/features/payments/PaymentsProvider";
import { AccountsPortalShell } from "./portal-shell";

export default function AccountsPortalLayout({ children }: { children: React.ReactNode }) {
  return (
    <AccountsPortalShell>
      <PaymentsProvider>{children}</PaymentsProvider>
    </AccountsPortalShell>
  );
}
