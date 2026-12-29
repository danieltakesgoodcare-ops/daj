// Make a PDF smaller, for school sites that only take small files. All of it happens in this window; nothing is sent anywhere.
// Each page is drawn as one picture and the pictures become a new PDF with the same page sizes. Your own PDF stays as it is.
(() => {
  // From sharp to small. DAJ takes the sharpest one that fits the size you need.
  const STEPS = [[200, 0.8], [170, 0.75], [150, 0.7], [130, 0.62], [110, 0.55], [95, 0.48], [80, 0.4], [65, 0.32], [50, 0.25]];
  const MOST = 16e6; // pixels in a page
  const MB = 1e6;
  const size = (n) => (n < MB ? `${Math.max(1, Math.round(n / 1000))} KB` : n < 1000 * MB ? `${(n / MB).toFixed(n < 10 * MB ? 1 : 0)} MB` : `${(n / 1e9).toFixed(1)} GB`);

  async function openFile(file) {
    const base = `${location.origin}/vendor/pdfjs/`, lib = await import(`${base}pdf.min.mjs`);
    lib.GlobalWorkerOptions.workerSrc = `${base}pdf.worker.min.mjs`;
    const range = new lib.PDFDataRangeTransport(file.size, new Uint8Array(await file.slice(0, 65536).arrayBuffer()));
    range.requestDataRange = (from, to) => file.slice(from, to).arrayBuffer().then((b) => range.onDataRange(from, new Uint8Array(b)));
    return lib.getDocument({ range, rangeChunkSize: 1024 * 1024, disableAutoFetch: true, disableStream: true, verbosity: 0, isEvalSupported: false, wasmUrl: `${base}wasm/`, cMapUrl: `${base}cmaps/`, cMapPacked: true });
  }
  const canvas = document.createElement("canvas"), g = canvas.getContext("2d", { alpha: false });
  async function picture(doc, n, [dpi, q]) {
    const p = await doc.getPage(n), one = p.getViewport({ scale: 1 }), k = Math.min(dpi / 72, Math.sqrt(MOST / (one.width * one.height))), v = p.getViewport({ scale: k });
    canvas.width = Math.max(1, Math.round(v.width)); canvas.height = Math.max(1, Math.round(v.height));
    g.fillStyle = "#fff"; g.fillRect(0, 0, canvas.width, canvas.height);
    await p.render({ canvas, canvasContext: g, viewport: v }).promise;
    p.cleanup();
    const blob = await new Promise((r) => canvas.toBlob(r, "image/jpeg", q));
    if (!blob) throw new Error("A page is too large for this computer.");
    return { blob, w: canvas.width, h: canvas.height, box: [one.width, one.height] };
  }
  /** Pages as pictures, written as a PDF. The pictures stay blobs, so hundreds of pages don't fill the memory. */
  function write(pages) {
    const parts = [], at = [];
    let pos = 0;
    const put = (x) => { parts.push(x); pos += typeof x === "string" ? x.length : x.size; };
    const obj = (n, ...x) => { at[n] = pos; put(`${n} 0 obj\n`); x.forEach(put); put("\nendobj\n"); };
    put("%PDF-1.4\n");
    obj(1, "<< /Type /Catalog /Pages 2 0 R >>");
    obj(2, `<< /Type /Pages /Count ${pages.length} /Kids [${pages.map((_, i) => `${3 + i * 3} 0 R`).join(" ")}] >>`);
    pages.forEach((p, i) => {
      const n = 3 + i * 3, [w, h] = p.box.map((x) => x.toFixed(2)), draw = `q ${w} 0 0 ${h} 0 0 cm /P Do Q`;
      obj(n, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Contents ${n + 1} 0 R /Resources << /XObject << /P ${n + 2} 0 R >> >> >>`);
      obj(n + 1, `<< /Length ${draw.length} >>\nstream\n${draw}\nendstream`);
      obj(n + 2, `<< /Type /XObject /Subtype /Image /Width ${p.w} /Height ${p.h} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${p.blob.size} >>\nstream\n`, p.blob, "\nendstream");
    });
    const x = pos, count = at.length;
    put(`xref\n0 ${count}\n0000000000 65535 f \n${at.slice(1).map((a) => `${String(a).padStart(10, "0")} 00000 n \n`).join("")}trailer\n<< /Size ${count} /Root 1 0 R >>\nstartxref\n${x}\n%%EOF`);
    return new Blob(parts, { type: "application/pdf" });
  }
  /** The sharpest PDF under `most` bytes. say(text) hears how far it is; stopped() ends it. */
  async function smaller(file, most, say = () => {}, stopped = () => false) {
    const task = await openFile(file);
    try {
      const doc = await task.promise, n = doc.numPages, some = [...new Set([0, 1, 2, 3, 4, 5].map((i) => 1 + Math.round((i * (n - 1)) / 5)))];
      // Try a few pages first, so a long PDF isn't drawn nine times.
      let step = 0;
      for (; step < STEPS.length - 1; step++) { let b = 0; for (const p of some) b += (await picture(doc, p, STEPS[step])).blob.size; if ((b / some.length + 600) * n < most * 0.93) break; }
      for (; ; step++) {
        const pages = [];
        let b = 0;
        for (let i = 1; i <= n; i++) {
          if (stopped()) return null;
          say(`Page ${i} of ${n}…`);
          pages.push(await picture(doc, i, STEPS[step]));
          b += pages.at(-1).blob.size + 600;
          if (b > most && step < STEPS.length - 1) break;
        }
        if (pages.length === n && (b <= most || step === STEPS.length - 1)) return { blob: write(pages), pages: n, dpi: STEPS[step][0], fits: b <= most };
      }
    } catch (e) {
      throw e.name === "PasswordException" ? new Error("This PDF needs a password. Save a copy without one first.") : e.name === "InvalidPDFException" ? new Error("This PDF is damaged or isn't a real PDF.") : e;
    } finally { task.destroy(); canvas.width = canvas.height = 1; }
  }
  window.dajSmaller = smaller;

  let running = false, stop = false;
  const say = (t) => { $("smallStatus").textContent = t; };
  $("openSmaller").addEventListener("click", () => { say(""); $("smallDialog").showModal(); });
  $("smallClose").addEventListener("click", () => { stop = true; $("smallDialog").close(); });
  $("smallDialog").addEventListener("cancel", () => { stop = true; });
  $("smallForm").addEventListener("submit", async (e) => {
    e.preventDefault();
    const f = $("smallFile").files[0], most = Number($("smallMost").value) * MB;
    if (running) return;
    if (!f) return say("Choose a PDF first.");
    if (f.size > 5 * 1024 ** 3) return say("That file is over 5 GB, the most DAJ takes.");
    if (f.size <= most) return say(`It's ${size(f.size)} already, so it fits as it is.`);
    running = true; stop = false; $("smallGo").disabled = true;
    try {
      const r = await smaller(f, most, say, () => stop);
      if (r) {
        const a = document.createElement("a");
        a.href = URL.createObjectURL(r.blob); a.download = `${f.name.replace(/\.pdf$/i, "")} (smaller).pdf`; a.click();
        setTimeout(() => URL.revokeObjectURL(a.href), 60000);
        say(`${size(f.size)} is now ${size(r.blob.size)}, ${r.pages} pages. Saved as ${a.download}.${r.fits ? "" : " That's as small as it gets. Split it into two PDFs to get under your limit."}${r.dpi < 95 ? " The pages are a bit blurry at this size, so look through them." : ""}`);
      }
    } catch (err) { say(err.message); }
    running = false; $("smallGo").disabled = false;
  });
})();
