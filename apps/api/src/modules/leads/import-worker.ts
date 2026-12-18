import { listActiveOrganizationIds } from "../../lib/prisma.js";
import {
  claimQueuedLeadImport,
  cleanupStaleLeadImportDrafts,
  processLeadImport,
  recoverStaleLeadImports,
} from "./import-service.js";

const SWEEP_INTERVAL_MS = 5_000;

const errorInfo = (error: unknown) => ({
  errorName: error instanceof Error ? error.name : "UnknownError",
  errorCode:
    error && typeof error === "object" && "code" in error && typeof error.code === "string"
      ? error.code
      : "UNKNOWN",
});

let stopped = false;
const activeOrganizations = new Set<string>();
const rerunOrganizations = new Set<string>();
const activeTasks = new Set<Promise<void>>();
let lastRecoveryAt = 0;

// Ek organization ki queue tab tak process karta hai jab tak koi QUEUED job bacha ho.
const drainOrganization = async (organizationId: string) => {
  do {
    rerunOrganizations.delete(organizationId);
    while (!stopped) {
      const jobId = await claimQueuedLeadImport(organizationId);
      if (!jobId) break; // queue khaali -> worker ruk gaya, koi log nahi
      console.info("Lead import started", { organizationId, jobId });
      try {
        await processLeadImport(organizationId, jobId);
        console.info("Lead import finished", { organizationId, jobId });
      } catch (error) {
        console.error("Lead import failed", { organizationId, jobId, ...errorInfo(error) });
      }
    }
  } while (!stopped && rerunOrganizations.has(organizationId));
};

// Upload ke baad (ya sweep se) call hota hai. Ek org ke liye ek hi worker chalta hai.
export const triggerLeadImportWorker = (organizationId: string): Promise<void> => {
  if (stopped) return Promise.resolve();
  if (activeOrganizations.has(organizationId)) {
    rerunOrganizations.add(organizationId); // chalte hue worker ko naya job uthane bolo
    return Promise.resolve();
  }
  activeOrganizations.add(organizationId);
  const task: Promise<void> = drainOrganization(organizationId)
    .catch((error) => {
      console.error("Lead import worker failed", { organizationId, ...errorInfo(error) });
    })
    .finally(() => {
      activeOrganizations.delete(organizationId);
      activeTasks.delete(task);
    });
  activeTasks.add(task);
  return task;
};

// Server start par ek baar + har 5 min me: atke (stale) jobs recover karo aur pending queue uthao.
const sweep = async () => {
  if (stopped) return;
  if (Date.now() - lastRecoveryAt < 30_000) return;
  try {
    const organizations = await listActiveOrganizationIds();
    for (const organizationId of organizations) {
      if (activeOrganizations.has(organizationId)) continue;
      try {
        await Promise.all([
          recoverStaleLeadImports(organizationId),
          cleanupStaleLeadImportDrafts(organizationId),
        ]);
        void triggerLeadImportWorker(organizationId); // queue khaali ho to turant band, kuch print nahi
      } catch (error) {
        console.error("Lead import recovery failed", { organizationId, ...errorInfo(error) });
      }
    }
    lastRecoveryAt = Date.now();
  } catch (error) {
    console.error("Lead import sweep failed", errorInfo(error));
  }
};

export const startLeadImportWorker = async () => {
  stopped = false;
  await sweep();
  const timer = setInterval(() => void sweep(), SWEEP_INTERVAL_MS);
  timer.unref();

  return async () => {
    stopped = true;
    clearInterval(timer);
    await Promise.allSettled([...activeTasks]);
  };
};
