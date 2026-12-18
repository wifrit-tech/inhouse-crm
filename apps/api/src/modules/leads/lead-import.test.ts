import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import test from "node:test";
import {
  MAX_LEAD_IMPORT_ROWS,
  LEAD_IMPORT_HEADERS,
  normalizeImportHeader,
  parseLeadImportCsv,
  safeImportRowCopy,
  sanitizeImportText,
} from "./import-csv.js";
import { LeadApiError } from "./http.js";
import { createCrmLeadSchema, leadImportDynamicConfigSchema } from "@crm/shared";
import { buildDynamicLeadUpdate, buildLegacyLeadUpdate, buildNewImportAttribution, csvCell, csvDuplicateKeys, duplicateLeadUpdateFields, importOptionsSchema, normalizeImportPhone, parseAdditionalLeadFields, parseImportDate, parseImportStatus, resolveImportLeadSource, resolveImportReference } from "./import-service.js";
import { applyOrganizationScope } from "../../lib/tenant-scope.js";

const csv = (value: string) => Buffer.from(value, "utf8");
const templateRow = (overrides: Record<string, string> = {}) => LEAD_IMPORT_HEADERS.map((header) => overrides[header] ?? "");
const templateCsv = (rows: string[][] = [templateRow({ "Phone Number": "9876543210", "Lead Source": "Facebook", State: "Haryana", Branch: "Faridabad" })]) => `${LEAD_IMPORT_HEADERS.join(",")}\r\n${rows.map((row) => row.join(",")).join("\r\n")}`;

test("lead import parses BOM and accepts exact template headers", () => {
  const parsed = parseLeadImportCsv(
    "leads.csv",
    csv(`\uFEFF ${LEAD_IMPORT_HEADERS.join(" , ")} \r\n${templateRow({ "Phone Number": "9876543210", "Lead Source": "Facebook", State: "Haryana", Branch: "Faridabad", "Full Name": "Alex", Email: "alex@example.test" }).join(",")}\r\n`),
    "file",
  );
  assert.equal(parsed.headers.length, LEAD_IMPORT_HEADERS.length);
  assert.equal(parsed.rows[0].values.name, "Alex");
  assert.equal(parsed.rows[0].rowNumber, 2);
  assert.deepEqual(parsed.warnings, []);
});

test("lead import preserves physical line numbers when blank CSV lines are skipped", () => {
  const parsed = parseLeadImportCsv(
    "leads.csv",
    csv(`\r\n${templateCsv().replace("\r\n", "\r\n\r\n")}\r\n`),
  );
  assert.equal(parsed.rows[0].rowNumber, 4);
});

test("lead import rejects invalid file types, required headers, and malformed UTF-8", () => {
  assert.throws(() => parseLeadImportCsv("leads.txt", csv(templateCsv())), LeadApiError);
  assert.throws(() => parseLeadImportCsv("leads.csv", csv("Phone Number,Lead Source\nx,s")), /Missing headers:/);
  assert.throws(() => parseLeadImportCsv("leads.csv", Buffer.from([0xff, 0xfe])), /UTF-8/);
});

test("lead import bounds files and rows", () => {
  assert.throws(() => parseLeadImportCsv("leads.csv", csv(`${LEAD_IMPORT_HEADERS.join(",")}\n`)), /at least one data row/);
  const tooManyRows = `${LEAD_IMPORT_HEADERS.join(",")}\n${Array.from({ length: MAX_LEAD_IMPORT_ROWS + 1 }, () => templateRow({ "Phone Number": "9876543210", "Lead Source": "x", State: "y", Branch: "z" }).join(",")).join("\n")}`;
  assert.throws(() => parseLeadImportCsv("leads.csv", csv(tooManyRows)), /too many rows/);
});

test("lead import validates normalized Indian phone numbers", () => {
  assert.equal(normalizeImportPhone("+91 98765-43210"), "919876543210");
  assert.equal(normalizeImportPhone("9876543210"), "919876543210");
  assert.equal(normalizeImportPhone("09876543210"), "919876543210");
  assert.equal(normalizeImportPhone("+1 9876543210"), null);
  assert.equal(normalizeImportPhone("98765-4321"), null);
});

