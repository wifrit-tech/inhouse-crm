import assert from "node:assert/strict";
import test from "node:test";
import { classifyAgentStudentCsvMatch, filterAgentStudentImportVisibility } from "./import-service.js";
import { findAgentStudentIdentityMatches, mapAgentStudentCsvRowToInput } from "./student-service.js";
import { parseAgentStudentImportCsv } from "../leads/import-csv.js";

const csv = (text: string) => Buffer.from(text, "utf8");

test("Agent Student CSV accepts flexible headers and maps branch/state aliases", () => {
  const parsed = parseAgentStudentImportCsv("agent-students.csv", csv("First Name,Mobile,Date of Birth,Branch ID or name,State ID or name,College/University,Agent (optional per row)\nAsha,+91 98765 43210,2005-01-02,branch-a,state-a,North College,Agent A"));
  assert.deepEqual(parsed.rows[0]?.values, {
    firstname: "Asha", phone: "+91 98765 43210", dob: "2005-01-02", branch: "branch-a", state: "state-a", college: "North College", agent: "Agent A",
  });
});

test("Agent Student CSV rejects missing required headers without changing Lead import behavior", () => {
  assert.throws(() => parseAgentStudentImportCsv("agent-students.csv", csv("First Name,Mobile,Date of Birth,Branch\nAsha,9876543210,2005-01-02,B1")), /Missing required headers: state/);
});

test("Agent Student CSV row rejects missing required identity fields", () => {
  assert.throws(() => mapAgentStudentCsvRowToInput({ firstname: "", phone: "", dob: "" }, {
    agentId: "agent-a", branchId: "branch-a", stateId: "state-a", countryId: null, collegeId: null,
  }), /Required student fields are missing or invalid/);
});

test("CSV identity matching distinguishes phone, email, shared, and conflicting matches", () => {
  const phoneOnly = findAgentStudentIdentityMatches({ phone: "+91 98765 43210", students: [{ id: "s1", name: "Asha", phone: "09876543210", email: null }], leads: [] });
  assert.equal(classifyAgentStudentCsvMatch(phoneOnly), "PHONE");
  const emailOnly = findAgentStudentIdentityMatches({ phone: "9876500000", email: "ASHA@example.test", students: [{ id: "s1", name: "Asha", phone: "9000000000", email: "asha@example.test" }], leads: [] });
  assert.equal(classifyAgentStudentCsvMatch(emailOnly), "EMAIL");
  const sharedPhone = findAgentStudentIdentityMatches({ phone: "9876543210", students: [{ id: "s1", name: "Asha", phone: "9876543210", email: null }, { id: "s2", name: "Asha Rao", phone: "9876543210", email: null }], leads: [] });
  assert.equal(classifyAgentStudentCsvMatch(sharedPhone), "AMBIGUOUS");
  const conflict = findAgentStudentIdentityMatches({ phone: "9876543210", email: "asha@example.test", students: [{ id: "s1", name: "Asha", phone: "9876543210", email: "old@example.test" }], leads: [{ id: "l1", name: "Asha Lead", phone: "9999999999", email: "asha@example.test" }] });
  assert.equal(classifyAgentStudentCsvMatch(conflict), "AMBIGUOUS");
});

test("import history and review filters isolate uploaders unless manager or Org Admin", () => {
  assert.deepEqual(filterAgentStudentImportVisibility({ organizationId: "org-a", uploaderId: "user-a", role: "ADMISSION" }), { organizationId: "org-a", uploadedById: "user-a" });
  assert.deepEqual(filterAgentStudentImportVisibility({ organizationId: "org-a", uploaderId: "user-a", role: "ADMISSION", permissionScope: "ALL" }), { organizationId: "org-a" });
  assert.deepEqual(filterAgentStudentImportVisibility({ organizationId: "org-a", uploaderId: "user-a", role: "CRM_ORGANIZATION_ADMIN" }), { organizationId: "org-a" });
});
