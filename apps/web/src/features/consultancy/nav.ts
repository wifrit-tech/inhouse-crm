import { HandCoins, ReceiptText, Undo2, UserX, WalletCards } from "lucide-react";
import type { useAuth } from "@/components/AuthProvider";
import { canUseConsultancy, RECEIPT_PERMISSIONS } from "@/lib/nav-access";

/** Any one of the permissions opens the page. */
const PAGES: Array<{ label: string; href: string; icon: typeof HandCoins; permissions: readonly string[] }> = [
  { label: "Student Consultancy List", href: "/consultancy/students", icon: WalletCards, permissions: ["consultancy:students"] },
  { label: "Fees Receivable", href: "/consultancy/receivables", icon: HandCoins, permissions: ["consultancy:receivables"] },
  { label: "Student Receipts", href: "/consultancy/receipts", icon: ReceiptText, permissions: RECEIPT_PERMISSIONS },
  { label: "Refunds", href: "/consultancy/refunds", icon: Undo2, permissions: ["payments:write"] },
  { label: "Cancelled Students", href: "/consultancy/cancelled", icon: UserX, permissions: ["consultancy:cancelled"] },
];

/** The Consultancy pages this person may open. */
export const consultancyLinks = (auth: Pick<ReturnType<typeof useAuth>, "session">) =>
  PAGES.filter(({ permissions }) => permissions.some((permission) => canUseConsultancy(auth, permission))).map(({ label, href, icon }) => ({ label, href, icon }));