test("optional lead attributes accept null but reject invalid supplied values", () => {
  const base = { phone: "919876543210", source: "OTHER", purpose: "COURSE_ENQUIRY" };
  assert.equal(createCrmLeadSchema.safeParse(base).success, true);
  assert.equal(createCrmLeadSchema.safeParse({ ...base, neetScore: 721 }).success, false);
  assert.equal(createCrmLeadSchema.safeParse({ ...base, neetScore: 1.5 }).success, false);
  assert.equal(createCrmLeadSchema.safeParse({ ...base, hsScore: 100.01 }).success, false);
  assert.equal(createCrmLeadSchema.safeParse({ ...base, hsScore: 10.123 }).success, false);
  assert.equal(createCrmLeadSchema.safeParse({ ...base, hsPassYear: 99 }).success, false);
  assert.equal(createCrmLeadSchema.safeParse({ ...base, gender: "unknown" }).success, false);
  assert.equal(createCrmLeadSchema.safeParse({ ...base, gender: "female" }).data?.gender, "FEMALE");
  assert.equal(createCrmLeadSchema.safeParse({ ...base, parentName: "x".repeat(161) }).success, false);
  assert.equal(createCrmLeadSchema.safeParse({ ...base, address: "x".repeat(501) }).success, false);
  assert.equal(createCrmLeadSchema.safeParse({ ...base, dateOfBirth: "2026-02-30" }).success, false);
  assert.equal(createCrmLeadSchema.safeParse({ ...base, enquiryDate: "2026-02-30T00:00:00Z" }).success, false);
});

test("CSV duplicate keys treat India phone formats and email casing as equivalent", () => {
  assert.deepEqual(
    csvDuplicateKeys({ phone: "+91 98765 43210", email: "Alex@Example.test" }),
    csvDuplicateKeys({ phone: "09876543210", email: "alex@example.test" }),
  );
});

test("blank CSV emails do not produce duplicate keys", () => {
  assert.deepEqual(csvDuplicateKeys({ phonenumber: "9876543210", email: "" }).length, 1);
  assert.deepEqual(csvDuplicateKeys({ phonenumber: "9876543210" }), csvDuplicateKeys({ phonenumber: "09876543210" }));
});

test("lead import rejects empty and duplicate headers", () => {
  const valid = templateRow();
  assert.throws(() => parseLeadImportCsv("leads.csv", csv(`${LEAD_IMPORT_HEADERS.join(",")},\n${[...valid, ""].join(",")}`)), /Blank headers at column/);
  assert.throws(() => parseLeadImportCsv("leads.csv", csv(`${LEAD_IMPORT_HEADERS.join(",")},Phone Number\n${[...valid, "duplicate"].join(",")}`)), /Duplicate headers: Phone Number/);
});

test("template headers accept reordered columns and surrounding whitespace", () => {
  const shuffled = [...LEAD_IMPORT_HEADERS].reverse();
  const rowValues: Record<string, string> = { "Phone Number": "9876543210", "Lead Source": "Facebook", State: "Haryana", Branch: "Faridabad" };
  const parsed = parseLeadImportCsv("leads.csv", csv(`${shuffled.join(",")}\n${shuffled.map((header) => rowValues[header] ?? "").join(",")}`));
  assert.equal(parsed.rows[0].values.phone, "9876543210");
  assert.equal(parsed.rows[0].values.branch, "Faridabad");
});

test("template headers map to parser fields and header problems list together", () => {
  const parsed = parseLeadImportCsv("leads.csv", csv(`\uFEFF${LEAD_IMPORT_HEADERS.join(",")}\n${templateRow({ "Phone Number": "1", "Lead Source": "Facebook", State: "Haryana", Branch: "Faridabad" }).join(",")}`));
  assert.deepEqual(Object.keys(parsed.rows[0].values), ["phone", "source", "state", "branch", "name", "parentname", "dateofbirth", "gender", "neetscore", "hsscore", "hspassyear", "address", "alternatephone", "email", "enquirydate"]);
  assert.throws(() => parseLeadImportCsv("leads.csv", csv("Phone Number,Lead Source Id,State,Branch\n1,source,state,branch")), /Unknown headers: Lead Source Id/);
  assert.throws(() => parseLeadImportCsv("leads.csv", csv("Phone Number,Lead Source\nx,a")), /Missing headers:/);
});

