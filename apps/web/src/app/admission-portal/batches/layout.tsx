"use client";

import { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useAuth } from "@/components/AuthProvider";
import { canUseBatches } from "@/lib/nav-access";

/** Admission staff see these pages only with batch permissions. The API checks every request as well. */
export default function AdmissionBatchesLayout({ children }: { children: React.ReactNode }) {
  const auth = useAuth();
  const pathname = usePathname();
  const router = useRouter();
  const allowed = canUseBatches(auth, ...(pathname.endsWith("/apply") ? ["batches:apply"] : []));

  useEffect(() => {
    if (!allowed) router.replace("/admission-portal");
  }, [allowed, router]);

  return allowed ? children : null;
}
