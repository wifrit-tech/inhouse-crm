import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { CONSULTANCY_PERMISSIONS } from "@crm/shared";
import { allow, branches, call, ids, inOrg, kazan, listed, orgA, orgB, request, samara, students, users } from "./consultancy-test-setup.js";

const page = async (query = "") => (await call("admin", "GET", `/receivables${query}`)).json;
const rowOf = async (name: keyof typeof students) => (await page()).data.find(({ studentId }: any) => studentId === students[name]);
const summary = async (who: Parameters<typeof call>[0], query = "") => (await call(who, "GET", `/receivables/summary${query}`)).json.data;

test("Consultancy Fees Receivable", async (t) => {
  // mine: 90,000 in total, of which 10,000 registration, 30,000 paid and 50,000 concession. others: 50,000, nothing paid.
  await inOrg(orgA, async (tx) => {
    const ledgerId = randomUUID();
    await tx.consultancyLedger.create({ data: { id: ledgerId, organizationId: orgA, name: "Test ledger" } });
    for (const [studentId, totalFee, paidTotal, concessionTotal] of [[students.mine, 90000, 30000, 50000], [students.others, 50000.5, 0, 0], [students.cancelled, 70000, 0, 0]] as const)
      await tx.consultancyAccount.create({ data: { studentId, organizationId: orgA, totalFee, paidTotal, concessionTotal } });
    for (const [day, amount, reversedAt] of [["2026-08-01", 5000, new Date()], ["2026-08-05", 30000, null]] as const)
      await tx.consultancyEntry.create({ data: { id: randomUUID(), organizationId: orgA, studentId: students.mine, type: "PAYMENT", entryDate: new Date(day), particulars: "Consultancy Fee", amount, mode: "CASH", ledgerId, receiptNumber: amount, reversedAt, requestId: randomUUID(), createdById: users.admin.id } });
    await tx.payment.updateMany({ where: { organizationId: orgA, studentId: students.mine }, data: { paidOn: new Date("2026-08-09T00:00:00Z") } });
  });
  const paths = ["/receivables", "/receivables/summary", "/export/receivables?format=csv"];

  await t.test("nobody but the Organization Admin has it at first, and the Student List permission does not open it", async () => {
    await allow("accounts", ["consultancy:students", "consultancy:export"]);
    for (const who of ["accounts", "counsellor", "officer", "student"] as const)
      for (const path of paths) assert.equal((await call(who, "GET", path)).status, 403, `${who} ${path}`);
    for (const path of paths) assert.equal((await request("admin", "GET", path)).status, 200, path);
  });

  await t.test("SAAS workspaces, other organizations and Admission staff are kept out", async () => {
    await allow("officer", CONSULTANCY_PERMISSIONS);
    for (const path of paths) {
      assert.equal((await call("admin", "GET", path, undefined, { "x-test-workspace": "SAAS" })).status, 403, path);
      assert.equal((await call("officer", "GET", path)).status, 403, path);
    }
    assert.deepEqual(await listed("foreignAdmin", "/receivables"), []);
    assert.equal((await summary("foreignAdmin")).total, 0);
    assert.equal((await call("admin", "GET", `/receivables?organizationId=${orgB}`)).status, 400);
  });

  await t.test("only active students with a total fee are listed", async () => {
    assert.deepEqual(await listed("admin", "/receivables"), ids("mine", "others"));
  });

  await t.test("amounts, first payment date and colleges", async () => {
    const mine = await rowOf("mine"), others = await rowOf("others");
    const money = ({ totalFee, registration, paid, concession, dues, feeStatus }: any) => [totalFee, registration, paid, concession, dues, feeStatus];
    assert.deepEqual(money(mine), ["90000", "10000", "40000", "50000", "0", "PAID"]);
    assert.deepEqual(money(others), ["50000.5", "0", "0", "0", "50000.5", "DUES"]);
    // The reversed payment of the 1st does not count, and the registration was paid on the 9th.
    assert.equal(mine.firstPaymentOn.slice(0, 10), "2026-08-05");
    assert.equal(others.firstPaymentOn, null);
    assert.deepEqual([mine.firstCollege, mine.secondCollege], ["Samara University", "Kazan University"]);
    assert.deepEqual([others.firstCollege, others.secondCollege], ["Kazan University", null]);
    for (const row of [mine, others])
      assert.equal((await call("admin", "GET", `/students/${row.studentId}/fee`)).json.data.dues, row.dues, "the same dues as in the fee form");
  });

  await t.test("a registration payment is dated by its day in India", async () => {
    await inOrg(orgA, (tx) => tx.payment.updateMany({ where: { organizationId: orgA, studentId: students.mine, status: "VERIFIED" }, data: { paidOn: new Date("2026-08-01T19:00:00Z") } }));
    assert.equal((await rowOf("mine")).firstPaymentOn.slice(0, 10), "2026-08-02");
  });

  await t.test("cards show students and rupees, and follow every filter except Status", async () => {
    const all = { total: 2, paid: 1, dues: 1, totalFees: "140000.5", receivedAmount: "40000", duesAmount: "50000.5" };
    assert.deepEqual(await summary("admin"), all);
    assert.deepEqual(await summary("admin", "?feeStatus=DUES"), all);
    assert.deepEqual(await summary("admin", `?branchIds=${branches[1]}`), { total: 1, paid: 0, dues: 1, totalFees: "50000.5", receivedAmount: "0", duesAmount: "50000.5" });
    assert.deepEqual(await summary("admin", "?search=nobody"), { total: 0, paid: 0, dues: 0, totalFees: "0", receivedAmount: "0", duesAmount: "0" });
  });

  await t.test("filters, search, sorting and pages", async () => {
    const cases: Array<[string, string[]]> = [
      ["?feeStatus=PAID", ids("mine")],
      ["?feeStatus=DUES", ids("others")],
      [`?collegeIds=${samara}`, ids("mine")],
      [`?collegeIds=${kazan}&branchIds=${branches[1]}`, ids("others")],
      [`?counsellorIds=${users.counsellor.id}`, ids("mine")],
      ["?countries=Russia", ids("mine")],
      ["?search=student%20OTHERS", ids("others")],
      ["?registeredFrom=2026-07-20&registeredTo=2026-07-20", ids("mine")],
    ];
    for (const [query, expected] of cases) assert.deepEqual(await listed("admin", `/receivables${query}`), expected, query);
    const first = async (sort: string, order: string) => (await page(`?sort=${sort}&order=${order}`)).data[0].fullName.replace("Student ", "");
    for (const [sort, asc, desc] of [["paid", "others", "mine"], ["dues", "mine", "others"], ["totalFee", "others", "mine"], ["feeStatus", "others", "mine"], ["firstCollege", "others", "mine"], ["country", "others", "mine"]] as const)
      assert.deepEqual([await first(sort, "asc"), await first(sort, "desc")], [asc, desc], sort);
    // Empty values come last in both directions.
    for (const sort of ["firstPaymentOn", "secondCollege"])
      assert.deepEqual([await first(sort, "asc"), await first(sort, "desc")], ["mine", "mine"], sort);
    const second = await page("?sort=fullName&pageSize=1&page=2");
    assert.deepEqual([second.data.map(({ studentId }: any) => studentId), second.meta.total], [[students.others], 2]);
    assert.equal((await call("admin", "GET", "/receivables?feeStatus=PENDING")).status, 400, "a status of the other list");
  });

  await t.test("a counsellor sees only their own students, in the list, cards, filters and file", async () => {
    await allow("counsellor", ["consultancy:receivables"]);
    assert.deepEqual(await listed("counsellor", "/receivables"), ids("mine"));
    assert.deepEqual(await listed("counsellor", `/receivables?counsellorIds=${users.otherCounsellor.id}`), []);
    assert.deepEqual(await summary("counsellor"), { total: 1, paid: 1, dues: 0, totalFees: "90000", receivedAmount: "40000", duesAmount: "0" });
    const { status, json } = await call("counsellor", "GET", "/reference-data");
    assert.equal(status, 200, "this page alone opens the filter options");
    assert.deepEqual(json.data.counsellors.map(({ id }: any) => id), [users.counsellor.id]);
    assert.equal((await call("counsellor", "GET", "/students")).status, 403, "but not the Student List");
    assert.equal((await call("counsellor", "GET", "/export/receivables?format=csv")).status, 403, "and not the export");
    await allow("counsellor", ["consultancy:export"]);
    const file = await (await request("counsellor", "GET", "/export/receivables?format=csv&columns=fullName,paid,concession,dues,feeStatus")).text();
    assert.ok(file.includes("Student mine") && !file.includes("Student others"), file);
    assert.match(file, /40000\D+50000\D+0\D+Paid/);
  });

  await t.test("a registration payment verified after everything was settled leaves nothing due", async () => {
    await inOrg(orgA, (tx) => tx.consultancyAccount.updateMany({ where: { organizationId: orgA, studentId: students.mine }, data: { totalFee: 80000 } }));
    const { totalFee, paid, dues, feeStatus } = await rowOf("mine");
    assert.deepEqual([totalFee, paid, dues, feeStatus], ["80000", "40000", "0", "PAID"]);
    assert.equal((await summary("admin")).duesAmount, "50000.5");
  });
});
