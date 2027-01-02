import assert from "node:assert/strict";
import test from "node:test";
import { HARD_COPY_DOCUMENTS, hardCopyProgress, MANDATORY_HARD_COPIES, OPTIONAL_HARD_COPIES } from "@crm/shared";
import {
  branches,
  call,
  ids,
  inOrg,
  kazan,
  orgA,
  request,
  samara,
  students,
  users,
} from "../consultancy/consultancy-test-setup.js";
import { blockedReason } from "./student-detail.js";
import {
  ROOT,
  today,
  dayFrom,
  list,
  shown,
  stats,
  detail,
  receive,
  remove,
  ok,
  refused,
  clear,
  withUs,
  softCopy,
  prepareHardCopies,
} from "./hard-copies-test-setup.js";

test("a paper waits for every soft copy it needs", () => {
  assert.equal(
    blockedReason([
      { name: "Front", status: "VERIFIED" },
      { name: "Back", status: "VERIFIED" },
    ]),
    null,
  );
  assert.equal(
    blockedReason([
      { name: "Front", status: "VERIFIED" },
      { name: "Back", status: "PENDING_V2" },
    ]),
    "Back: Pending V2",
  );
  assert.equal(
    blockedReason([
      { name: "Front", status: "NOT_UPLOADED" },
      { name: "Back", status: "REJECTED_V1" },
    ]),
    "Front: Not Uploaded, Back: Rejected at V1",
  );
});

test("only the passport and the 12th marksheet are mandatory", () => {
  assert.deepEqual([...MANDATORY_HARD_COPIES], ["PASSPORT", "TWELFTH_MARKSHEET"]);
  assert.deepEqual([...OPTIONAL_HARD_COPIES], ["TEN_MARKSHEET", "AADHAAR", "PASSPORT_SIZE_PHOTO"]);
  assert.deepEqual(hardCopyProgress(["PASSPORT", ...OPTIONAL_HARD_COPIES]), { mandatory: 1, optional: 3, complete: false });
  assert.deepEqual(hardCopyProgress(["PASSPORT", "TWELFTH_MARKSHEET"]), { mandatory: 2, optional: 0, complete: true });
});

