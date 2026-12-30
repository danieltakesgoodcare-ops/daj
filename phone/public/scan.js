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

  /**
   * Where the page is in a photo: its corners as shares of the width and height, from the top left clockwise. null when that isn't sure.
   * The page is the biggest bright piece. It counts only when four straight lines hold it well and it isn't the whole photo.
   */
  function findPage({ data, width, height }) {
    const k = Math.max(1, Math.max(width, height) / 320), w = Math.floor(width / k), h = Math.floor(height / k), grey = new Uint8Array(w * h);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { // the paper is bright and has little color
      let lum = 0, sat = 0, n = 0;
      for (let yy = Math.floor(y * k); yy < (y + 1) * k && yy < height; yy += 2) for (let xx = Math.floor(x * k); xx < (x + 1) * k && xx < width; xx += 2) { const i = (yy * width + xx) * 4, R = data[i], G = data[i + 1], B = data[i + 2]; lum += 0.3 * R + 0.59 * G + 0.11 * B; sat += Math.max(R, G, B) - Math.min(R, G, B); n++; }
      grey[y * w + x] = Math.max(0, Math.min(255, lum / n - Math.max(0, sat / n - 30)));
    }
    const count = new Array(256).fill(0); for (const v of grey) count[v]++;
    let sum = 0; count.forEach((c, v) => { sum += c * v; });
    let best = -1, cut = 128, n0 = 0, s0 = 0; // the split that keeps dark and bright furthest apart (Otsu)
    for (let v = 0; v < 256; v++) { n0 += count[v]; s0 += v * count[v]; const n1 = grey.length - n0; if (!n0 || !n1) continue; const d = s0 / n0 - (sum - s0) / n1, between = n0 * n1 * d * d; if (between > best) { best = between; cut = v; } }
    // Writing leaves holes in the page: grow the bright parts a little, then take the biggest piece.
    const on = new Uint8Array(w * h), R = 2;
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) if (grey[y * w + x] > cut) on[y * w + x] = 1;
    const full = new Uint8Array(on);
    for (let y = R; y < h - R; y++) for (let x = R; x < w - R; x++) if (!on[y * w + x] && ((on[y * w + x - R] && on[y * w + x + R]) || (on[(y - R) * w + x] && on[(y + R) * w + x]))) full[y * w + x] = 1;
    const piece = new Int32Array(w * h); let big = 0, bigSize = 0, id = 0; const stack = [];
    for (let s = 0; s < full.length; s++) {
      if (!full[s] || piece[s]) continue;
      id++; let size = 0; stack.push(s); piece[s] = id;
      while (stack.length) { const p = stack.pop(), x = p % w; size++; for (const q of [x && p - 1, x < w - 1 && p + 1, p >= w && p - w, p < w * (h - 1) && p + w]) if (q !== false && q !== 0 && full[q] && !piece[q]) { piece[q] = id; stack.push(q); } }
      if (size > bigSize) { bigSize = size; big = id; }
    }
    if (bigSize < w * h * 0.15) return null;
    // Its outline, then the four corners that hold the most area.
    const pts = [];
    for (let y = 0; y < h; y++) { let a = -1, b = -1; for (let x = 0; x < w; x++) if (piece[y * w + x] === big) { if (a < 0) a = x; b = x; } if (a >= 0) pts.push([a, y], [b, y]); }
    const cross = (o, a, b) => (a[0] - o[0]) * (b[1] - o[1]) - (a[1] - o[1]) * (b[0] - o[0]);
    pts.sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const half = (list) => { const out = []; for (const p of list) { while (out.length > 1 && cross(out.at(-2), out.at(-1), p) <= 0) out.pop(); out.push(p); } out.pop(); return out; };
    let hull = [...half(pts), ...half([...pts].reverse())];
    while (hull.length > 24) { let least = Infinity, at = 0; hull.forEach((p, i) => { const a = Math.abs(cross(hull.at(i - 1), p, hull[(i + 1) % hull.length])); if (a < least) { least = a; at = i; } }); hull.splice(at, 1); }
    const area = (q) => Math.abs(q.reduce((a, p, i) => { const n = q[(i + 1) % q.length]; return a + p[0] * n[1] - n[0] * p[1]; }, 0)) / 2;
    let quad = null, most = 0;
    for (let a = 0; a < hull.length; a++) for (let b = a + 1; b < hull.length; b++) for (let c = b + 1; c < hull.length; c++) for (let d = c + 1; d < hull.length; d++) { const q = [hull[a], hull[b], hull[c], hull[d]], A = area(q); if (A > most) { most = A; quad = q; } }
    if (!quad || most < w * h * 0.15 || most < area(hull) * 0.9 || bigSize < most * 0.8) return null; // not a page, or a corner is hidden
    if (most > w * h * 0.94) return null; // the page fills the photo: nothing to cut
    const mid = [0, 1].map((c) => quad.reduce((s, p) => s + p[c], 0) / 4);
    quad.sort((a, b) => Math.atan2(a[1] - mid[1], a[0] - mid[0]) - Math.atan2(b[1] - mid[1], b[0] - mid[0])); // clockwise
    const first = quad.reduce((m, p, i) => (p[0] + p[1] < quad[m][0] + quad[m][1] ? i : m), 0);
    return [0, 1, 2, 3].map((i) => quad[(first + i) % 4]).map(([x, y]) => [Math.min(1, Math.max(0, (x + 0.5) / w)), Math.min(1, Math.max(0, (y + 0.5) / h))]);
  }

  /** The page inside four corners, seen from straight above. Returns { data, width, height }. */
  function straighten({ data, width, height }, corners, longest = 2200) {
    const p = corners.map(([x, y]) => [x * (width - 1), y * (height - 1)]), far = (a, b) => Math.hypot(a[0] - b[0], a[1] - b[1]);
    let w = Math.max(far(p[0], p[1]), far(p[3], p[2])), h = Math.max(far(p[0], p[3]), far(p[1], p[2]));
    const long = Math.max(w, h) / Math.min(w, h); // close to a letter or A4 page: make it exactly that
    for (const r of [11 / 8.5, 297 / 210]) if (Math.abs(long - r) < 0.045) { if (h > w) h = w * r; else w = h * r; break; }
    const s = Math.min(1, longest / Math.max(w, h)); w = Math.max(8, Math.round(w * s)); h = Math.max(8, Math.round(h * s));
    // Where each spot of the new page comes from: x = (ax + by + c) / (gx + hy + 1), the same for y.
    const [[x0, y0], [x1, y1], [x2, y2], [x3, y3]] = p, dx1 = x1 - x2, dx2 = x3 - x2, dx3 = x0 - x1 + x2 - x3, dy1 = y1 - y2, dy2 = y3 - y2, dy3 = y0 - y1 + y2 - y3, det = dx1 * dy2 - dx2 * dy1;
    if (Math.abs(det) < 1) throw new Error("Those corners don't make a page.");
    const g = (dx3 * dy2 - dx2 * dy3) / det, q = (dx1 * dy3 - dx3 * dy1) / det, a = x1 - x0 + g * x1, b = x3 - x0 + q * x3, d = y1 - y0 + g * y1, e = y3 - y0 + q * y3;
    const out = new Uint8ClampedArray(w * h * 4);
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) {
      const u = (x + 0.5) / w, v = (y + 0.5) / h, z = g * u + q * v + 1;
      const sx = Math.min(width - 1.001, Math.max(0, (a * u + b * v + x0) / z)), sy = Math.min(height - 1.001, Math.max(0, (d * u + e * v + y0) / z)), ix = sx | 0, iy = sy | 0, fx = sx - ix, fy = sy - iy, i = (iy * width + ix) * 4, o = (y * w + x) * 4;
      for (let c = 0; c < 3; c++) out[o + c] = (data[i + c] * (1 - fx) + data[i + 4 + c] * fx) * (1 - fy) + (data[i + width * 4 + c] * (1 - fx) + data[i + width * 4 + 4 + c] * fx) * fy;
      out[o + 3] = 255;
    }
    return { data: out, width: w, height: h };
  }

  const MONTHS = "Jan Feb Mar Apr May Jun Jul Aug Sep Oct Nov Dec".split(" ");
  /** The name of a saved copy, like the scanner apps do it: "DAJ Scan Dec 29, 2026.pdf". */
  const scanName = (takenAt) => { const m = /^(\d{4})-(\d\d)-(\d\d)/.exec(takenAt || stamp()); return `DAJ Scan ${MONTHS[m[2] - 1]} ${Number(m[3])}, ${m[1]}.pdf`; };

  const stamp = (d = new Date()) => { const two = (n) => String(n).padStart(2, "0"); return `${d.getFullYear()}-${two(d.getMonth() + 1)}-${two(d.getDate())}T${two(d.getHours())}:${two(d.getMinutes())}`; };
  /** When a photo was taken, from the camera's own note inside it (the earliest date there). Else the given time. */
  function takenAt(bytes, fallback) {
    let text = "";
    for (let i = 0; i < Math.min(bytes.length, 131072); i++) text += String.fromCharCode(bytes[i]);
    const dates = [...text.matchAll(/((?:19|20)\d\d):([01]\d):([0-3]\d) ([0-2]\d):([0-5]\d):[0-5]\d/g)].map(([, y, mo, d, h, mi]) => `${y}-${mo}-${d}T${h}:${mi}`).sort();
    return dates[0] && dates[0] <= stamp(new Date(Date.now() + 86400000)) ? dates[0] : stamp(new Date(fallback || Date.now()));
  }

  /**
   * In the browser: a photo as a page. Cut out along its edges and seen from straight above, upright, white, as a JPEG. The place where it was taken stays behind.
   * corners: four of them, null for the whole photo, or undefined to look for the page. Returns { jpeg, corners }.
   */
  async function scanPhoto(file, { clean = true, turns = 0, longest = 2200, corners } = {}) {
    const url = URL.createObjectURL(file);
    try {
      const img = new Image();
      img.src = url;
      await img.decode().catch(() => { throw new Error("That picture can't be opened."); });
      const scale = Math.min(1, (corners === null ? longest : 3000) / Math.max(img.naturalWidth, img.naturalHeight)); // iPhones refuse very large canvases
      const canvas = document.createElement("canvas"), ctx = canvas.getContext("2d", { willReadFrequently: true });
      canvas.width = Math.round(img.naturalWidth * scale); canvas.height = Math.round(img.naturalHeight * scale);
      ctx.fillStyle = "#fff"; ctx.fillRect(0, 0, canvas.width, canvas.height); ctx.drawImage(img, 0, 0, canvas.width, canvas.height);
      let px = ctx.getImageData(0, 0, canvas.width, canvas.height);
      if (corners === undefined) corners = findPage(px);
      const most = Math.min(1, longest / Math.max(px.width, px.height));
      if (corners) px = straighten(px, corners, longest); else if (most < 1) px = straighten(px, [[0, 0], [1, 0], [1, 1], [0, 1]], longest);
      if (clean) cleanPaper(px);
      canvas.width = px.width; canvas.height = px.height;
      ctx.putImageData(new ImageData(px.data, px.width, px.height), 0, 0);
      let from = canvas;
      if (turns % 4) {
        from = document.createElement("canvas"); const side = turns % 2; from.width = side ? px.height : px.width; from.height = side ? px.width : px.height;
        const c = from.getContext("2d"); c.translate(from.width / 2, from.height / 2); c.rotate(turns * Math.PI / 2); c.drawImage(canvas, -px.width / 2, -px.height / 2);
      }
      const blob = await new Promise((done) => from.toBlob(done, "image/jpeg", 0.82));
      canvas.width = canvas.height = from.width = from.height = 0; // gives the memory back at once: a long scan is many big pictures
      if (!blob) throw new Error("The phone couldn't prepare that photo.");
      return { jpeg: new Uint8Array(await blob.arrayBuffer()), corners };
    } finally { URL.revokeObjectURL(url); }
  }
  const pageFromPhoto = async (file, options) => (await scanPhoto(file, { corners: null, ...options })).jpeg;

  const api = { jpegSize, makePdf, cleanPaper, findPage, straighten, scanName, takenAt, stamp, scanPhoto, pageFromPhoto };
  if (typeof module !== "undefined" && module.exports) module.exports = api; else root.DajScan = api;
})(typeof self !== "undefined" ? self : this);
