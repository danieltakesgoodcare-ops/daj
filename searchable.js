// Puts what the AI read into a scan as text you can't see, so any PDF program can search it and copy from it, as with other scanner apps.
// Works on the PDFs DAJ's phone page makes (phone/public/scan.js). The pictures stay byte for byte: the text is added at the end of the file.
"use strict";
const NAMES = { "π": "pi", "Ω": "ohm", "Ω": "ohm", "µ": "u", "μ": "u", "√": "sqrt", "∫": "integral ", "Σ": "sum ", "∑": "sum ", "∞": "infinity", "≈": "~", "≤": "<=", "≥": ">=", "≠": "!=", "→": "->", "−": "-", "–": "-", "—": "-", "‘": "'", "’": "'", "“": '"', "”": '"', "…": "...", "α": "alpha", "β": "beta", "γ": "gamma", "δ": "delta", "Δ": "delta ", "θ": "theta", "λ": "lambda", "ω": "omega", "φ": "phi", "τ": "tau", "σ": "sigma", "ε": "epsilon", "\t": " " };
/** One line as PDF text: Latin letters stay, Greek and math signs get their names, so a search for "omega" finds them. */
const plain = (t) => t.replace(/[^\x20-\x7e\xa0-\xff]/g, (c) => NAMES[c] ?? " ").replace(/[\\()]/g, "\\$&");
const PAGE = /^q (\d+) 0 0 (\d+) 0 0 cm \/Im0 Do Q$/;

/** pdf: the bytes of a scan. pages: the text of page 1, 2, … Returns new bytes, or null when the PDF isn't one of DAJ's or has nothing to add. */
function addText(pdf, pages) {
  const all = pdf.toString("latin1"), end = /startxref\n(\d+)\n%%EOF\n$/.exec(all), size = /trailer\n<< \/Size (\d+) \/Root 1 0 R >>\nstartxref\n\d+\n%%EOF\n$/.exec(all);
  if (!all.startsWith("%PDF-1.4\n") || !end || !size || !pages.some(Boolean)) return null;
  const count = Number(size[1]), many = (count - 3) / 3, table = all.slice(Number(end[1])).split("\n").slice(2); // "xref", "0 n", then one line for each object
  if (!Number.isInteger(many) || !table[0]?.endsWith(" f ")) return null;
  const parts = [], at = new Map(); let where = pdf.length;
  const put = (n, body) => { const b = Buffer.from(`${n} 0 obj\n${body}\nendobj\n`, "latin1"); at.set(n, where); parts.push(b); where += b.length; };
  for (let p = 0; p < many; p++) {
    if (!pages[p]) continue;
    const page = 3 + p * 3, from = Number(table[page + 2].slice(0, 10)), old = /stream\n([\s\S]*?)\nendstream/.exec(all.slice(from, from + 400))?.[1], box = PAGE.exec(old || "");
    if (!box) return null;
    const [w, h] = [Number(box[1]), Number(box[2])], lines = String(pages[p]).split("\n").map((l) => l.trim()).filter(Boolean).flatMap((l) => l.match(/.{1,110}(?:\s|$)|.{1,110}/g)).slice(0, 400);
    const step = (h - 60) / Math.max(lines.length, 12), font = Math.max(1, Math.min(11, step * 0.85)).toFixed(1);
    const text = `BT 3 Tr /F1 ${font} Tf ${step.toFixed(2)} TL 40 ${(h - 30 - step).toFixed(1)} Td ${lines.map((l) => `(${plain(l)}) Tj T*`).join(" ")} ET`, stream = `${old}\n${text}`;
    put(page, `<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${w} ${h}] /Resources << /XObject << /Im0 ${page + 1} 0 R >> /Font << /F1 ${count} 0 R >> >> /Contents ${page + 2} 0 R >>`);
    put(page + 2, `<< /Length ${Buffer.byteLength(stream, "latin1")} >>\nstream\n${stream}\nendstream`);
  }
  put(count, "<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
  const xref = where, rows = [...at].sort((a, b) => a[0] - b[0]).map(([n, o]) => `${n} 1\n${String(o).padStart(10, "0")} 00000 n \n`).join("");
  parts.push(Buffer.from(`xref\n${rows}trailer\n<< /Size ${count + 1} /Root 1 0 R /Prev ${end[1]} >>\nstartxref\n${xref}\n%%EOF\n`, "latin1"));
  return Buffer.concat([pdf, ...parts]);
}
module.exports = { addText };
