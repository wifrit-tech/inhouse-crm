import { listActiveOrganizationIds } from "../../lib/prisma.js";
import { sendDueReminders } from "./reminder-service.js";

const SWEEP_INTERVAL_MS = 15 * 1000;
const failure = (error: unknown) => (error instanceof Error ? error.name : "UNKNOWN");

/** Sends due reminders every 15 seconds. Reminders that fell due while the API was stopped are sent when it starts. */
export const startReminderWorker = () => {
  let running = false;
  const sweep = async () => {
    if (running) return;
    running = true;
    try {
      for (const organizationId of await listActiveOrganizationIds())
        await sendDueReminders(organizationId).catch((error) =>
          console.error("LEAD_REMINDERS_FAILED", { organizationId, code: failure(error) }));
    } catch (error) {
      console.error("LEAD_REMINDER_SWEEP_FAILED", failure(error));
    } finally {
      running = false;
    }
  };
  void sweep();
  const timer = setInterval(() => void sweep(), SWEEP_INTERVAL_MS);
  timer.unref();
  return () => clearInterval(timer);
};
