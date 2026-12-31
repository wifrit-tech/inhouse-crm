import assert from "node:assert/strict";
import test from "node:test";
import { publicActivity } from "./student-detail.js";

const activity = (type: string, metadata: unknown) =>
  publicActivity({ id: "a", type, metadata, createdAt: new Date(0), actor: { name: "Counsellor" } });

test("a YouTuber never sees staff notes, reasons or internal IDs", () => {
  const result = JSON.stringify([
    activity("FOLLOW_UP_SET", { action: "FOLLOW_UP_COMPLETED", followUpId: "secret-id", notes: "secret-note", outcomeReason: "secret-reason", callOutcome: "CALL_PICKUP" }),
    activity("MARKED_LOST", { before: "NEW", after: "LOST", lostReason: "secret-lost" }),
    activity("NOTE_ADDED", { noteId: "secret-note-id" }),
    activity("UPDATED", { before: { name: "secret-name" }, after: { name: "secret-name" } }),
    activity("ASSIGNED", { toEmployeeId: "secret-user", fromEmployeeName: null, toEmployeeName: "Asha", jobId: "secret-job" }),
  ]);
  assert.equal(result.includes("secret"), false);
  assert.equal(result.includes("CALL_PICKUP") && result.includes("Asha"), true);
});
