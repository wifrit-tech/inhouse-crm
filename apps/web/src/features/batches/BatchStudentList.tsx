"use client";

import React, { useState } from "react";
import { PageHeader } from "@/components/layout/PageHeader";
import { AddStudentsModal } from "./AddStudentsModal";
import { BatchStudentsTable } from "./BatchStudentsTable";
import { useBatchReference } from "./hooks";

/** Batch Assign List and Batch Final List. Students move between them by themselves. */
export function BatchStudentList({ list }: { list: "assigned" | "final" }) {
  const { reference, reload } = useBatchReference();
  const [adding, setAdding] = useState(false);
  const [refreshKey, setRefreshKey] = useState(0);
  return (
    <>
      <PageHeader
        title={list === "final" ? "Batch Final List" : "Batch Assign List"}
        subtitle={list === "final"
          ? "Invitation received, visa received and flight ticket completed."
          : "Students in a batch whose documents are not all complete yet."}
      />
      <BatchStudentsTable list={list} reference={reference} refreshKey={refreshKey} onAdd={() => setAdding(true)} onChanged={() => void reload()} />
      {adding && (
        <AddStudentsModal
          reference={reference}
          onClose={() => setAdding(false)}
          onAdded={() => {
            setAdding(false);
            setRefreshKey((key) => key + 1);
            void reload();
          }}
        />
      )}
    </>
  );
}