test("tenant reference resolver normalizes names, rejects ambiguity, conflicts, inactive and unknown records", () => {
  const arbitraryId = () => randomBytes(12).toString("base64url");
  const records = [
    { id: arbitraryId(), name: "Facebook", isActive: true },
    { id: arbitraryId(), name: "Facebook Ads", isActive: false },
    { id: arbitraryId(), name: "Facebook", isActive: true },
  ];
  assert.equal(resolveImportReference({ kind: "Lead Source", name: "  FACEBOOK   ", records: [records[0]], getName: (record) => record.name }).id, records[0].id);
  assert.equal(resolveImportReference({ kind: "Lead Source", name: records[0].id, records: [records[0]], getName: (record) => record.name }).id, records[0].id);
  assert.throws(() => resolveImportReference({ kind: "Lead Source", name: "Facebook Ads", id: records[0].id, records: records.slice(0, 2), getName: (record) => record.name }), /does not match ID/);
  assert.throws(() => resolveImportReference({ kind: "Lead Source", name: " Facebook ", records: [records[0], records[2]], getName: (record) => record.name }), /ambiguous/);
  assert.throws(() => resolveImportReference({ kind: "Lead Source", name: "Facebook", id: records[2].id, records: [records[0], records[2]], getName: (record) => record.name }), /ambiguous/);
  assert.throws(() => resolveImportReference({ kind: "Lead Source", name: "Facebook Ads", records: [records[1]], getName: (record) => record.name }), /inactive/);
  assert.throws(() => resolveImportReference({ kind: "Lead Source", name: records[1].id, records: [records[1]], getName: (record) => record.name }), /inactive/);
  assert.throws(() => resolveImportReference({ kind: "Lead Source", name: "Missing", records: [records[0]], getName: (record) => record.name }), /does not exist/);
  assert.throws(() => resolveImportReference({ kind: "Lead Source", name: arbitraryId(), records: [records[0]], getName: (record) => record.name }), /does not exist/);
  const stateId = arbitraryId();
  const otherStateId = arbitraryId();
  assert.throws(() => resolveImportReference({ kind: "Branch", name: "Faridabad", records: [{ id: arbitraryId(), name: "Faridabad", isActive: true, stateId: otherStateId }], getName: (record) => record.name, stateId, getStateId: (record) => record.stateId }), /does not belong/);
});

test("CSV parser handles source header case, BOM, surrounding spaces, and quoted source values", () => {
  const parsed = parseLeadImportCsv(
    "source-format.csv",
    csv('\uFEFFPhone Number,LEAD SOURCE,State,Branch\r\n9876543210,"  FaceBook  ",Haryana,Faridabad\r\n'),
  );
  assert.equal(parsed.rows[0].values.source, "  FaceBook  ");
});

test("lead source resolution matches ID, then code, then name case-insensitively within active tenant sources", () => {
  const records = [
    { id: "source-id", organizationId: "org-a", code: "FACEBOOK", name: "Facebook Ads", isActive: true },
    { id: "other-source", organizationId: "org-a", code: "OTHER", name: "Other", isActive: true },
    { id: "foreign-id", organizationId: "org-b", code: "FACEBOOK", name: "Foreign Facebook", isActive: true },
    { id: "inactive-id", organizationId: "org-a", code: "OLD", name: "Old Source", isActive: false },
  ];
  assert.equal(resolveImportLeadSource("SOURCE-ID", 2, "org-a", records).id, "source-id");
  assert.equal(resolveImportLeadSource(" facebook ", 2, "org-a", records).id, "source-id");
  assert.equal(resolveImportLeadSource("Facebook", 2, "org-a", records).id, "source-id");
  assert.throws(
    () => resolveImportLeadSource("Foreign Facebook", 3, "org-a", records),
    (error: unknown) => error instanceof Error && /Foreign Facebook.*row 3.*Allowed values:.*Facebook Ads/.test(error.message) && !error.message.includes("Foreign Facebook (code:"),
  );
  assert.throws(
    () => resolveImportLeadSource("OLD", 4, "org-a", records),
    /OLD.*row 4.*Allowed values/,
  );
});

test("lead source resolver reports empty and unknown values with received value and allowed list", () => {
  const records = [
    { id: "a", organizationId: "org-a", code: "FB", name: "Facebook", isActive: true },
  ];
  assert.throws(
    () => resolveImportLeadSource("  ", 8, "org-a", records),
    /Lead Source value '' is empty \(row 8\).*Facebook \(code: FB, id: a\)/,
  );
  assert.throws(
    () => resolveImportLeadSource("Television", 9, "org-a", records),
    /Lead Source value 'Television' was not found \(row 9\).*Facebook \(code: FB, id: a\)/,
  );
});

