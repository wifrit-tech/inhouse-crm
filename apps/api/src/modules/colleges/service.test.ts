import assert from "node:assert/strict";
import test from "node:test";
import {
  activeCountry,
  assertAdmissionCollegeCapacity,
  assertCollegeNameAndCityAvailable,
  assignEmployeeToCollegeInTransaction,
  buildCollegeCreateData,
  buildCollegeWhere,
  buildCollegeDuplicateWhere,
  collegeCreateSchema,
  collegeListQuerySchema,
  collegeUpdateSchema,
} from "./service.js";
import { ApiError } from "../../lib/errors.js";

test("college query always scopes to the authenticated organization", () => {
  const filters = collegeListQuerySchema.parse({ search: " Delhi " });
  const where = buildCollegeWhere("org-a", filters);
  assert.equal(where.organizationId, "org-a");
  assert.equal(where.isActive, true);
  assert.equal(collegeListQuerySchema.safeParse({ organizationId: "org-b" }).success, false);
  assert.equal(collegeListQuerySchema.parse({ includeInactive: "true" }).includeInactive, true);
  assert.equal(buildCollegeWhere("org-a", { includeInactive: true }).organizationId, "org-a");
  assert.equal("isActive" in buildCollegeWhere("org-a", { includeInactive: true }), false);
});

test("Admission college assignment allows the fourth college and rejects the fifth", () => {
  assert.equal(assertAdmissionCollegeCapacity(3), undefined);
  assert.throws(
    () => assertAdmissionCollegeCapacity(4),
    (error: unknown) => error instanceof ApiError && error.status === 409 && error.reason === "ADMISSION_COLLEGE_LIMIT",
  );
});

test("admin college assignment persists a User ID access row with history and audit", async () => {
  const createdAccess: Array<Record<string, string>> = [];
  const histories: Array<Record<string, string>> = [];
  const audits: Array<Record<string, unknown>> = [];
  const tx = {
    college: { findFirst: async () => ({ id: "college-a", isActive: true }) },
    collegeApplication: { findMany: async () => [] },
    user: { findFirst: async ({ where }: { where: { id: string; organizationId: string; role: string } }) => {
      assert.deepEqual(where, { id: "admission-user-id", organizationId: "org-a", status: "ACTIVE", role: "ADMISSION" });
      return { id: "admission-user-id" };
    } },
    $queryRaw: async () => [{ id: "admission-user-id" }],
    employeeCollegeAccess: {
      findUnique: async () => null,
      count: async () => 0,
      create: async ({ data }: { data: Record<string, string> }) => { createdAccess.push(data); return data; },
    },
    employeeCollegeAccessHistory: { create: async ({ data }: { data: Record<string, string> }) => { histories.push(data); return data; } },
    auditLog: { create: async ({ data }: { data: Record<string, unknown> }) => { audits.push(data); return data; } },
  } as never;
  const result = await assignEmployeeToCollegeInTransaction(tx, "org-a", "college-a", "admission-user-id", { actorUserId: "admin-user-id" });
  assert.equal(result.created, true);
  assert.deepEqual(createdAccess, [{ organizationId: "org-a", employeeId: "admission-user-id", collegeId: "college-a" }]);
  assert.equal(histories[0]?.employeeId, "admission-user-id");
  assert.equal(audits[0]?.action, "college.employee_assigned");
});

test("college create and update reject tenant and lifecycle fields from clients", () => {
  const valid = { name: "North College", city: "Delhi", country: "India" };
  assert.equal(collegeCreateSchema.safeParse(valid).success, true);
  assert.equal(collegeCreateSchema.safeParse({ ...valid, countryId: "country-a" }).success, true);
  assert.equal(collegeCreateSchema.safeParse({ ...valid, countryId: "" }).success, false);
  assert.equal(collegeCreateSchema.safeParse({ ...valid, countryId: null }).success, false);
  assert.equal(collegeCreateSchema.safeParse({ ...valid, organizationId: "org-b" }).success, false);
  assert.equal(collegeCreateSchema.safeParse({ ...valid, state: "Samara Oblast", collegeType: "OTHER" }).success, true);
  assert.equal(collegeCreateSchema.safeParse({ ...valid, collegeType: "MEDIATOR" }).success, false);
  assert.equal(collegeUpdateSchema.safeParse({ name: "Renamed" }).success, true);
  assert.equal(collegeUpdateSchema.safeParse({ countryId: "country-a" }).success, true);
  assert.equal(collegeUpdateSchema.safeParse({ isActive: true }).success, false);
  assert.equal(collegeUpdateSchema.safeParse({ organizationId: "org-b" }).success, false);
  assert.equal(collegeUpdateSchema.safeParse({}).success, false);
});

test("college duplicate lookup matches name and city case-insensitively within one organization", () => {
  assert.deepEqual(buildCollegeDuplicateWhere("org-a", "North College", "Delhi"), {
    organizationId: "org-a",
    name: { equals: "North College", mode: "insensitive" },
    city: { equals: "Delhi", mode: "insensitive" },
  });
  assert.deepEqual(buildCollegeDuplicateWhere("org-a", "North College", "Delhi", "college-a"), {
    organizationId: "org-a",
    name: { equals: "North College", mode: "insensitive" },
    city: { equals: "Delhi", mode: "insensitive" },
    id: { not: "college-a" },
  });
});

test("college duplicate check rejects an existing match, including inactive records", async () => {
  let query: unknown;
  const tx = {
    college: { findFirst: async (args: unknown) => { query = args; return { id: "old-college" }; } },
  } as never;
  await assert.rejects(
    assertCollegeNameAndCityAvailable(tx, "org-a", "North College", "Delhi"),
    (error: unknown) => error instanceof ApiError && error.status === 409 && /name and city already exists/i.test(error.message),
  );
  assert.deepEqual(query, {
    where: {
      organizationId: "org-a",
      name: { equals: "North College", mode: "insensitive" },
      city: { equals: "Delhi", mode: "insensitive" },
    },
    select: { id: true },
  });
});

test("countryId resolves only to an active Country and uses its stored name", async () => {
  let query: unknown;
  const activeTx = {
    country: { findFirst: async (args: unknown) => { query = args; return { name: "Stored Country Name" }; } },
  } as never;
  assert.deepEqual(await activeCountry(activeTx, "country-a"), { name: "Stored Country Name" });
  assert.deepEqual(query, { where: { id: "country-a", isActive: true }, select: { name: true } });
  assert.equal(buildCollegeCreateData("org-a", { name: "North College", city: "Delhi", country: "Untrusted Body Name", countryId: "country-a" }, "Stored Country Name").country, "Stored Country Name");
  assert.equal(buildCollegeCreateData("org-a", { name: "North College", city: "Delhi", country: "Caller Country" }).country, "Caller Country");

  const inactiveTx = { country: { findFirst: async () => null } } as never;
  await assert.rejects(activeCountry(inactiveTx, "inactive-country"), (error: unknown) => error instanceof ApiError && error.status === 400);
});
