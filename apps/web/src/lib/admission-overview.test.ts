import assert from "node:assert/strict";
import test from "node:test";
import { groupVisibleApplicationsByStudent, type VisibleAdmissionApplication } from "./admission-overview.js";

const application = (id: string, collegeId: string, preference: number): VisibleAdmissionApplication => ({
  id,
  student: { id: "student-a", fullName: "Asha Student", registrationId: "REG-A" },
  college: { id: collegeId, name: `College ${collegeId.toUpperCase()}` },
  preference,
  status: "APPLIED",
  examStatus: "PENDING",
});

test("one employee sees both assigned college applications under one student row", () => {
  const groups = groupVisibleApplicationsByStudent([
    application("app-b", "college-b", 2),
    application("app-a", "college-a", 1),
  ]);
  assert.equal(groups.length, 1);
  assert.deepEqual(groups[0]?.applications.map(({ id, preference }) => ({ id, preference })), [
    { id: "app-a", preference: 1 },
    { id: "app-b", preference: 2 },
  ]);
});

test("a single returned application stays a single-college student row", () => {
  const groups = groupVisibleApplicationsByStudent([application("app-a", "college-a", 1)]);
  assert.equal(groups.length, 1);
  assert.equal(groups[0]?.applications.length, 1);
  assert.equal("otherApplicationCount" in (groups[0] ?? {}), false);
});
