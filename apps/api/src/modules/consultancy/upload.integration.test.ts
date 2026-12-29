import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";
import { useFakeCloudinary } from "../student/cloudinary-test-fake.js";
import { MAX_PAYMENT_PROOF_BYTES } from "../student/upload.js";
import { call, fee, inOrg, orgA, request, students } from "./consultancy-test-setup.js";
import { indiaToday } from "./fees.js";

const LIMIT = 200 * 1024;
const PNG = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), JPG = Buffer.from([0xff, 0xd8, 0xff, 0xe0]), PDF = Buffer.from("%PDF-1.4\n");
const sized = (start: Buffer, bytes: number, name: string) => new File([new Uint8Array(Buffer.concat([start, Buffer.alloc(bytes - start.length)]))], name);
const path = (rest: string) => `/students/${students.mine}/${rest}`;

test("Consultancy payment files", async (t) => {
  const storage = useFakeCloudinary(t);
  const ledgerId = (await call("admin", "POST", "/ledgers", { name: "Main" })).json.data.id;
  assert.equal((await call("admin", "PUT", path("fee"), fee("90000", null))).status, 200);
  const pay = async (files: File[]) => {
    const { fee: totals } = (await call("admin", "GET", path("payment-form"))).json.data;
    const form = new FormData();
    for (const [key, value] of Object.entries({ paidOn: indiaToday(), amount: "100", ledgerId, mode: "CASH", currentDues: totals.dues, requestId: randomUUID() })) form.append(key, value);
    for (const file of files) form.append("files", file);
    return call("admin", "POST", path("payments"), form);
  };

  await t.test("a PDF, JPG or PNG above 200 KB is refused and saves nothing", async () => {
    for (const [start, name] of [[PDF, "slip.pdf"], [JPG, "slip.jpg"], [PNG, "slip.png"]] as const) {
      const { status, json } = await pay([sized(start, 100, name), sized(start, LIMIT + 1, name)]);
      assert.deepEqual([status, json.error], [413, "FILE_TOO_LARGE"], name);
      assert.match(json.message, /^Each file must be 200 KB or smaller/);
    }
    assert.equal(storage.files.size, 0);
    assert.equal(await inOrg(orgA, (tx) => tx.consultancyEntry.count({ where: { organizationId: orgA, type: "PAYMENT" } })), 0);
  });

  await t.test("five files of exactly 200 KB each are saved", async () => {
    const { status, json } = await pay([sized(PDF, LIMIT, "1.pdf"), sized(JPG, LIMIT, "2.jpg"), sized(JPG, LIMIT, "3.jpeg"), sized(PNG, LIMIT, "4.png"), sized(PNG, LIMIT, "5.png")]);
    assert.deepEqual([status, json.data?.fileCount], [201, 5], JSON.stringify(json));
    assert.equal(storage.files.size, 5);
  });

  await t.test("a file saved under the earlier 2 MB limit still opens", async () => {
    const older = Buffer.concat([PNG, Buffer.alloc(1024 * 1024)]);
    storage.files.set("crm/test/older", older);
    // Written directly, because the app cannot change the files of a saved payment.
    const { id } = await inOrg<any>(orgA, async (tx) => {
      const entry = await tx.consultancyEntry.findFirst({ where: { organizationId: orgA, type: "PAYMENT" } });
      return tx.consultancyEntry.update({ where: { id: entry.id }, data: { fileKeys: ["cloudinary:image:png:crm/test/older"] } });
    });
    const response = await request("admin", "GET", path(`payments/${id}/files/0`));
    assert.deepEqual([response.status, (await response.arrayBuffer()).byteLength], [200, older.length]);
  });

  await t.test("registration payment proofs keep their own limit", () => {
    assert.equal(MAX_PAYMENT_PROOF_BYTES, 2 * 1024 * 1024);
  });
});