test("synthetic fixture reproduces the legacy source resolution failure", async () => {
  const { readFile } = await import("node:fs/promises");
  const fixture = await readFile(
    new URL("../../../../../samples/phase2_lead_source_repro.csv", import.meta.url),
  );
  const parsed = parseLeadImportCsv("phase2_lead_source_repro.csv", fixture);
  assert.equal(parsed.rows[0].values.source, "Unknown Synthetic Source");
  assert.throws(
    () => resolveImportLeadSource(parsed.rows[0].values.source, parsed.rows[0].rowNumber, "org-a", [
      { id: "facebook-id", organizationId: "org-a", code: "FACEBOOK", name: "Facebook", isActive: true },
    ]),
    /Unknown Synthetic Source.*row 2.*Allowed values: Facebook/,
  );
});

test("lead source resolver rejects ambiguous matches at the matching precedence level", () => {
  const records = [
    { id: "id-one", organizationId: "org-a", code: "DUP", name: "First", isActive: true },
    { id: "id-two", organizationId: "org-a", code: "dup", name: "Second", isActive: true },
  ];
  assert.throws(
    () => resolveImportLeadSource("DuP", 5, "org-a", records),
    /matches multiple sources by code \(row 5\)/,
  );
  assert.equal(resolveImportLeadSource("ID-ONE", 5, "org-a", records).id, "id-one");
  const manySources = Array.from({ length: 12 }, (_, index) => ({
    id: `source-${index}`,
    organizationId: "org-a",
    code: `CODE-${index}`,
    name: `Source ${index}`,
    isActive: true,
  }));
  assert.throws(
    () => resolveImportLeadSource("unknown", 6, "org-a", manySources),
    /and 2 more/,
  );
});

test("import dates accept both explicit forms, reject slash dates and impossible dates", () => {
  assert.equal(parseImportDate("2026-04-03", ["YYYY-MM-DD", "DD-MM-YYYY"], "Enquiry Date")?.toISOString(), "2026-04-03T00:00:00.000Z");
  assert.equal(parseImportDate("03-04-2026", ["YYYY-MM-DD", "DD-MM-YYYY"], "Enquiry Date")?.toISOString(), "2026-04-03T00:00:00.000Z");
  assert.throws(() => parseImportDate("03/04/2026", ["YYYY-MM-DD", "DD-MM-YYYY"], "Enquiry Date"), /must use/);
  assert.throws(() => parseImportDate("31-02-2026", ["DD-MM-YYYY"], "Date of Birth"), /impossible/);
});

test("headers normalize aliases case-insensitively and reject duplicate field mappings", () => {
  assert.equal(normalizeImportHeader("Phone Number"), "phone");
  assert.equal(normalizeImportHeader("Lead.Source"), "source");
  assert.equal(normalizeImportHeader("Full Name"), "name");
  assert.equal(normalizeImportHeader("Alternative/No."), "alternatephone");
  const legacyHeaders = ["name", "phone", "email", "source", "status", "course", "purpose", "purposenote", "campaign", "branch", "owner", "assignedto", "nextfollowupat"];
  const parsed = parseLeadImportCsv("old.csv", csv(`${legacyHeaders.join(",")}\nAlex,9876543210,alex@example.test,Facebook,CONTACTED,Math,ADMISSION,,fall,Central,owner@example.test,agent@example.test,2027-01-01T10:00:00Z`));
  assert.deepEqual(Object.keys(parsed.rows[0].values), legacyHeaders);
  assert.equal(parsed.rows[0].values.status, "CONTACTED");
  assert.throws(() => parseLeadImportCsv("duplicate.csv", csv("Phone Number,phone,Lead Source,Branch\n9876543210,9876543210,Facebook,Central")), /Duplicate headers: phone/);
  const optional = parseLeadImportCsv("minimal.csv", csv("phone,source,branch\n9876543210,Facebook,Central"));
  assert.deepEqual(optional.rows[0].values, { phone: "9876543210", source: "Facebook", branch: "Central" });
});

