import { listActiveOrganizationIds } from "../../lib/prisma.js";
import { sendVisaAlerts } from "./visa-alerts.js";

const SWEEP_INTERVAL_MS = 60 * 60 * 1000;
const failure = (error: unknown) => (error instanceof Error ? error.name : "UNKNOWN");

/**
 * Checks the visa alerts when the API starts and then every hour, so each day's alerts go out in the first hour after
 * midnight in India. Each alert is sent once, however often this runs.
 */
export const startVisaAlertWorker = () => {
  let running = false;
  const sweep = async () => {
    if (running) return;
    running = true;
    try {
      for (const organizationId of await listActiveOrganizationIds())
        await sendVisaAlerts(organizationId).catch((error) =>
          console.error("VISA_ALERTS_FAILED", { organizationId, code: failure(error) }));
    } catch (error) {
      console.error("VISA_ALERT_SWEEP_FAILED", failure(error));
    } finally {
      running = false;
    }
  };
  void sweep();
  const timer = setInterval(() => void sweep(), SWEEP_INTERVAL_MS);
  timer.unref();
  return () => clearInterval(timer);
};
