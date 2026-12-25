// Scan: photos of pages become one PDF on the phone, so DAJ gets one file per scan in the right class.
// makePdf and jpegSize have no browser parts, so they are tested in Node too.
"use strict";
(function (root) {
  const enc = (s) => new TextEncoder().encode(s);

  /** Width and height of a JPEG, read from its frame header. */
  function jpegSize(b) {
    if (b[0] !== 0xff || b[1] !== 0xd8) throw new Error("That page isn't a JPEG.");
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) { i++; continue; }
      const m = b[i + 1];
      if (m === 0xd8 || m === 0x01 || (m >= 0xd0 && m <= 0xd7)) { i += 2; continue; }
      const len = (b[i + 2] << 8) | b[i + 3];
      if (m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc) {
        return { height: (b[i + 5] << 8) | b[i + 6], width: (b[i + 7] << 8) | b[i + 8], components: b[i + 9] };
      }
      i += 2 + len;
    }
    throw new Error("That page's picture is damaged.");
  }

  /** One PDF with each JPEG as a page, 8.5 inches wide, as tall as the photo needs. */
  function makePdf(jpegs) {
    if (!jpegs.length) throw new Error("Take a picture of a page first.");
    const chunks = [];
    const offsets = [];
    let size = 0;
    const put = (part) => { const b = typeof part === "string" ? enc(part) : part; chunks.push(b); size += b.length; };
    const obj = (n, body) => { offsets[n] = size; put(`${n} 0 obj\n`); for (const p of body) put(p); put("\nendobj\n"); };
    put("%PDF-1.4\n"); put(new Uint8Array([0x25, 0xe2, 0xe3, 0xcf, 0xd3, 0x0a]));
    const pages = jpegs.length;
    const kids = [];
    for (let p = 0; p < pages; p++) kids.push(`${3 + p * 3} 0 R`);
    obj(1, ["<< /Type /Catalog /Pages 2 0 R >>"]);
    obj(2, [`<< /Type /Pages /Count ${pages} /Kids [${kids.join(" ")}] >>`]);
    jpegs.forEach((jpeg, p) => {
      const { width, height, components } = jpegSize(jpeg);
      const w = 612, h = Math.max(72, Math.round((612 * height) / width));
      const page = 3 + p * 3, image = page + 1, content = page + 2;
      const draw = `q ${w} 0 0 ${h} 0 0 cm /Im0 Do Q`;
      obj(page, [`<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Resources << /XObject << /Im0 ${image} 0 R >> >> /Contents ${content} 0 R >>`]);
      obj(image, [`<< /Type /XObject /Subtype /Image /Width ${width} /Height ${height} /ColorSpace /${components === 1 ? "DeviceGray" : components === 4 ? "DeviceCMYK" : "DeviceRGB"} /BitsPerComponent 8 /Filter /DCTDecode /Length ${jpeg.length} >>\nstream\n`, jpeg, "\nendstream"]);
      obj(content, [`<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`]);
    });
    const count = 3 + pages * 3;
    const xref = size;
    put(`xref\n0 ${count}\n0000000000 65535 f \n`);
    for (let n = 1; n < count; n++) put(`${String(offsets[n]).padStart(10, "0")} 00000 n \n`);
    put(`trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`);
    const out = new Uint8Array(size);
    let at = 0;
    for (const c of chunks) { out.set(c, at); at += c.length; }
    return out;
  }

  /** In the browser: shrink a photo to at most 2200 pixels on its long side, upright, as a JPEG. */
  async function pageFromPhoto(file, longest = 2200) {
    const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
    const scale = Math.min(1, longest / Math.max(bitmap.width, bitmap.height));
    const canvas = document.createElement("canvas");
    canvas.width = Math.round(bitmap.width * scale);
    canvas.height = Math.round(bitmap.height * scale);
    const ctx = canvas.getContext("2d");
    ctx.fillStyle = "#fff";
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
    bitmap.close?.();
    const blob = await new Promise((done) => canvas.toBlob(done, "image/jpeg", 0.82));
    if (!blob) throw new Error("The phone couldn't prepare that photo.");
    return new Uint8Array(await blob.arrayBuffer());
  }

  const api = { jpegSize, makePdf, pageFromPhoto };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.DajScan = api;
})(typeof self !== "undefined" ? self : this);
