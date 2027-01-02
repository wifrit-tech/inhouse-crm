"use client";

import React, { useState } from "react";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { PageHeader } from "@/components/layout/PageHeader";
import { Tabs } from "@/components/ui/Tabs";
import { useDocumentData } from "@/features/documents/useDocumentData";
import { HistoryList } from "./HistoryList";
import { handoverApi, type HandoverReference } from "./types";
import { WithUsList } from "./WithUsList";

/** Document Handover: the students whose documents are with us, and the handovers so far. The tab is in the address. */
export function HandoverPage() {
  const router = useRouter(), pathname = usePathname();
  const tab = useSearchParams().get("tab") === "history" ? "history" : "with-us";
  const [total, setTotal] = useState<number>();
  const { data: reference } = useDocumentData<HandoverReference>(handoverApi.referenceData);
  return (
    <>
      <PageHeader title="Document Handover" subtitle="Give the original documents back to the student. The student and a parent sign for them." />
      <Tabs
        className="mb-4"
        variant="underline"
        items={[{ id: "with-us", label: "Documents With Us", count: total }, { id: "history", label: "Handover History" }]}
        active={tab}
        onChange={(id) => router.replace(`${pathname}?tab=${id}`, { scroll: false })}
      />
      {tab === "history" ? <HistoryList reference={reference} /> : <WithUsList reference={reference} onTotal={setTotal} />}
    </>
  );
}
