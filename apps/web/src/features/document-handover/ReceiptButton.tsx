"use client";

import React, { useState } from "react";
import { Download } from "lucide-react";
import { Button, type ButtonSize } from "@/components/ui/Button";
import { useToast } from "@/components/ui/ToastProvider";
import { errorText } from "@/features/batches/types";
import { saveBlob } from "@/lib/api-client";
import { handoverApi, type SavedHandover } from "./types";

/** Downloads the signed receipt. */
export function ReceiptButton({ handover, label = "Receipt", size = "sm", className }: { handover: SavedHandover; label?: string; size?: ButtonSize; className?: string }) {
  const toast = useToast();
  const [loading, setLoading] = useState(false);
  const download = async () => {
    setLoading(true);
    try {
      await saveBlob(handoverApi.receiptPath(handover.handoverId), `handover-${handover.receiptNo}.pdf`);
    } catch (error) {
      toast.error("The receipt could not be opened", errorText(error));
    } finally {
      setLoading(false);
    }
  };
  return <Button size={size} variant="soft" className={className} loading={loading} icon={<Download className="h-3.5 w-3.5" />} aria-label={`Receipt ${handover.receiptNo}`} onClick={() => void download()}>{label}</Button>;
}
