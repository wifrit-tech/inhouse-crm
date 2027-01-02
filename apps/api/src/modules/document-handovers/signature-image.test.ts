import assert from "node:assert/strict";
import test from "node:test";
import { deflateSync } from "node:zlib";
import { assertSignature } from "./signature-image.js";
import { printable } from "./receipt-pdf.js";
import { png } from "./handover-test-setup.js";

const code = (file: Buffer) => {
  try {
    assertSignature(file, "The signature");
    return "ok";
  } catch (error) {
    return (error as { reason: string }).reason;
  }
};

test("a drawn signature is accepted with every PNG filter, with and without transparency", () => {
  for (const channels of [3, 4]) for (const filter of [0, 1, 2, 3, 4]) assert.equal(code(png({ channels, filter })), "ok", `${channels} ${filter}`);
});

test("an empty box and a dot are not a signature", () => {
  assert.equal(code(png({ from: 0, to: 0 })), "SIGNATURE_EMPTY");
  assert.equal(code(png({ from: 50, to: 58 })), "SIGNATURE_EMPTY");
  assert.equal(code(png({ from: 0, to: 0, channels: 3 })), "SIGNATURE_EMPTY");
});

test("files that are not a complete picture of a pad are refused", () => {
  const good = png();
  const withByte = (at: number, value: number) => { const file = Buffer.from(good); file[at] = value; return file; };
  for (const [name, file] of Object.entries({
    empty: Buffer.alloc(0), text: Buffer.from("not a picture at all, but long enough to have a header and some more bytes"), cut: good.subarray(0, good.length - 20),
    "another colour type": withByte(25, 3), interlaced: withByte(28, 1), "16 bits": withByte(24, 16), "too wide": withByte(16, 1), "a wrong size": withByte(23, 199),
  })) assert.equal(code(file), "INVALID_SIGNATURE", name);
  // A small file that unpacks to far more than its size says.
  const data = deflateSync(Buffer.alloc(5_000_000)), length = Buffer.alloc(4);
  length.writeUInt32BE(data.length);
  assert.equal(code(Buffer.concat([good.subarray(0, 33), length, Buffer.from("IDAT"), data, Buffer.alloc(4), good.subarray(good.length - 12)])), "INVALID_SIGNATURE");
});

test("a name the font cannot print is never printed as wrong signs", () => {
  assert.equal(printable("José D'Souza"), "José D'Souza");
  assert.match(printable("रमेश कुमार"), /^\(name in another script/);
});
