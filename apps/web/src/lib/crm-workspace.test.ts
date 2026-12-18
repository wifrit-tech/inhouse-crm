import assert from "node:assert/strict";
import test from "node:test";
import { parseDynamicCsvAnalysisResponse } from "./crm-workspace";

test("dynamic CSV analyze response matches the API shape and has no client-side rows", () => {
  const response = parseDynamicCsvAnalysisResponse({
    jobId: "job-1",
    status: "PENDING",
    totalRows: 1,
    headers: [{ index: 0, label: "Phone Number" }],
    suggestedMapping: { phone: { column: 0, match: "name" } },
    referenceOptions: {},
    defaults: { requiredFields: ["phone", "source", "branch"] },
    warnings: [],
  });

  assert.equal(response.jobId, "job-1");
  assert.equal(response.totalRows, 1);
  assert.equal("rows" in response, false);
});

test("dynamic CSV analyze rejects an unexpected response with a readable error", () => {
  assert.throws(
    () => parseDynamicCsvAnalysisResponse({ headers: [], rows: [] }),
    /CSV analysis returned an incomplete response/,
  );
});
