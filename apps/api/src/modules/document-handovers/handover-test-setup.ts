import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import type { TestContext } from "node:test";
import { deflateSync } from "node:zlib";
import type { HardCopyDocument } from "@crm/shared";
import { call, inOrg, orgA, orgB, request, students, users, type Who } from "../consultancy/consultancy-test-setup.js";
import { LEADS, ok, prepareHardCopies, receive, type Student } from "../hard-copies/hard-copies-test-setup.js";

export const ROOT = "/api/organization/document-handovers";
export const VIEW = "document-handovers:read", MANAGE = "document-handovers:manage";
export const ALL = [LEADS, VIEW, MANAGE];

const table = Array.from({ length: 256 }, (_, n) => {
  let c = n;
  for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
  return c >>> 0;
});
const crc = (data: Buffer) => (data.reduce((c, byte) => table[(c ^ byte) & 255]! ^ (c >>> 8), 0xffffffff) ^ 0xffffffff) >>> 0;
const chunk = (type: string, data: Buffer) => {
  const body = Buffer.concat([Buffer.from(type, "latin1"), data]), length = Buffer.alloc(4), sum = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  sum.writeUInt32BE(crc(body));
  return Buffer.concat([length, body, sum]);
};
/** A real PNG with a thick line from `from` to `to`. Every row uses `filter`. */
export const png = ({ from = 40, to = 300, width = 400, height = 200, filter = 0, channels = 4 } = {}) => {
  const line = width * channels, pixels = Buffer.alloc(line * height, channels === 4 ? 0 : 255), raw = Buffer.alloc((line + 1) * height);
  for (let x = from; x < to; x += 1)
    for (let y = 90; y < 95; y += 1) {
      const i = (y * width + x) * channels;
      pixels.fill(0, i, i + 3);
      if (channels === 4) pixels[i + 3] = 255;
    }
  for (let y = 0; y < height; y += 1) {
    raw[y * (line + 1)] = filter;
    for (let x = 0; x < line; x += 1) {
      const left = x >= channels ? pixels[y * line + x - channels]! : 0, up = y ? pixels[(y - 1) * line + x]! : 0;
      const corner = y && x >= channels ? pixels[(y - 1) * line + x - channels]! : 0, sum = left + up - corner;
      const nearest = [left, up, corner].reduce((best, value) => (Math.abs(sum - value) < Math.abs(sum - best) ? value : best));
      raw[y * (line + 1) + 1 + x] = pixels[y * line + x]! - [0, left, up, (left + up) >> 1, nearest][filter]!;
    }
  }
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width, 0);
  header.writeUInt32BE(height, 4);
  header.set([8, channels === 4 ? 6 : 2, 0, 0, 0], 8);
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk("IHDR", header), chunk("IDAT", deflateSync(raw)), chunk("IEND", Buffer.alloc(0))]);
};
export const STUDENT_SIGNATURE = png(), PARENT_SIGNATURE = png({ from: 100, to: 350, channels: 3 });

/** The cards, after checking that each number is the total of the list it opens. */
export const stats = async (who: Who = "admin") => {
  const numbers = await ok(call(who, "GET", `${ROOT}/stats`));
  for (const [path, value] of [
    ["?status=READY", numbers.ready],
    ["?status=INCOMPLETE", numbers.incomplete],
    [`/history?from=${numbers.today}&to=${numbers.today}`, numbers.handedOverToday],
    [`/history?from=${numbers.monthStart}&to=${numbers.today}`, numbers.handedOverThisMonth],
    ["/history", numbers.handedOverTotal],
  ] as const)
    assert.equal((await call(who, "GET", ROOT + path)).json.meta.total, value, `${who} ${path}`);
  return numbers as Record<"ready" | "cancelled" | "incomplete" | "handedOverToday" | "handedOverThisMonth" | "handedOverTotal", number> & Record<"today" | "monthStart", string>;
};
/** The papers in the office as the popup shows them. */
export const papers = async (student: Student, who: Who = "admin"): Promise<Array<{ receiptId: string; document: HardCopyDocument }>> =>
  (await ok(call(who, "GET", `${ROOT}/students/${students[student]}`))).papers;
/** The form as the screen sends it. A value of null leaves the field out. */
export const form = async (student: Student, changes: Record<string, string | Buffer | null> = {}) => {
  const body = new FormData();
  const values = {
    requestId: randomUUID(), receiptIds: changes.receiptIds !== undefined ? "" : (await papers(student)).map(({ receiptId }) => receiptId).join(","),
    parentName: "Ramesh Kumar", parentRelation: "FATHER", studentSignature: STUDENT_SIGNATURE, parentSignature: PARENT_SIGNATURE, ...changes,
  };
  for (const [key, value] of Object.entries(values))
    if (Buffer.isBuffer(value)) body.append(key, new File([new Uint8Array(value)], `${key}.png`, { type: "image/png" }));
    else if (value !== null) body.append(key, value);
  return body;
};
export const give = async (student: Student, changes: Parameters<typeof form>[1] = {}, who: Who = "admin") =>
  call(who, "POST", `${ROOT}/students/${students[student]}`, await form(student, changes));
export const receipt = async (handoverId: string, who: Who = "admin") => request(who, "GET", `${ROOT}/${handoverId}/receipt`);
export const handovers = (student: Student) => inOrg<any[]>(orgA, (tx) => tx.documentHandover.findMany({ where: { studentId: students[student] }, include: { papers: true } }));
export const clearAll = () =>
  inOrg(orgA, async (tx) => {
    await tx.hardCopyReceipt.deleteMany({ where: { organizationId: orgA } });
    await tx.documentHandover.deleteMany({ where: { organizationId: orgA } });
  });
/** The papers of a cancelled student, who cannot hand in any more. */
export const addPaper = (student: Student, document: HardCopyDocument) =>
  inOrg(orgA, (tx) => tx.hardCopyReceipt.create({ data: { organizationId: orgA, studentId: students[student], document, receivedOn: new Date("2027-01-01"), receivedById: users.admin.id } }));
export const handIn = (student: Student, ...documents: HardCopyDocument[]) => ok(receive(student, documents));

/** Everything of the Hard Copy tests, and the permissions of the Admin. Call it first. */
export const prepareHandovers = async (t: TestContext) => {
  // Papers point to their handover, and both to users and students, so they go before everything else.
  t.after(clearAll);
  await prepareHardCopies(t);
  for (const organizationId of [orgA, orgB])
    await inOrg(organizationId, (tx) =>
      tx.roleGrant.createMany({ data: [VIEW, MANAGE].map((permission) => ({ id: randomUUID(), organizationId, role: "CRM_ORGANIZATION_ADMIN", permission, scope: "ALL" })) }),
    );
};
