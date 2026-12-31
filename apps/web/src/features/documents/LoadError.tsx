import React from "react";
import { Button } from "@/components/ui/Button";
import { Card } from "@/components/ui/Card";

export function LoadError({ message, onRetry }: { message: string; onRetry: () => void }) {
  return (
    <Card className="mb-4 flex flex-wrap items-center justify-between gap-3 p-4">
      <p role="alert" className="text-sm text-rose-700">{message}</p>
      <Button size="sm" variant="secondary" onClick={onRetry}>Try again</Button>
    </Card>
  );
}
