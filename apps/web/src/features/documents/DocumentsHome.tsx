"use client";

import { useEffect } from "react";
import { usePathname, useRouter } from "next/navigation";
import { useAuth } from "@/components/AuthProvider";
import { documentLinks, documentsBase } from "./nav";

/** Opens the first page of the module that this person may use. */
export function DocumentsHome() {
  const auth = useAuth(), router = useRouter(), base = documentsBase(usePathname());
  const first = documentLinks(auth, base)[0]?.href;
  useEffect(() => {
    if (first) router.replace(first);
  }, [first, router]);
  return null;
}