test("Hard Copy: receiving and removing", async (t) => {
  await prepareHardCopies(t);

  await t.test(
    "only papers whose soft copies passed both verifications can be received",
    async () => {
      for (const state of [
        null,
        "PENDING_V1",
        "REJECTED_V1",
        "PENDING_V2",
        "REJECTED_V2",
      ] as const) {
        await softCopy("mine", "PASSPORT_BACK", state);
        const passport = (await detail("mine")).documents.find(
          ({ document }: any) => document === "PASSPORT",
        );
        assert.match(passport.blocked, /^Label PASSPORT_BACK: /, String(state));
        // All or nothing: the marksheet alone would be fine.
        assert.match(
          await refused(
            receive("mine", ["TEN_MARKSHEET", "PASSPORT"]),
            409,
            "SOFT_COPY_NOT_VERIFIED",
          ),
          /Label PASSPORT_BACK/,
        );
        assert.equal((await withUs("mine")).length, 0);
        // An optional paper has the same lock.
        await softCopy("mine", "PASSPORT_SIZE_PHOTO", state);
        const photo = (await detail("mine")).documents.find(({ document }: any) => document === "PASSPORT_SIZE_PHOTO");
        assert.match(photo.blocked, /^Label PASSPORT_SIZE_PHOTO: /, String(state));
        await refused(receive("mine", ["PASSPORT_SIZE_PHOTO"]), 409, "SOFT_COPY_NOT_VERIFIED");
      }
      await softCopy("mine", "PASSPORT_SIZE_PHOTO", "VERIFIED");
      // A verified translation, or a verified file that was replaced, is not the document.
      await softCopy("mine", "PASSPORT_BACK", "VERIFIED", {
        kind: "TRANSLATION",
      });
      await refused(
        receive("mine", ["PASSPORT"]),
        409,
        "SOFT_COPY_NOT_VERIFIED",
      );
      await softCopy("mine", "PASSPORT_BACK", "VERIFIED", {
        replacedAt: new Date(),
      });
      await refused(
        receive("mine", ["PASSPORT"]),
        409,
        "SOFT_COPY_NOT_VERIFIED",
      );
      await softCopy("mine", "PASSPORT_BACK", "VERIFIED");
      assert.ok(
        (await detail("mine")).documents.every(
          ({ blocked }: any) => blocked === null,
        ),
      );
    },
  );

  await t.test("the date, the rack and the documents are checked", async () => {
    await refused(
      receive("mine", ["PASSPORT"], { receivedOn: dayFrom(1) }),
      400,
      "VALIDATION_ERROR",
    );
    await refused(
      receive("mine", ["PASSPORT"], { receivedOn: undefined }),
      400,
      "VALIDATION_ERROR",
    );
    await refused(
      receive("mine", ["PASSPORT"], { receivedOn: "2026-02-31" }),
      400,
      "VALIDATION_ERROR",
    );
    await refused(
      receive("mine", ["PASSPORT"], { rackCollegeId: null }),
      400,
      "VALIDATION_ERROR",
    );
    await refused(
      receive("others", ["PASSPORT"], { rackCollegeId: samara }),
      400,
      "RACK_NOT_ALLOWED",
    );
    await refused(receive("mine", ["VISA" as never]), 400, "VALIDATION_ERROR");
    await refused(
      receive("mine", ["PASSPORT"], { receivedById: users.counsellor.id }),
      400,
      "VALIDATION_ERROR",
    );
    await refused(receive("mine", []), 400, "VALIDATION_ERROR");
    assert.equal((await withUs("mine")).length, 0);
  });

  await t.test(
    "a registration that is not complete has no row and cannot be used",
    async () => {
      const set = (registrationCompletedAt: Date | null) =>
        inOrg(orgA, (tx) =>
          tx.student.update({
            where: { id: students.others },
            data: { registrationCompletedAt },
          }),
        );
      await set(null);
      assert.ok(!(await shown("admin")).includes(students.others));
      await refused(
        receive("others", ["PASSPORT"]),
        409,
        "REGISTRATION_NOT_DONE",
      );
      await set(new Date());
    },
  );

  await t.test(
    "a student moves to Received with both mandatory documents, and back when one of them was a mistake",
    async () => {
      const tabs = async () => {
        await stats();
        return [
          await shown("admin", "&status=NOT_RECEIVED"),
          await shown("admin", "&status=RECEIVED"),
        ];
      };
      assert.deepEqual(await tabs(), [ids("mine", "others", "direct"), []]);
      assert.deepEqual(
        await ok(
          receive("mine", ["TEN_MARKSHEET", "AADHAAR", "PASSPORT"], {
            receivedOn: dayFrom(-3),
          }),
        ),
        { studentId: students.mine, received: 3, complete: false },
      );
      assert.deepEqual(await tabs(), [ids("mine", "others", "direct"), []]);
      assert.equal(
        (await ok(receive("mine", ["TWELFTH_MARKSHEET"]))).complete,
        true,
      );
      assert.deepEqual(await tabs(), [ids("others", "direct"), ids("mine")]);
      // An optional paper can come later, and taking it away changes no list.
      await ok(receive("mine", ["PASSPORT_SIZE_PHOTO"]));
      assert.deepEqual(await tabs(), [ids("others", "direct"), ids("mine")]);

      const row = (await list("admin", "&status=RECEIVED")).data[0];
      assert.deepEqual(
        [
          row.received,
          row.rack,
          row.rackMatches,
          row.lastReceivedOn,
          row.fatherName,
        ],
        [5, "Samara University", true, today, "Father mine"],
      );
      assert.deepEqual(row.documents.PASSPORT, {
        receivedOn: dayFrom(-3),
        by: "admin",
      });

      for (const body of [
        { reason: " " },
        { reason: undefined },
        // Returning needs signatures, so it is only possible in Document Handover.
        { removal: "RETURNED" },
        { removal: "MISTAKE" },
      ])
        await refused(
          remove("mine", "PASSPORT", body),
          400,
          "VALIDATION_ERROR",
        );
      await ok(remove("mine", "PASSPORT"));
      assert.deepEqual(await tabs(), [ids("mine", "others", "direct"), []]);
      await refused(remove("mine", "PASSPORT"), 409, "NOT_RECEIVED");
      const { documents, history } = await detail("mine");
      assert.equal(
        documents.find(({ document }: any) => document === "PASSPORT").received,
        null,
      );
      assert.deepEqual(
        history.map(
          ({
            document,
            receivedOn,
            receivedBy,
            removedBy,
            removal,
            reason,
          }: any) => [
            document,
            receivedOn,
            receivedBy,
            removedBy,
            removal,
            reason,
          ],
        ),
        [
          [
            "PASSPORT",
            dayFrom(-3),
            "admin",
            "admin",
            "MISTAKE",
            "Ticked for the wrong student",
          ],
        ],
      );
      // It comes back later, and the first round stays in the history.
      await ok(receive("mine", ["PASSPORT"]));
      assert.deepEqual(await tabs(), [ids("others", "direct"), ids("mine")]);
      assert.equal((await detail("mine")).history.length, 1);

      const logged = await inOrg<any[]>(orgA, (tx) =>
        tx.auditLog.findMany({
          where: {
            recordId: students.mine,
            action: { startsWith: "hard_copy." },
          },
        }),
      );
      assert.deepEqual(logged.map(({ action }) => action).sort(), [
        "hard_copy.received",
        "hard_copy.received",
        "hard_copy.received",
        "hard_copy.received",
        "hard_copy.removed",
      ]);
      assert.ok(
        logged.every(
          ({ actorUserId, metadata }) =>
            actorUserId === users.admin.id &&
            !JSON.stringify(metadata).includes("wrong student"),
        ),
      );
    },
  );

  await t.test(
    "filters, the document-wise numbers and the export agree",
    async () => {
      await ok(receive("others", ["AADHAAR"], { receivedOn: dayFrom(-10) }));
      assert.deepEqual(
        await shown("admin", "&status=NOT_RECEIVED&documents=PASSPORT,AADHAAR"),
        ids("others", "direct"),
      );
      assert.deepEqual(
        await shown("admin", "&status=NOT_RECEIVED&documents=AADHAAR"),
        ids("direct"),
      );
      assert.deepEqual(
        await shown("admin", "&documents=AADHAAR"),
        ids("mine", "others"),
      );
      assert.deepEqual(
        await shown("admin", `&documents=AADHAAR&to=${dayFrom(-5)}`),
        ids("others"),
      );
      assert.deepEqual(
        await shown("admin", `&from=${today}&to=${today}`),
        ids("mine"),
      );
      // The passport came today, so the date and the document do not fit the same paper.
      assert.deepEqual(
        await shown("admin", `&documents=PASSPORT&to=${dayFrom(-1)}`),
        [],
      );
      assert.deepEqual(
        await shown("admin", `&rackIds=${kazan}`),
        ids("others"),
      );
      assert.deepEqual(
        await shown("admin", `&collegeIds=${kazan}`),
        ids("mine", "others"),
      );
      assert.deepEqual(
        await shown("admin", `&branchIds=${branches[1]}&search=student`),
        ids("others", "direct"),
      );
      for (const sort of [
        "registrationId",
        "fullName",
        "fatherName",
        "branch",
        "college",
        "rack",
        "received",
        "mandatory",
        "optional",
        "lastReceivedOn",
        "phone",
        "nothing",
      ])
        for (const order of ["asc", "desc"])
          assert.equal(
            (await list("admin", `&sort=${sort}&order=${order}`)).data.length,
            3,
            sort,
          );
      for (const query of [
        "status=ALL",
        "documents=VISA",
        "from=yesterday",
        "pageSize=101",
        "ownerId=x",
      ])
        assert.equal(
          (await call("admin", "GET", `${ROOT}?${query}`)).status,
          400,
          query,
        );

      const summary = (await call("admin", "GET", `${ROOT}/summary`)).json.data;
      assert.equal(summary.students, 3);
      assert.deepEqual(
        summary.documents.map(({ received, notReceived }: any) => [
          received,
          notReceived,
        ]),
        HARD_COPY_DOCUMENTS.map((document) =>
          document === "AADHAAR" ? [2, 1] : [1, 2],
        ),
      );

      const csv = await (
        await request(
          "admin",
          "GET",
          `${ROOT}/export?format=csv&status=NOT_RECEIVED&columns=registrationId,mandatory,optional,AADHAAR`,
        )
      ).text();
      assert.match(csv, /Student ID.*Mandatory.*Optional.*Aadhaar/);
      assert.ok(
        csv.includes("0 of 2") && csv.includes("1 of 3") &&
          csv.includes(
            `${dayFrom(-10).split("-").reverse().join("-")} (admin)`,
          ) &&
          !csv.includes(`REG-${students.mine.slice(0, 8)}`),
        csv,
      );
      for (const format of ["xlsx", "pdf"])
        assert.equal(
          (await request("admin", "GET", `${ROOT}/export?format=${format}`))
            .status,
          200,
          format,
        );
    },
  );

  await t.test(
    "when the college changes the papers keep their rack until somebody moves them",
    async () => {
      const withdraw = (withdrawnAt: Date | null) =>
        inOrg(orgA, (tx) =>
          tx.collegeApplication.updateMany({
            where: { studentId: students.mine, collegeId: samara },
            data: { withdrawnAt },
          }),
        );
      await withdraw(new Date());
      const row = (await list("admin", "&status=RECEIVED")).data[0];
      assert.deepEqual(
        [row.rack, row.rackMatches],
        ["Samara University", false],
      );
      assert.deepEqual((await detail("mine")).rack, {
        id: samara,
        name: "Samara University",
        matches: false,
      });
      await refused(receive("mine", []), 400, "RACK_NOT_ALLOWED");
      await ok(
        receive("mine", [], { rackCollegeId: kazan, receivedOn: undefined }),
      );
      assert.ok(
        (await withUs("mine")).every(
          ({ rackCollegeId }) => rackCollegeId === kazan,
        ),
      );
      await withdraw(null);
    },
  );

  await t.test("a student without a college has no rack", async () => {
    await refused(receive("direct", ["AADHAAR"]), 400, "RACK_NOT_ALLOWED");
    await ok(receive("direct", ["AADHAAR"], { rackCollegeId: null }));
    const row = (
      await list("admin", `&search=${encodeURIComponent("Student direct")}`)
    ).data[0];
    assert.deepEqual(
      [row.rack, row.rackMatches, row.received],
      [null, true, 1],
    );
  });

  await t.test("two people saving at the same moment", async () => {
    await clear();
    const same = await Promise.all([
      receive("mine", ["PASSPORT", "AADHAAR"]),
      receive("mine", ["PASSPORT", "TEN_MARKSHEET"]),
    ]);
    assert.deepEqual(same.map(({ status }) => status).sort(), [200, 409]);
    assert.equal(
      same.find(({ status }) => status === 409)!.json.code ??
        same.find(({ status }) => status === 409)!.json.error,
      "ALREADY_RECEIVED",
    );
    assert.equal((await withUs("mine")).length, 2);
    await clear();
    const different = await Promise.all([
      receive("mine", ["PASSPORT", "AADHAAR"]),
      receive(
        "mine",
        ["TEN_MARKSHEET", "TWELFTH_MARKSHEET", "PASSPORT_SIZE_PHOTO"],
        { rackCollegeId: kazan },
      ),
    ]);
    assert.deepEqual(
      different.map(({ status }) => status),
      [200, 200],
    );
    const rows = await withUs("mine");
    assert.deepEqual(
      [
        rows.length,
        new Set(rows.map(({ rackCollegeId }) => rackCollegeId)).size,
      ],
      [5, 1],
    );
  });

  await t.test(
    "the database keeps one active mark for each paper",
    async () => {
      const twice = {
        organizationId: orgA,
        studentId: students.mine,
        document: "PASSPORT",
        receivedOn: new Date(today),
        receivedById: users.admin.id,
      };
      await assert.rejects(
        inOrg(orgA, (tx) => tx.hardCopyReceipt.create({ data: twice })),
        /Unique constraint/,
      );
      await assert.rejects(
        inOrg(orgA, (tx) =>
          tx.hardCopyReceipt.updateMany({
            where: { studentId: students.mine },
            data: { removedAt: new Date() },
          }),
        ),
        /HardCopyReceipt_removal_check|constraint/i,
      );
    },
  );

  await t.test(
    "a cancelled student is only in the report while we have papers, and a mistake can still be removed",
    async () => {
      assert.deepEqual(await shown("admin", "&status=CANCELLED"), []);
      await refused(
        receive("cancelled", ["PASSPORT"], { rackCollegeId: null }),
        409,
        "REGISTRATION_CANCELLED",
      );
      await inOrg(orgA, (tx) =>
        tx.hardCopyReceipt.create({
          data: {
            organizationId: orgA,
            studentId: students.cancelled,
            document: "PASSPORT",
            receivedOn: new Date(today),
            receivedById: users.admin.id,
          },
        }),
      );
      assert.deepEqual(
        await shown("admin", "&status=CANCELLED"),
        ids("cancelled"),
      );
      assert.equal((await stats()).cancelled, 1);
      for (const query of ["", "&status=NOT_RECEIVED", "&status=RECEIVED"])
        assert.ok(
          !(await shown("admin", query)).includes(students.cancelled),
          query,
        );
      assert.equal((await detail("cancelled")).canReceive, false);
      await ok(remove("cancelled", "PASSPORT"));
      assert.deepEqual(await shown("admin", "&status=CANCELLED"), []);
    },
  );

  await t.test("every combination of papers is in the right list", async () => {
    for (let bits = 0; bits < 2 ** HARD_COPY_DOCUMENTS.length; bits += 1) {
      const documents = HARD_COPY_DOCUMENTS.filter((_, i) => bits & (1 << i));
      await clear();
      if (documents.length) await ok(receive("mine", documents));
      const complete = documents.includes("PASSPORT") && documents.includes("TWELFTH_MARKSHEET");
      assert.equal((await shown("admin", "&status=RECEIVED")).includes(students.mine), complete, documents.join());
      assert.equal((await shown("admin", "&status=NOT_RECEIVED")).includes(students.mine), !complete, documents.join());
    }
    await clear();
  });
});
