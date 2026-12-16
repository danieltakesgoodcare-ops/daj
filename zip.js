// Reads and writes .zip files, which is also what Word, PowerPoint, Excel and MATLAB live scripts are inside. No extra packages.
"use strict";
const zlib = require("zlib");

const MAX_ENTRY = 60 * 1024 * 1024;

/** Read chosen entries, using the central directory. Returns [{ name, data }]. Throws when it isn't a zip. */
function readZip(buf, wanted, { maxTotal = 200 * 1024 * 1024 } = {}) {
  let end = buf.length - 22;
  while (end >= 0 && buf.readUInt32LE(end) !== 0x06054b50) end--;
  if (end < 0) throw new Error("not a zip");
  const found = [];
  let total = 0;
  let p = buf.readUInt32LE(end + 16);
  for (let n = buf.readUInt16LE(end + 10); n > 0 && buf.readUInt32LE(p) === 0x02014b50; n--) {
    const method = buf.readUInt16LE(p + 10);
    const size = buf.readUInt32LE(p + 20);
    const nameLength = buf.readUInt16LE(p + 28);
    const name = buf.toString("utf8", p + 46, p + 46 + nameLength);
    if (wanted.test(name)) {
      const local = buf.readUInt32LE(p + 42);
      const start = local + 30 + buf.readUInt16LE(local + 26) + buf.readUInt16LE(local + 28);
      const packed = buf.subarray(start, start + size);
      const data = method === 0 ? packed : zlib.inflateRawSync(packed, { maxOutputLength: MAX_ENTRY });
      total += data.length;
      if (total > maxTotal) throw new Error("too big");
      found.push({ name, data });
    }
    p += 46 + nameLength + buf.readUInt16LE(p + 30) + buf.readUInt16LE(p + 32);
  }
  return found;
}

/** Make a zip from [{ name, data }], where data is text or a Buffer. */
function writeZip(entries) {
  const parts = [];
  const list = [];
  let at = 0;
  for (const { name, data } of entries) {
    const raw = Buffer.isBuffer(data) ? data : Buffer.from(data, "utf8");
    const packed = zlib.deflateRawSync(raw);
    const id = Buffer.from(name, "utf8");
    const head = Buffer.alloc(26);
    head.writeUInt16LE(20, 0); // zip 2.0
    head.writeUInt16LE(0x0800, 2); // names are UTF-8
    head.writeUInt16LE(8, 4);
    head.writeUInt16LE(0x21, 8); // 1980-01-01, so the same content always makes the same file
    head.writeUInt32LE(zlib.crc32(raw), 10);
    head.writeUInt32LE(packed.length, 14);
    head.writeUInt32LE(raw.length, 18);
    head.writeUInt16LE(id.length, 22);
    const local = Buffer.concat([Buffer.from([0x50, 0x4b, 3, 4]), head, id, packed]);
    const tail = Buffer.alloc(14);
    tail.writeUInt32LE(at, 10);
    list.push(Buffer.concat([Buffer.from([0x50, 0x4b, 1, 2, 20, 0]), head, tail, id]));
    parts.push(local);
    at += local.length;
  }
  const directory = Buffer.concat(list);
  const end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50, 0);
  end.writeUInt16LE(entries.length, 8);
  end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(directory.length, 12);
  end.writeUInt32LE(at, 16);
  return Buffer.concat([...parts, directory, end]);
}

module.exports = { readZip, writeZip };
