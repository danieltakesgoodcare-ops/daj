// Paste Ready: an AI's answer in, a clean page for Word out. The work is done by read.js and DAJ's own markdown.js, equations.js and office.js.
"use strict";
(() => {
  const { dajMarkdown: M, dajEquations: E, dajOffice: O, pasteRead: R } = window;
  const $ = (id) => document.getElementById(id);
  const box = $("text"), sheet = $("sheet"), said = $("said"), bad = $("bad");
  const look = () => document.querySelector("[name=look]:checked").value;
  const many = (n, word) => `${n} ${word}${n === 1 ? "" : "s"}`;
  const EXAMPLE = String.raw`# Lab 4: RC Low-Pass Filter

We want to know where the filter starts to cut, and compare it with what we measured.

## Theory

The output is a part of the input that gets smaller as the frequency $\omega$ goes up:

$$|H(j\omega)| = \frac{1}{\sqrt{1 + (\omega RC)^2}} \tag{1}$$

At the cutoff frequency it has dropped to $1/\sqrt{2} \approx 0.707$, which gives

$$f_c = \frac{1}{2\pi RC}$$

where $R$ is the resistance and $C$ is the capacitance.

## Results

With $R = 1\,\text{k}\Omega$ and $C = 0.1\,\mu\text{F}$:

1. **Calculated:** $f_c = 1592\,\text{Hz}$
2. **Measured:** $f_c = 1570\,\text{Hz}$

| Value | Calculated | Measured |
| --- | --- | --- |
| $f_c$ | 1592 Hz | 1570 Hz |
| $|H|$ at $f_c$ | 0.707 | 0.71 |

The error is $\frac{|1570 - 1592|}{1592} = 1.4\%$, well inside the 5% the parts are allowed to be off.
`;

  /** What's in the text: formulas that work and ones that don't, tables and headings. */
  function count(text) {
    const blocks = M.parse(text, { math: true });
    const runs = blocks.flatMap((b) => [...(b.runs || []), ...(b.items || []).flatMap((i) => i.runs), ...(b.rows || []).flat(2)]);
    const formulas = runs.filter((r) => r.math && r.math !== R.MISSING);
    const broken = formulas.filter((r) => !E.equation(r.math, { display: !!r.display }));
    return { ready: formulas.length - broken.length, broken: broken.map((r) => r.math), tables: blocks.filter((b) => b.type === "table").length, headings: blocks.filter((b) => b.type === "heading").length };
  }
  function show() {
    const text = box.value;
    const some = !!text.trim();
    for (const id of ["copy", "save", "plain"]) $(id).disabled = !some;
    bad.hidden = true;
    if (!some) { sheet.innerHTML = '<p class="empty">The answer shows up here, the way Word gets it.</p>'; said.textContent = "3. Take it to Word"; return; }
    sheet.innerHTML = M.toWord(text, look(), { show: true }); // every bit of text in it is escaped
    const n = count(text);
    const parts = [n.ready && many(n.ready, "equation"), n.tables && many(n.tables, "table"), n.headings && many(n.headings, "heading")].filter(Boolean);
    said.textContent = parts.length ? `Ready: ${parts.join(", ")}.` : "Ready. There are no equations in this one.";
    const missing = text.split(R.MISSING).length - 1;
    if (!n.broken.length && !missing) return;
    bad.replaceChildren();
    if (missing) bad.append(Object.assign(document.createElement("p"), { textContent: `${many(missing, "formula")} didn't come along, because that page only had a drawing of ${missing === 1 ? "it" : "them"}. Go back to the answer, use the AI's own Copy button under it, and paste again.` }));
    if (n.broken.length) bad.append(document.createTextNode(`${many(n.broken.length, "formula")} couldn't be read, so ${n.broken.length === 1 ? "it stays" : "they stay"} as text. Fix ${n.broken.length === 1 ? "it" : "them"} on the left: `), ...n.broken.slice(0, 5).map((t) => Object.assign(document.createElement("code"), { textContent: t.length > 120 ? `${t.slice(0, 120)}…` : t })));
    bad.hidden = false;
  }
  let later;
  const soon = () => { clearTimeout(later); later = setTimeout(show, 120); };

  /** Put text where the cursor is, so Ctrl+Z still works. */
  function insert(text) {
    box.focus();
    if (text.length > 60000 || !document.execCommand("insertText", false, text)) box.setRangeText(text, box.selectionStart, box.selectionEnd, "end");
  }
  box.addEventListener("input", soon);
  box.addEventListener("paste", (e) => {
    const html = e.clipboardData.getData("text/html"), plain = e.clipboardData.getData("text/plain");
    if (!html && !plain) return;
    e.preventDefault();
    const fresh = !box.value.trim() || (box.selectionStart === 0 && box.selectionEnd === box.value.length);
    insert(R.repair(R.pick(html, plain).text).text);
    if (fresh) box.scrollTop = 0;
    show();
  });
  for (const r of document.querySelectorAll("[name=look]")) r.addEventListener("change", show);
  $("example").addEventListener("click", () => { box.value = EXAMPLE; box.scrollTop = 0; show(); });
  $("clear").addEventListener("click", () => { box.value = ""; box.focus(); show(); });

  /** Put both versions on the clipboard. The browser's newer way (navigator.clipboard) would take Word's equations out. */
  function copy(html, text) {
    let ok = false;
    const put = (e) => { if (html) e.clipboardData.setData("text/html", html); e.clipboardData.setData("text/plain", text); e.preventDefault(); e.stopImmediatePropagation(); ok = true; };
    // Safari only copies when something is selected
    const spot = document.createElement("span");
    spot.textContent = "x"; spot.style.cssText = "position:fixed;top:0;opacity:0;user-select:text;-webkit-user-select:text";
    document.body.append(spot);
    const now = getSelection(), range = document.createRange();
    range.selectNodeContents(spot); now.removeAllRanges(); now.addRange(range);
    document.addEventListener("copy", put, true);
    try { document.execCommand("copy"); } catch { /* said below */ }
    document.removeEventListener("copy", put, true);
    now.removeAllRanges(); spot.remove();
    return ok;
  }
  const paste = /Mac|iPhone|iPad/.test(navigator.userAgent) ? "⌘V" : "Ctrl+V";
  function done(id, ok, text) {
    const b = $(id), name = b.dataset.name ??= b.textContent;
    b.textContent = ok ? "Copied ✓" : "Couldn't copy";
    said.textContent = ok ? text : "Your browser didn't allow copying. Use Save as Word file.";
    clearTimeout(b.later); b.later = setTimeout(() => { b.textContent = name; }, 2500);
    b.focus();
  }
  $("copy").addEventListener("click", () => done("copy", copy(M.toWord(box.value, look()), box.value), `Now press ${paste} in Word.`));
  $("plain").addEventListener("click", () => done("plain", copy("", M.parse(box.value).map(lines).filter(Boolean).join("\n\n")), `Now press ${paste} anywhere.`));
  /** One block as plain text, with formulas the way you'd type them. */
  function lines(b) {
    if (b.type === "list") { const at = []; return b.items.map((i) => { at.length = i.level + 1; at[i.level] = i.ordered ? (at[i.level] || (i.n || 1) - 1) + 1 : 0; return `${"  ".repeat(i.level)}${i.ordered ? `${at[i.level]}.` : "•"} ${M.plain(i.runs)}`; }).join("\n"); }
    if (b.type === "table") return b.rows.map((r) => r.map(M.plain).join("\t")).join("\n");
    return b.type === "rule" ? "" : b.type === "code" ? b.text : M.plain(b.runs);
  }
  $("save").addEventListener("click", () => {
    const text = box.value;
    const first = M.parse(text).find((b) => b.type === "heading");
    const name = (first ? M.plain(first.runs) : "").replace(/[\\/:*?"<>|\x00-\x1f]+/g, " ").replace(/\s+/g, " ").trim().slice(0, 70).replace(/[. ]+$/, "") || "Paste Ready";
    const link = URL.createObjectURL(new Blob([O.zip(O.wordParts(text, "", { look: look() }))], { type: "application/vnd.openxmlformats-officedocument.wordprocessingml.document" }));
    Object.assign(document.createElement("a"), { href: link, download: `${name}.docx` }).click();
    setTimeout(() => URL.revokeObjectURL(link), 60000);
    said.textContent = `Saved as ${name}.docx.`;
  });
  show();
})();
