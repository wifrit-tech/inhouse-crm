import assert from "node:assert/strict";
import test from "node:test";
import { PDFDocument, PDFName, PDFNumber, PDFRawStream } from "pdf-lib";
import sharp from "sharp";
import { compressStudentFile } from "./compress-file.js";

const picture = (width: number, height: number) =>
  sharp({ create: { width, height, channels: 3, background: "white", noise: { type: "gaussian", mean: 150, sigma: 25 } } });
const scan = async (photo: Buffer) => {
  const pdf = await PDFDocument.create();
  const image = await pdf.embedJpg(photo);
  pdf.addPage([595, 842]).drawImage(image, { x: 0, y: 0, width: 595, height: 842 });
  pdf.addPage([595, 842]).drawText("Second page");
  return Buffer.from(await pdf.save());
};

test("large photos get smaller, keep their type and stand upright", async () => {
  const jpg = await picture(3600, 2700).withMetadata({ orientation: 6 }).jpeg({ quality: 95 }).toBuffer();
  const smallJpg = await compressStudentFile(jpg, ".jpg");
  assert.ok(smallJpg.length < jpg.length / 2);
  const jpgInfo = await sharp(smallJpg).metadata();
  assert.deepEqual([jpgInfo.format, jpgInfo.width, jpgInfo.height, jpgInfo.orientation], ["jpeg", 1800, 2400, undefined]);

  const png = await picture(1200, 900).png().toBuffer();
  const smallPng = await compressStudentFile(png, ".png");
  assert.ok(smallPng.length < png.length);
  assert.equal((await sharp(smallPng).metadata()).format, "png");
});

test("photos inside a scanned PDF get smaller and the pages stay", async () => {
  const pdf = await scan(await picture(3600, 2700).jpeg({ quality: 95 }).toBuffer());
  const small = await compressStudentFile(pdf, ".pdf");
  assert.ok(small.length < pdf.length / 2);
  const opened = await PDFDocument.load(small);
  assert.equal(opened.getPageCount(), 2);
  const image = opened.context.enumerateIndirectObjects().map(([, object]) => object)
    .find((object): object is PDFRawStream => object instanceof PDFRawStream && object.dict.lookup(PDFName.of("Subtype")) === PDFName.of("Image"))!;
  const info = await sharp(image.contents).metadata();
  assert.deepEqual([info.width, info.height], [2400, 1800]);
  assert.deepEqual(["Width", "Height"].map((key) => image.dict.lookup(PDFName.of(key), PDFNumber).asNumber()), [2400, 1800]);
});

test("small, signed, unreadable and Word files are stored unchanged", async () => {
  const photo = await picture(1800, 1350).jpeg({ quality: 95 }).toBuffer();
  const signed = Buffer.concat([await scan(photo), Buffer.from("\n% /ByteRange [0 1 2 3]")]);
  const filler = Buffer.alloc(300 * 1024, 1);
  const small = await picture(100, 100).jpeg().toBuffer();
  for (const [file, extension] of [
    [signed, ".pdf"], [small, ".jpg"], [filler, ".docx"], [filler, ".doc"],
    [Buffer.concat([Buffer.from("%PDF-1.4\n"), filler]), ".pdf"], [Buffer.concat([Buffer.from([0xff, 0xd8, 0xff]), filler]), ".jpg"],
  ] as const) assert.equal(await compressStudentFile(file, extension), file, extension);
});
