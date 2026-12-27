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

  /**
   * Make the paper white and even, in place: every spot is compared with how bright the paper around it is, so shadows go away.
   * image: { data, width, height } from a canvas. Dark pictures, such as a slide on a screen, stay as they are.
   */
  function cleanPaper({ data, width, height }) {
    const B = 24, bw = Math.ceil(width / B), bh = Math.ceil(height / B);
    let paper = new Float32Array(bw * bh * 3);
    for (let by = 0; by < bh; by++) for (let bx = 0; bx < bw; bx++) {
      const sum = [0, 0, 0];
      let n = 0, mean = 0, count = 0;
      const x1 = Math.min(width, (bx + 1) * B), y1 = Math.min(height, (by + 1) * B);
      for (let y = by * B; y < y1; y += 3) for (let x = bx * B; x < x1; x += 3) { mean += data[(y * width + x) * 4 + 1]; count++; }
      mean /= count;
      for (let y = by * B; y < y1; y += 3) for (let x = bx * B; x < x1; x += 3) { // the brighter half of a block is paper, the rest is ink
        const i = (y * width + x) * 4;
        if (data[i + 1] >= mean) { sum[0] += data[i]; sum[1] += data[i + 1]; sum[2] += data[i + 2]; n++; }
      }
      for (let c = 0; c < 3; c++) paper[(by * bw + bx) * 3 + c] = sum[c] / n;
    }
    const sorted = [0, 1, 2].map((c) => paper.filter((_, i) => i % 3 === c).sort());
    const level = (c, share) => sorted[c][Math.floor((sorted[c].length - 1) * share)];
    if (level(1, 0.5) < 95) return false;
    // A block full of ink takes the brightness of the paper around it (max, then min, so shadows keep their edge), then it's smoothed.
    const around = (from, how) => {
      const to = new Float32Array(from.length);
      for (let y = 0; y < bh; y++) for (let x = 0; x < bw; x++) for (let c = 0; c < 3; c++) {
        const near = [];
        for (let yy = Math.max(0, y - 1); yy <= Math.min(bh - 1, y + 1); yy++) for (let xx = Math.max(0, x - 1); xx <= Math.min(bw - 1, x + 1); xx++) near.push(from[(yy * bw + xx) * 3 + c]);
        to[(y * bw + x) * 3 + c] = how(near);
      }
      return to;
    };
    paper = around(around(paper, (v) => Math.max(...v)), (v) => Math.min(...v));
    const floor = [0, 1, 2].map((c) => 0.45 * level(c, 0.9)); // darker than any shadow: that's a drawing or a photo on the page, so it stays dark
    paper = around(paper.map((v, i) => Math.max(v, floor[i % 3])), (v) => v.reduce((n, x) => n + x, 0) / v.length);
    for (let y = 0; y < height; y++) {
      const fy = Math.min(bh - 1, Math.max(0, y / B - 0.5)), y0 = Math.floor(fy), y1 = Math.min(bh - 1, y0 + 1), ty = fy - y0;
      for (let x = 0; x < width; x++) {
        const fx = Math.min(bw - 1, Math.max(0, x / B - 0.5)), x0 = Math.floor(fx), x1 = Math.min(bw - 1, x0 + 1), tx = fx - x0;
        const i = (y * width + x) * 4;
        for (let c = 0; c < 3; c++) {
          const top = paper[(y0 * bw + x0) * 3 + c] * (1 - tx) + paper[(y0 * bw + x1) * 3 + c] * tx;
          const low = paper[(y1 * bw + x0) * 3 + c] * (1 - tx) + paper[(y1 * bw + x1) * 3 + c] * tx;
          const v = data[i + c] / (top * (1 - ty) + low * ty);
          data[i + c] = v >= 0.92 ? 255 : 255 * Math.pow(v / 0.92, 1.35); // paper goes white, ink a little darker
        }
      }
    }
    return true;
  }

  const stamp = (d = new Date()) => { const two = (n) => String(n).padStart(2, "0"); return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}T${two(d.getHours())}:${two(d.getMinutes())}`; };
  /** When a photo was taken, from the camera's own note inside it (the earliest date there). Else the given time. */
  function takenAt(bytes, fallback) {
    let text = "";
    for (let i = 0; i < Math.min(bytes.length, 131072); i++) text += String.fromCharCode(bytes[i]);
    const dates = [...text.matchAll(/((?:19|20)\d\d):([01]\d):([0-3]\d) ([0-2]\d):([0-5]\d):[0-5]\d/g)].map(([, y, mo, d, h, mi]) => `${y}-${mo}-${d}T${h}:${mi}`).sort();
    return dates[0] && dates[0] <= stamp(new Date(Date.now() + 86400000)) ? dates[0] : stamp(new Date(fallback || Date.now()));
  }

  /** In the browser: a photo as a page. Upright, at most 2200 pixels long, as a JPEG. The place where it was taken stays behind. */
  async function pageFromPhoto(file, { clean = true, turns = 0, longest = 2200 } = {}) {
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.src = url;
      await img.decode().catch(() => { throw new Error("That picture can't be opened."); });
      const scale = Math.min(1, longest / Math.max(img.naturalWidth, img.naturalHeight));
      const w = Math.round(img.naturalWidth * scale), h = Math.round(img.naturalHeight * scale), side = turns % 2;
      const canvas = document.createElement("canvas");
      canvas.width = side ? h : w;
      canvas.height = side ? w : h;
      const ctx = canvas.getContext("2d", { willReadFrequently: true });
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.translate(canvas.width / 2, canvas.height / 2);
      ctx.rotate(turns * Math.PI / 2);
      ctx.drawImage(img, -w / 2, -h / 2, w, h);
      if (clean) { const px = ctx.getImageData(0, 0, canvas.width, canvas.height); if (cleanPaper(px)) ctx.putImageData(px, 0, 0); }
      const blob = await new Promise((done) => canvas.toBlob(done, "image/jpeg", 0.82));
      if (!blob) throw new Error("The phone couldn't prepare that photo.");
      return new Uint8Array(await blob.arrayBuffer());
    } finally { URL.revokeObjectURL(url); }
  }

  const api = { jpegSize, makePdf, cleanPaper, takenAt, stamp, pageFromPhoto };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.DajScan = api;
})(typeof self !== "undefined" ? self : this);