test("CSV field validators reject invalid values per row and accept valid values", () => {
  const now = new Date("2026-12-14T12:00:00Z");
  const valid = parseAdditionalLeadFields({
    parentname: "Parent",
    dateofbirth: "2000-02-29",
    gender: "female",
    neetscore: "720",
    hsscore: "99.25",
    hspassyear: "2023",
    address: "Street",
    alternatephone: "+91 98765 43210",
    enquirydate: "2026-12-14T10:30:00Z",
  }, now);
  assert.equal(valid.gender, "FEMALE");
  assert.equal(valid.neetScore, 720);
  assert.equal(valid.hsScore, 99.25);
  assert.equal(valid.alternatePhone, "919876543210");
  assert.equal(valid.enquiryDate?.toISOString(), "2026-12-14T10:30:00.000Z");
  const invalidCases: Array<[string, Record<string, string>]> = [
    ["dateOfBirth", { dateofbirth: "2026-02-30" }],
    ["dateOfBirth", { dateofbirth: "2027-01-01" }],
    ["gender", { gender: "UNKNOWN" }],
    ["neetScore", { neetscore: "1.5" }],
    ["neetScore", { neetscore: "721" }],
    ["hsScore", { hsscore: "100.01" }],
    ["hsScore", { hsscore: "1.234" }],
    ["hsPassYear", { hspassyear: "1899" }],
    ["hsPassYear", { hspassyear: "2027" }],
    ["parentName", { parentname: "x".repeat(161) }],
    ["address", { address: "x".repeat(501) }],
    ["alternatePhone", { alternatephone: "123" }],
    ["enquiryDate", { enquirydate: "2026-02-30T00:00:00Z" }],
  ];
  for (const [field, values] of invalidCases)
    assert.throws(() => parseAdditionalLeadFields(values, now), (error: unknown) => error instanceof Error && "field" in error && error.field === field);
});

test("status defaults to NEW for creates and duplicate updates only fill immutable empty values", () => {
  assert.equal(parseImportStatus(undefined), "NEW");
  assert.equal(parseImportStatus(" contacted "), "CONTACTED");
  assert.throws(() => parseImportStatus("bad"), /Status is invalid/);
  const input = { parentName: "New parent", dateOfBirth: new Date("2000-01-01"), gender: "FEMALE", neetScore: 500, hsScore: 90, hsPassYear: 2023, address: "New address", alternatePhone: "919876543210", enquiryDate: new Date("2026-01-01"), stateId: "state-a", sourceId: "source-a", status: "CONTACTED" };
  const changes = duplicateLeadUpdateFields(
    { parentname: "New parent", dateofbirth: "2000-01-01", gender: "FEMALE", neetscore: "500", hsscore: "90", hspassyear: "2023", address: "New address", alternatephone: "9876543210", enquirydate: "2026-01-01", state: "State A", source: "Source A", status: "CONTACTED" },
    input,
    { parentName: null, dateOfBirth: new Date("1999-01-01"), gender: "MALE", stateId: "old-state" },
  );
  assert.equal("dateOfBirth" in changes, false);
  assert.equal("gender" in changes, false);
  assert.equal("status" in changes, false);
  assert.equal(changes.parentName, input.parentName);
  const fillEmpty = duplicateLeadUpdateFields(
    { dateofbirth: "2000-01-01", gender: "FEMALE" },
    input,
    { dateOfBirth: null, gender: null },
  );
  assert.equal(fillEmpty.dateOfBirth, input.dateOfBirth);
  assert.equal(fillEmpty.gender, "FEMALE");
  assert.deepEqual(duplicateLeadUpdateFields({}, input, {}), {});
});

test("new import attribution keeps resolved source and campaign", () => {
  assert.deepEqual(buildNewImportAttribution("source-a", "campaign-a"), {
    sourceId: "source-a",
    campaign: "campaign-a",
  });
});

