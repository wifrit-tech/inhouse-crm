import { PDFDocument, PDFName, PDFNumber, PDFRawStream } from "pdf-lib";
import sharp from "sharp";
import type { StudentDocumentExtension } from "./upload.js";

/** Smaller files are stored as they are. */
const COMPRESS_ABOVE_BYTES = 200 * 1024;
/** An A4 page at about 200 dpi, so small print stays readable. */
const MAX_IMAGE_SIDE = 2400;
const JPEG_QUALITY = 80;
/** Keeps a small file that unpacks to a huge picture from using up the memory. */
const MAX_IMAGE_PIXELS = 120_000_000;

const fitted = (file: Uint8Array) =>
  sharp(file, { limitInputPixels: MAX_IMAGE_PIXELS }).resize({
    width: MAX_IMAGE_SIDE,
    height: MAX_IMAGE_SIDE,
    fit: "inside",
    withoutEnlargement: true,
  });

const name = (value: string) => PDFName.of(value);

/** Makes the photos inside a scanned PDF smaller. Text and drawings are not touched. */
const compressPdf = async (file: Buffer) => {
  // Changing a digitally signed PDF, such as one from DigiLocker, would make its signature invalid.
  if (file.includes("/ByteRange")) return file;
  const pdf = await PDFDocument.load(file, { updateMetadata: false });
  for (const [ref, object] of pdf.context.enumerateIndirectObjects()) {
    if (!(object instanceof PDFRawStream)) continue;
    const { dict } = object;
    const filter = dict.lookup(name("Filter"))?.toString().replace(/[[\]\s]/g, "");
    if (
      dict.lookup(name("Subtype")) !== name("Image") ||
      filter !== "/DCTDecode" ||
      ["Decode", "DecodeParms", "Mask"].some((key) => dict.has(name(key)))
    )
      continue;
    const { channels } = await sharp(object.contents, { limitInputPixels: MAX_IMAGE_PIXELS }).metadata();
    if (channels !== 1 && channels !== 3) continue;
    // PDF viewers ignore the rotation saved in a photo, so it is not applied here.
    const { data, info } = await fitted(object.contents)
      .toColourspace(channels === 1 ? "b-w" : "srgb")
      .jpeg({ quality: JPEG_QUALITY, mozjpeg: true })
      .toBuffer({ resolveWithObject: true });
    if (info.channels !== channels || data.length >= object.contents.length) continue;
    const smaller = dict.clone(pdf.context);
    smaller.set(name("Width"), PDFNumber.of(info.width));
    smaller.set(name("Height"), PDFNumber.of(info.height));
    pdf.context.assign(ref, PDFRawStream.of(smaller, new Uint8Array(data)));
  }
  return Buffer.from(await pdf.save({ updateFieldAppearances: false }));
};

/**
 * Makes a file smaller before it is stored and keeps its type. DOC and DOCX stay as they are.
 * A file that cannot be read or does not get smaller is returned unchanged.
 */
export const compressStudentFile = async (file: Buffer, extension: StudentDocumentExtension): Promise<Buffer> => {
  if (file.length <= COMPRESS_ABOVE_BYTES) return file;
  try {
    const compressed =
      extension === ".jpg"
        ? await fitted(file).autoOrient().jpeg({ quality: JPEG_QUALITY, mozjpeg: true }).toBuffer()
        : extension === ".png"
          ? await fitted(file).autoOrient().png({ palette: true, quality: JPEG_QUALITY, compressionLevel: 9 }).toBuffer()
          : extension === ".pdf"
            ? await compressPdf(file)
            : file;
    return compressed.length < file.length ? compressed : file;
  } catch {
    return file;
  }
};
