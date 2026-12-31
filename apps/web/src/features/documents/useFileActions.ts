"use client";

import { useState } from "react";
import { useToast } from "@/components/ui/ToastProvider";
import { errorText } from "@/features/batches/types";
import { openBlob, saveBlob } from "@/lib/api-client";
import { documentsApi } from "./types";

interface FileRef { studentId: string; documentId: string; fileName: string }

/** Opens or saves a private file. `busy` names the button that is working. */
export function useFileActions() {
  const toast = useToast();
  const [busy, setBusy] = useState("");
  const open = async ({ studentId, documentId, fileName }: FileRef, action: "view" | "download") => {
    setBusy(`${action}:${documentId}`);
    try {
      if (action === "view") await openBlob(documentsApi.viewPath(studentId, documentId));
      else await saveBlob(documentsApi.downloadPath(studentId, documentId), fileName);
    } catch (failure) {
      toast.error("Could not open the file", errorText(failure));
    } finally {
      setBusy("");
    }
  };
  return { busy, open };
}