test("legacy duplicate UPDATE payload preserves source, campaign, referral, assignee, and status", () => {
  const existing = {
    phone: "919876543210",
    name: "Existing name",
    sourceId: "original-source",
    source: "REFERRAL",
    campaign: "original-campaign",
    campaignId: "campaign-id",
    youTuberId: "referrer-id",
    assignedToId: "assigned-counsellor",
    ownerId: "original-owner",
    statusId: "original-status",
    lifecycleStatus: "CONTACTED",
  };
  const row = {
    rowNumber: 2,
    duplicateKeys: [],
    warnings: [],
    values: {
      phone: "919876543210",
      source: "new-source",
      campaign: "new-campaign",
      youtuber: "new-referrer",
      assignedto: "new-counsellor",
      status: "NEW",
      name: "Updated name",
    },
  };
  const update = buildLegacyLeadUpdate(row, {
    phone: "919876543210",
    sourceId: "new-source",
    source: "OTHER",
    campaign: "new-campaign",
    name: "Updated name",
  }, existing);
  const after = { ...existing, ...update };
  for (const field of ["sourceId", "source", "campaign", "campaignId", "youTuberId", "assignedToId", "ownerId", "statusId", "lifecycleStatus"])
    assert.equal(after[field as keyof typeof after], existing[field as keyof typeof existing], field);
  assert.equal("phone" in update, false);
  assert.equal("name" in update, false);
});

test("dynamic duplicate UPDATE payload preserves source, campaign, referral, assignee, and status", () => {
  const options = leadImportDynamicConfigSchema.parse({
    mapping: {
      phone: { column: 0 },
      source: { column: 1 },
      campaign: { column: 2 },
      youTuber: { column: 3 },
      assignedTo: { column: 4 },
      status: { column: 5 },
    },
    requiredFields: [],
  });
  const row = {
    rowNumber: 3,
    duplicateKeys: [],
    warnings: [],
    values: {
      phone: "919876543210",
      source: "new-source",
      campaign: "new-campaign",
      youtuber: "new-referrer",
      assignedto: "new-counsellor",
      status: "NEW",
    },
  };
  const resolved = {
    input: { phone: "919876543210", sourceId: "new-source", campaign: "new-campaign" },
    sourceRecord: { id: "new-source", organizationId: "org-a", code: "NEW", name: "New", isActive: true },
    youTuberRecord: { id: "new-referrer", name: "New referrer", isActive: true },
    statusRecord: { id: "new-status", name: "New", code: "NEW", isClosed: false, isActive: true },
  } as never;
  const existing = {
    phone: "919876543210",
    course: "Existing course",
    stateId: "existing-state",
    branchId: "existing-branch",
    sourceId: "original-source",
    source: "REFERRAL",
    campaign: "original-campaign",
    campaignId: "campaign-id",
    youTuberId: "referrer-id",
    assignedToId: "assigned-counsellor",
    ownerId: "original-owner",
    statusId: "original-status",
    lifecycleStatus: "CONTACTED",
  };
  const update = buildDynamicLeadUpdate(row, options, resolved, existing);
  const after = { ...existing, ...update };
  for (const field of ["sourceId", "source", "campaign", "campaignId", "youTuberId", "assignedToId", "ownerId", "statusId", "lifecycleStatus"])
    assert.equal(after[field as keyof typeof after], existing[field as keyof typeof existing], field);
  assert.equal("phone" in update, false);
  assert.equal("course" in update, false);
});

test("lead import options default safely and reject unsupported enums", () => {
  assert.deepEqual(importOptionsSchema.parse({}), {
    duplicateMode: "SKIP",
    dryRun: false,
  });
  assert.equal(importOptionsSchema.safeParse({ defaultSource: "MANUAL" }).success, false);
  assert.equal(importOptionsSchema.parse({ duplicateMode: "UPDATE" }).duplicateMode, "UPDATE");
  assert.equal(importOptionsSchema.safeParse({ duplicateMode: "REPLACE" }).success, false);
});

test("lead import row sanitization escapes spreadsheet formulas", () => {
  assert.equal(sanitizeImportText("=1+1"), "'=1+1");
  assert.equal(sanitizeImportText("+cmd"), "'+cmd");
  assert.deepEqual(safeImportRowCopy({ name: "@SUM(A1)", phone: "1234567" }), {
    name: "'@SUM(A1)",
    phone: "1234567",
  });
});

test("error CSV cell escaping neutralizes formula prefixes", () => {
  for (const value of ["=1+1", "+cmd", "-1+2", "@SUM(A1)", "\tformula", "\rformula"]) {
    assert.equal(sanitizeImportText(value).startsWith("'"), true);
    assert.equal(csvCell(value).startsWith("\"'"), true);
  }
});

test("tenant query scope relies on job relation for import rows", () => {
  const scoped = applyOrganizationScope(
    "findMany",
    { __model: "LeadImportRow", where: { jobId: "job-a" } },
    "org-a",
  );
  assert.deepEqual(scoped.where, { jobId: "job-a" });
});
