"use client";

import { useEffect } from "react";
import { useRouter } from "next/navigation";
import { useAuth } from "@/components/AuthProvider";
import { canUseDocuments } from "@/lib/nav-access";

/** Admission staff see these pages only with the documents permission. The API checks every request as well. */
export default function AdmissionDocumentsLayout({ children }: { children: React.ReactNode }) {
  const auth = useAuth();
  const router = useRouter();
  const allowed = canUseDocuments(auth);

  useEffect(() => {
    if (!allowed) router.replace("/admission-portal");
  }, [allowed, router]);

  return allowed ? children : null;
}
