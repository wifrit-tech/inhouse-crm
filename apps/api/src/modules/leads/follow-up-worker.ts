import { listActiveOrganizationIds } from "../../lib/prisma.js";
import { markMissedFollowUps } from "./service.js";

const SWEEP_INTERVAL_MS = 15 * 60 * 1000;
let stopped = false;

const sweep = async () => {
  try {
    const organizations = await listActiveOrganizationIds();
    const now = new Date();
    for (const organizationId of organizations) {
      try {
        await markMissedFollowUps(organizationId, now);
      } catch (error) {
        console.error("Missed follow-up sweep failed", { organizationId, error });
      }
    }
  } catch (error) {
    console.error("Missed follow-up organization sweep failed", error);
  }
};

export const startFollowUpWorker = async () => {
  stopped = false;
  await sweep();
  const timer = setInterval(() => {
    if (!stopped) void sweep();
  }, SWEEP_INTERVAL_MS);
  timer.unref();

  return () => {
    stopped = true;
    clearInterval(timer);
  };
};
