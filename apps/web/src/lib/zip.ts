/** Builds a ZIP in the browser. Files are stored as they are, because PDF, JPG, PNG and DOCX are already compressed. */
const CRC_TABLE = Uint32Array.from({ length: 256 }, (_, index) => {
  let value = index;
  for (let bit = 0; bit < 8; bit += 1) value = value & 1 ? 0xedb88320 ^ (value >>> 1) : value >>> 1;
  return value;
});

const crc32 = (bytes: Uint8Array) => {
  let crc = 0xffffffff;
  for (const byte of bytes) crc = CRC_TABLE[(crc ^ byte) & 0xff]! ^ (crc >>> 8);
  return (crc ^ 0xffffffff) >>> 0;
};

/** Writes little-endian numbers, each given as [value, size in bytes]. */
const record = (...fields: Array<[value: number, size: 2 | 4]>) => {
  const view = new DataView(new ArrayBuffer(fields.reduce((total, [, size]) => total + size, 0)));
  let offset = 0;
  for (const [value, size] of fields) {
    if (size === 2) view.setUint16(offset, value, true);
    else view.setUint32(offset, value, true);
    offset += size;
  }
  return view.buffer;
};

export function createZip(files: Array<{ name: string; data: ArrayBuffer }>, now = new Date()): Blob {
  const time = (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1);
  const date = ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate();
  const body: BlobPart[] = [];
  const directory: BlobPart[] = [];
  let offset = 0;
  let directorySize = 0;
  for (const file of files) {
    const name = new TextEncoder().encode(file.name);
    const size = file.data.byteLength;
    // Version 2.0, UTF-8 names, no compression.
    const common: Array<[number, 2 | 4]> = [
      [20, 2], [0x0800, 2], [0, 2], [time, 2], [date, 2], [crc32(new Uint8Array(file.data)), 4], [size, 4], [size, 4], [name.length, 2], [0, 2],
    ];
    body.push(record([0x04034b50, 4], ...common), name, file.data);
    directory.push(record([0x02014b50, 4], [20, 2], ...common, [0, 2], [0, 2], [0, 2], [0, 4], [offset, 4]), name);
    offset += 30 + name.length + size;
    directorySize += 46 + name.length;
  }
  const end = record([0x06054b50, 4], [0, 2], [0, 2], [files.length, 2], [files.length, 2], [directorySize, 4], [offset, 4], [0, 2]);
  return new Blob([...body, ...directory, end], { type: "application/zip" });
}
