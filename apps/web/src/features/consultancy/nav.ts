import { HandCoins, UserX, WalletCards } from "lucide-react";
import type { useAuth } from "@/components/AuthProvider";
import { canUseConsultancy } from "@/lib/nav-access";

const PAGES = [
  { label: "Student Consultancy List", href: "/consultancy/students", icon: WalletCards, permission: "consultancy:students" },
  { label: "Fees Receivable", href: "/consultancy/receivables", icon: HandCoins, permission: "consultancy:receivables" },
  { label: "Cancelled Students", href: "/consultancy/cancelled", icon: UserX, permission: "consultancy:cancelled" },
];

/** The Consultancy pages this person may open. */
export const consultancyLinks = (auth: Pick<ReturnType<typeof useAuth>, "session">) =>
  PAGES.filter(({ permission }) => canUseConsultancy(auth, permission)).map(({ label, href, icon }) => ({ label, href, icon }));
