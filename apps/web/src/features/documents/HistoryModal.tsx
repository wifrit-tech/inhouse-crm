"use client";

import React from "react";
import { Download, Eye } from "lucide-react";
import { Button } from "@/components/ui/Button";
import { Modal } from "@/components/ui/Modal";
import { dateTime, type FileEvent, type FileVersion, type StudentFile } from "./types";
import { VerificationBadge } from "./VerificationBadge";

const titleOf = ({ action, level }: FileEvent) => (action === "UPLOADED" ? "Uploaded" : `${action === "APPROVED" ? "Approved" : "Rejected"} in Verification ${level}`);

/** Every version of one document, the newest first, with who did what and when. */
export function HistoryModal({ file, busy, onOpen, onClose }: { file: StudentFile; busy: string; onOpen: (file: FileVersion, action: "view" | "download") => void; onClose: () => void }) {
  return (
    <Modal open size="lg" title={`History of ${file.name}`} subtitle="Older files are kept and cannot be changed." onClose={onClose}>
      <ol className="space-y-4">
        {[file, ...file.older].map((version, index) => {
          const action = version.canPreview ? "view" : "download", Icon = version.canPreview ? Eye : Download;
          return (
            <li key={version.id} className="rounded-xl border border-borderline p-4">
              <div className="flex flex-wrap items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-sm font-semibold text-ink">Version {version.version}{index === 0 && " (current)"}</p>
                  <p className="break-all text-xs text-ink-muted">{version.fileName}</p>
                </div>
                <div className="flex items-center gap-2">
                  <VerificationBadge status={version.verification} />
                  <Button size="sm" variant="secondary" icon={<Icon className="h-3.5 w-3.5" />} loading={busy === `${action}:${version.id}`} disabled={Boolean(busy)} onClick={() => onOpen(version, action)}>{version.canPreview ? "View" : "Download"}</Button>
                </div>
              </div>
              <ul className="mt-3 space-y-2 border-l-2 border-borderline pl-3">
                {version.events.map((event) => (
                  <li key={event.id} className="text-sm text-ink">
                    <span className="font-medium">{titleOf(event)}</span>
                    <span className="text-xs text-ink-muted"> · {event.by ?? "Not recorded"} · {dateTime(event.at)}</span>
                    {event.remarks && <p className="whitespace-pre-wrap break-words text-xs text-ink-secondary">{event.action === "REJECTED" ? "Reason: " : "Note: "}{event.remarks}</p>}
                  </li>
                ))}
                {!version.events.length && <li className="text-xs text-ink-muted">Uploaded {dateTime(version.uploadedAt)}</li>}
              </ul>
            </li>
          );
        })}
      </ol>
    </Modal>
  );
}
