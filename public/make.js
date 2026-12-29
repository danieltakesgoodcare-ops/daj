// Making files from chat: "make me a Word doc about…" writes it and saves it with the class, and every answer has "Save as".
// makers.js on this computer builds the files. The rules for spotting a request are tested in test/make.test.js.
"use strict";
(function (root) {
  const FORMATS = {
    ".docx": { name: "Word", icon: "📝", noun: "(?:(?:ms |microsoft )?word (?:doc(?:ument)?|file)s?|google docs?|\\.?docx(?: file)?|document)" },
    ".pptx": { name: "PowerPoint", icon: "📽", noun: "(?:power ?points?(?: presentation| deck| file| slides?)?|\\.?pptx(?: file)?|slide ?(?:deck|show)s?|slides|presentation|google slides)" },
    ".xlsx": { name: "Excel", icon: "📊", noun: "(?:excel(?: (?:file|sheet|spreadsheet|workbook|table))?|\\.?xlsx(?: file)?|spreadsheets?|google sheets?|workbook)" },
    ".csv": { name: "CSV", icon: "📊", noun: "\\.?csv(?: file)?" },
    ".pdf": { name: "PDF", icon: "📕", noun: "\\.?pdf(?: file| document)?" },
    ".m": { name: "MATLAB", icon: "∑", noun: "(?:matlab (?:script|file|function|program|\\.m file)|\\.m (?:file|script)|m-file)" },
    ".cir": { name: "Circuit (SPICE)", icon: "⚡", noun: "(?:(?:spice|ltspice|multisim|circuit) (?:netlist|file|circuit)|netlist|\\.cir(?: file)?)" },
    ".asm": { name: "Assembly", icon: "💾", noun: "(?:(?:avr |atmel )?(?:assembly|asm|mplab(?: ?x)?) (?:file|program|source file)|\\.asm(?: file)?)" },
    ".py": { name: "Python", icon: "🐍", noun: "(?:python (?:script|file|program)|\\.py(?: file)?)" },
    ".ino": { name: "Arduino", icon: "🤖", noun: "(?:arduino (?:sketch|file|program)|\\.ino(?: file)?)" },
    ".c": { name: "C", icon: "💾", noun: "(?:c (?:file|source file)|\\.c file)" },
    ".v": { name: "Verilog", icon: "💾", noun: "(?:verilog (?:file|module)|\\.v file)" },
    ".vhd": { name: "VHDL", icon: "💾", noun: "(?:vhdl (?:file|entity)|\\.vhdl?(?: file)?)" },
    ".md": { name: "Text (Markdown)", icon: "📄", noun: "(?:markdown file|\\.md(?: file)?)" },
  };
  const more = { ".cpp": "C++", ".h": "C header", ".s": "Assembly", ".sv": "SystemVerilog", ".js": "JavaScript", ".java": "Java", ".html": "Web page", ".sql": "SQL", ".r": "R", ".json": "JSON", ".tex": "LaTeX" };
  const nameOf = (ext) => FORMATS[ext]?.name || more[ext] || ext;

  const VERB = "(?:make|create|write|generate|build|draft|produce|prepare|give|turn|convert|export|save|put|need|want|type)";
  // Words that may stand between "a" and the kind of file: "a short study guide Word doc".
  const WORDS = "(?:(?!(?:of|from|this|that|the|my|about|on|for|in|with|using|as|into|to)\\b)[\\w'’-]+\\s+){0,4}?";
  const patterns = Object.entries(FORMATS).map(([ext, f]) => [ext, [
    new RegExp(`\\b${VERB}(?:\\s+(?:me|us))?(?:\\s+(?:up))?\\s+(?:(?:a|an|some|another|one|\\d+)\\s+)?${WORDS}${f.noun}(?![\\w-])`, "i"),
    new RegExp(`\\b${VERB}\\b[^.?!\\n]{0,200}?\\b(?:(?:as|into|in|to)\\s+(?:(?:a|an)\\s+)?|(?<!\\b(?:on|about|of|from|for|with|using|like)\\s)(?:a|an)\\s+)${WORDS}${ext === ".docx" ? `(?:${f.noun}|word(?=\\s*(?:please|format|[.,!?]|$)))` : f.noun}(?![\\w-])`, "i"),
  ]]);
  const ASKS_HOW = /^\s*(?:(?:hey|hi|ok|okay|daj|so|and|please)[\s,]+)*(?:how|why|what|when|where|who|which|is|are|does|do|did|should)\b|\bhow (?:do|can|would|should|to)\b/i;

  /** The kind of file a message asks for (".docx"), or "". "How do I make a PowerPoint?" is a question, not a request. */
  function wants(text) {
    const t = String(text || "").slice(0, 2000);
    if (ASKS_HOW.test(t)) return "";
    const hits = patterns.map(([ext, res]) => [ext, Math.min(...res.map((re) => { const m = re.exec(t); return m ? m.index + m[0].length : Infinity; }))]).filter(([, at]) => at < Infinity);
    hits.sort((a, b) => a[1] - b[1]);
    // "a document" is the weakest clue, so "a PDF document" or "document … as a PDF" is a PDF.
    if (hits.length > 1 && hits[0][0] === ".docx" && !/\bword\b|docx|google doc/i.test(t)) hits.shift();
    return hits[0]?.[0] || "";
  }

  const START = "DAJ saves your answer as the file, so write the file's whole content itself. Never say you can't make files, and don't explain what you'd put in it. ";
  const codeOnly = (lang, name) => `${START}Give one complete, ready-to-run ${name} program in one \`\`\`${lang} block, with short comments. After the block, say in one or two sentences what it does and how to run it.`;
  const PROMPTS = {
    ".docx": `The user wants a Word document. ${START}Use Markdown: a # title first, then ## headings, paragraphs, lists and tables. Write nothing before the title or after the end.`,
    ".pdf": `The user wants a PDF. ${START}Use Markdown: a # title first, then ## headings, paragraphs, lists and tables. Write nothing before the title or after the end.`,
    ".md": `The user wants a text file. ${START}Use Markdown with a # title first.`,
    ".pptx": `The user wants PowerPoint slides. ${START}Use Markdown: a # title for the deck, then a ## heading for each slide with 2 to 5 short bullets under it (a few words each, not full sentences), then a line that starts with "Notes:" and says in 2 to 3 sentences what the speaker explains. Use a table on a slide where it helps. Write nothing before the title or after the last slide.`,
    ".xlsx": `The user wants an Excel workbook. ${START}Give the data as Markdown tables, one for each sheet, with a ## heading above each for the sheet's name. Put units in the column names and only the number in the cell. Row 1 is the column names, so the first data row is row 2. For totals and calculated columns write real Excel formulas such as =SUM(B2:B5), =B2*C2 or =POISSON.DIST(A2,3,FALSE), with FACT(5) for 5!. Put a total in the last row of the table it adds up, not in a table of its own, and check that its range covers the rows above it.`,
    ".csv": `The user wants a CSV file. ${START}Give the data as one Markdown table with clear column names, and only the number in number cells.`,
    ".m": `The user wants a MATLAB script. ${START}Give one complete script in one \`\`\`matlab block that runs as it is: define every value with its unit in a comment, label the axes and title of every plot, and use only base MATLAB unless a toolbox is named. Check each function's inputs: nchoosek and factorial formulas need care, since nchoosek(n,k) takes one k at a time (use arrayfun(@(i) nchoosek(n,i), k) for a list), use .* ./ .^ between lists, don't call xticklabels with num2str of a list, and never name a variable after a function such as sum or step. Functions you write go at the end of the script. After the block, say in one or two sentences what it does.`,
    ".cir": `The user wants a circuit as a SPICE netlist, which Multisim, LTspice and DAJ's own simulator can open. ${START}Put it in one \`\`\`spice block: a title line first, then one line for each part (such as R1 in out 1k), node 0 as ground, a .model line for every diode or transistor, an analysis line such as .op, .tran 10u 5m or .ac dec 20 10 1meg, and .end last. After the block, say in two or three sentences how it works.`,
    ".asm": codeOnly("asm", "assembly"), ".py": codeOnly("python", "Python"), ".ino": codeOnly("arduino", "Arduino"), ".c": codeOnly("c", "C"), ".v": codeOnly("verilog", "Verilog"), ".vhd": codeOnly("vhdl", "VHDL"),
  };
  /** A file name from the request itself, for answers without a title: "… MATLAB script that plots an RC filter" gives "RC filter". */
  function titleFrom(text, ext) {
    const t = String(text).replace(/\s+/g, " ").trim();
    const m = FORMATS[ext] && new RegExp(`${FORMATS[ext].noun}\\s*(?:that|which|for|about|on|to|of|called|named)?\\s+(.+)$`, "i").exec(t);
    const whole = (m ? m[1] : t).replace(/^(?:(?:will|can) )?(?:plot|draw|show|calculate|compute|explain|summarize|describe|simulate|solve|graph|find|make|create)s?\s+(?:(?:a|an|the|me)\s+)?/i, "");
    return whole.replace(/[.?!](\s.*)?$/, "").slice(0, 60).replace(/\s+\S*$/, (w) => (whole.length > 60 ? "" : w)).trim();
  }

  const api = { wants, titleFrom, PROMPTS, nameOf };
  if (typeof module === "object" && module.exports) { module.exports = api; return; }

  // ---------- on the page ----------
  let formats = new Set(Object.keys(FORMATS));
  root.api("/api/make").then((r) => { formats = new Set(r.formats); }, () => {});
  const find = (key) => { const [mi, ai] = key.split(":"); const m = state.current?.messages[mi]; return ai === "c" ? m?.comparison : m?.answers?.[ai]; };
  const fileCard = (f) => `<div class="made-file"><span class="made-icon">${FORMATS[f.ext]?.icon || "📄"}</span><span class="made-name"><b>${esc(f.name)}</b><span class="hint">${f.place === "made" ? "Saved in your Downloads, in the DAJ folder" : `Saved in ${esc(f.path.split("/").slice(0, -1).join(" › "))}`}</span></span>
    <span class="made-buttons">${types.openable.includes(f.ext) ? `<button type="button" class="btn btn-outline sm" data-made="open" data-path="${esc(f.path)}" data-place="${f.place}">Open</button>` : ""}<button type="button" class="btn btn-ghost sm" data-made="show" data-path="${esc(f.path)}" data-place="${f.place}">Show in folder</button></span></div>`;
  const html = (a, key) => {
    if (a.state !== "done" || !a.content) return "";
    const making = a.making ? `<p class="hint" role="status">Making the ${esc(nameOf(a.making))} file…</p>` : "";
    const menu = a.saveAs ? `<div class="save-as" role="group" aria-label="Save this answer as">${window.dajMarkdown.fitsFor(a.content).filter((f) => formats.has(f)).map((f) => `<button type="button" class="btn btn-outline sm" data-save="${key}" data-format="${f}">${FORMATS[f]?.icon || "💾"} ${esc(nameOf(f))}</button>`).join("")}</div>` : "";
    const strike = a.saveAs && root.dajStrike ? `<div class="save-as"><button type="button" class="btn btn-outline sm" data-strike="${key}" title="Open this answer as typed pages you can write on">✒ Export to Strike Notes</button></div>` : "";
    return `${(a.made || []).map(fileCard).join("")}${making}${strike}${a.makeError ? `<p class="hint" role="alert">⚠ ${esc(a.makeError)}</p>` : ""}${menu}`;
  };
  const headButton = (a, key) => (a.state === "done" && a.content ? `<button class="lec-link" data-saveas="${key}" aria-expanded="${!!a.saveAs}" title="Save this answer as a Word, PowerPoint, PDF or other file">Save as</button>` : "");
  async function save(chat, a, ext, title) {
    a.making = ext;
    a.makeError = "";
    a.saveAs = false;
    if (state.current === chat) renderMessages();
    try {
      const f = await root.api("/api/make", { method: "POST", body: JSON.stringify({ text: a.content, format: ext, course: chat.course || "", title }) });
      a.made = [...(a.made || []), { ...f, ext }];
    } catch (e) { a.makeError = `The file couldn't be made: ${e.message}`; }
    delete a.making;
    if (state.current === chat) { renderMessages(); scrollToEnd(); }
    await persist(chat);
    if (chat.course && chat.course === state.course) window.reloadCourse?.();
  }
  /** After an answer to "make me a…": save the file. */
  const after = (chat, message, ext, request) => { const a = message.answers.find((x) => x.state === "done"); return a && save(chat, a, ext, titleFrom(request, ext)); };
  document.addEventListener("click", async (e) => {
    const menu = e.target.closest("[data-saveas]");
    if (menu) { const a = find(menu.dataset.saveas); if (a) { a.saveAs = !a.saveAs; a.makeError = ""; renderMessages(); } return; }
    const s = e.target.closest("[data-strike]");
    if (s) { const a = find(s.dataset.strike); return a && root.dajStrike.sendText(state.current.title || "From DAJ", a.content); }
    const b = e.target.closest("[data-save]");
    if (b) {
      const [mi] = b.dataset.save.split(":");
      const asked = state.current.messages.slice(0, mi).findLast((m) => m.role === "user")?.content || "";
      return save(state.current, find(b.dataset.save), b.dataset.format, state.current.named ? state.current.title : titleFrom(asked, b.dataset.format));
    }
    const made = e.target.closest("[data-made]");
    if (!made) return;
    try { await root.api(`/api/file/${made.dataset.made}`, { method: "POST", body: JSON.stringify({ path: made.dataset.path, place: made.dataset.place }) }); } catch (err) { alert(/isn't in your chosen folder/.test(err.message) ? "That file was moved, renamed or deleted." : err.message); }
  });
  root.dajMake = { ...api, html, headButton, after, fileCard };
})(typeof window !== "undefined" ? window : this);
