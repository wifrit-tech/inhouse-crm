import { inflateSync } from "node:zlib";
import { ApiError } from "../../lib/errors.js";

const SIGNATURE = Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]);
const MAX_WIDTH = 1600, MAX_HEIGHT = 1000;
/** A signature is a drawing. Less ink than this is a dot or an empty box. */
const MIN_INK = 150, MIN_SPREAD = 24;

/** The pixels of a PNG as browsers write a canvas: 8 bits, RGB or RGBA, not interlaced. Null for anything else. */
const readPixels = (file: Buffer) => {
  if (file.length < 57 || !file.subarray(0, 8).equals(SIGNATURE) || file.toString("latin1", 12, 16) !== "IHDR") return null;
  const width = file.readUInt32BE(16), height = file.readUInt32BE(20), channels = { 2: 3, 6: 4 }[file[25]!];
  if (!width || !height || width > MAX_WIDTH || height > MAX_HEIGHT || file[24] !== 8 || !channels || file[28] !== 0) return null;
  const parts: Buffer[] = [];
  let at = 8, ended = false;
  while (!ended) {
    if (at + 12 > file.length) return null;
    const length = file.readUInt32BE(at), type = file.toString("latin1", at + 4, at + 8);
    if (at + 12 + length > file.length) return null;
    if (type === "IDAT") parts.push(file.subarray(at + 8, at + 8 + length));
    ended = type === "IEND";
    at += 12 + length;
  }
  const line = width * channels, size = (line + 1) * height;
  let raw: Buffer;
  try {
    // The limit stops a small file that would unpack to a huge one.
    raw = inflateSync(Buffer.concat(parts), { maxOutputLength: size });
  } catch {
    return null;
  }
  if (raw.length !== size) return null;
  const pixels = Buffer.alloc(line * height);
  for (let y = 0; y < height; y += 1) {
    const filter = raw[y * (line + 1)]!;
    if (filter > 4) return null;
    for (let x = 0; x < line; x += 1) {
      const left = x >= channels ? pixels[y * line + x - channels]! : 0;
      const up = y ? pixels[(y - 1) * line + x]! : 0;
      const corner = y && x >= channels ? pixels[(y - 1) * line + x - channels]! : 0;
      let guess = 0;
      if (filter === 1) guess = left;
      else if (filter === 2) guess = up;
      else if (filter === 3) guess = (left + up) >> 1;
      else if (filter === 4) {
        const sum = left + up - corner, a = Math.abs(sum - left), b = Math.abs(sum - up), c = Math.abs(sum - corner);
        guess = a <= b && a <= c ? left : b <= c ? up : corner;
      }
      pixels[y * line + x] = (raw[y * (line + 1) + 1 + x]! + guess) & 255;
    }
  }
  return { width, height, channels, pixels };
};

/** Refuses a file that is not a drawn signature. The pad checks it first; this is for everything that did not come from it. */
export const assertSignature = (file: Buffer, whose: string) => {
  const image = readPixels(file);
  if (!image) throw new ApiError(415, "INVALID_SIGNATURE", `${whose} could not be read. Clear it, sign again and submit.`);
  const { width, height, channels, pixels } = image;
  let ink = 0, left = width, right = 0, top = height, bottom = 0;
  for (let y = 0; y < height; y += 1)
    for (let x = 0; x < width; x += 1) {
      const i = (y * width + x) * channels;
      const isInk = pixels[i]! + pixels[i + 1]! + pixels[i + 2]! < 384 && (channels === 3 || pixels[i + 3]! > 127);
      if (!isInk) continue;
      ink += 1;
      left = Math.min(left, x);
      right = Math.max(right, x);
      top = Math.min(top, y);
      bottom = Math.max(bottom, y);
    }
  if (ink < MIN_INK || Math.max(right - left, bottom - top) < MIN_SPREAD)
    throw new ApiError(400, "SIGNATURE_EMPTY", `${whose} is missing or too small. Clear it, sign again and submit.`);
};
