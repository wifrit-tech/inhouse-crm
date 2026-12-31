"use client";

import { useState } from "react";
import { istDay, reminderTimeError } from "@crm/shared/ist";
import { Button } from "@/components/ui/Button";
import { Input, Textarea } from "@/components/ui/Input";
import { Modal } from "@/components/ui/Modal";
import { useToast } from "@/components/ui/ToastProvider";
import { leadsApi } from "@/lib/api";

const NOTE_MAX_LENGTH = 500;

/** The date and time in India, whatever the computer's own time zone. */
export const reminderTime = (value: string) =>
  new Intl.DateTimeFormat("en-IN", { day: "2-digit", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit", timeZone: "Asia/Kolkata" }).format(new Date(value));

export function ReminderModal({ lead, onClose, onSaved }: {
  lead: { id: string; name?: string };
  onClose: () => void;
  onSaved?: () => void;
}) {
  const toast = useToast();
  const [date, setDate] = useState(() => istDay(new Date()));
  const [time, setTime] = useState("");
  const [note, setNote] = useState("");
  const [submitted, setSubmitted] = useState(false);
  const [saving, setSaving] = useState(false);

  const today = istDay(new Date());
  const wrong = reminderTimeError(date, time);
  // An empty time is pointed out only after pressing Save.
  const shown = wrong && (submitted || wrong.field === "date" || time) ? wrong : null;

  const save = async (event?: React.FormEvent) => {
    event?.preventDefault();
    if (saving) return;
    setSubmitted(true);
    if (reminderTimeError(date, time)) return;
    setSaving(true);
    try {
      await leadsApi.addReminder(lead.id, { date, time, ...(note.trim() ? { note: note.trim() } : {}) });
      toast.success("Reminder saved", "You and the employee this lead is assigned to will be notified when it is due.");
      onSaved?.();
      onClose();
    } catch (error) {
      toast.error("Could not save the reminder", error instanceof Error ? error.message : "Please try again.");
      setSaving(false);
    }
  };

  return (
    <Modal
      open
      onClose={onClose}
      title="Add Reminder"
      subtitle={lead.name || "Unnamed"}
      size="sm"
      footer={
        <>
          <Button variant="secondary" disabled={saving} onClick={onClose}>Cancel</Button>
          <Button loading={saving} onClick={() => void save()}>Save Reminder</Button>
        </>
      }
    >
      <form onSubmit={save} className="space-y-4">
        <div className="grid gap-3 sm:grid-cols-2">
          <Input
            label="Date"
            type="date"
            required
            min={today}
            value={date}
            onChange={(event) => setDate(event.target.value)}
            error={shown?.field === "date" ? shown.message : undefined}
          />
          <Input
            label="Time"
            type="time"
            required
            value={time}
            onChange={(event) => setTime(event.target.value)}
            hint="India time (IST)"
            error={shown?.field === "time" ? shown.message : undefined}
          />
        </div>
        <Textarea
          label="Note (Optional)"
          maxLength={NOTE_MAX_LENGTH}
          placeholder="What should you be reminded about?"
          value={note}
          onChange={(event) => setNote(event.target.value)}
        />
      </form>
    </Modal>
  );
}
