// A photo or document added in a general chat: DAJ suggests the class it's from, and saves a copy there only when you say so.
// In a class chat nobody has to be asked, see keepInClass in app.js. The plain functions at the top are also used by the tests.
(function (root) {
  "use strict";
  /** Files with the same suggestion are asked about together: [{ course, reasons, items }], in the order they were added. */
  function groupByClass(found) {
    const groups = [];
    for (const { course = "", reason = "", item } of found) {
      let g = groups.find((x) => x.course === course);
      if (!g) groups.push(g = { course, reasons: [], items: [] });
      g.items.push(item);
      if (reason && !/^No class\b/.test(reason) && !g.reasons.includes(reason)) g.reasons.push(reason);
    }
    return groups;
  }
  /** The start of the question. The list of classes comes right after it. It names files, because others may be attached too. */
  function question({ items: [first, second, ...others] }) {
    if (!second) return `Save ${first.name} in`;
    if (!others.length) return `Save ${first.name} and ${second.name} in`;
    return `Save ${first.name} and ${others.length + 1} more ${[second, ...others].every((i) => i.picture) ? "photos" : "files"} in`;
  }
  if (typeof module === "object" && module.exports) { module.exports = { groupByClass, question }; return; }

  const queue = []; // one question at a time, the first one is on the screen
  const removed = new WeakSet(); // attachments you took out again
  let shown = null; // the question on the screen
  let since = 0;
  let saving = false;
  let looking = null; // the AI on this computer, looking at the first photo

  const guess = (item, extra = {}, signal) => api("/api/course/guess", {
    method: "POST", signal,
    body: JSON.stringify({ name: item.file.name, size: item.file.size, modified: item.file.lastModified, taken: item.taken, picture: item.picture, text: item.attached.text.slice(0, 4096), ...extra }),
  });

  /** When a photo was taken. A JPEG says so at its start, an iPhone photo anywhere in the file. */
  async function takenAt(file) {
    const ext = extOf(file.name);
    if (![".jpg", ".jpeg", ".heic", ".heif"].includes(ext)) return null;
    const part = ext.startsWith(".j") ? file.slice(0, 131072) : file;
    return api("/api/picture/taken", { method: "POST", body: part, headers: { "Content-Type": "application/octet-stream", "X-File-Name": encodeURIComponent(file.name) } }).catch(() => null);
  }

  /** Files that were just added in a chat outside a class: [{ file, attached, scan }]. Photos are always asked about, documents only when their class is clear. */
  async function offer(added) {
    if (!window.courseChoices?.().length) return;
    const found = [];
    for (const { file, attached, scan } of added) {
      const item = { file, attached, name: file.name, picture: !!attached.image || !!scan };
      item.taken = await takenAt(file);
      const r = await guess(item).catch(() => ({}));
      if (!r.filed && (r.course || item.picture)) found.push({ ...r, item });
    }
    queue.push(...groupByClass(found.filter((f) => !removed.has(f.item.attached))));
    draw();
  }

  function draw() {
    const g = queue[0];
    $("keepBar").classList.toggle("hidden", !g);
    if (!g) { shown = null; return; }
    if (g !== shown) {
      shown = g;
      since = Date.now();
      const choices = window.courseChoices();
      $("keepClass").replaceChildren(new Option("Choose a class", ""), ...choices.map(([code, label]) => new Option(label, code)));
      $("keepClass").value = choices.some(([code]) => code === g.course) ? g.course : "";
    }
    $("keepWhat").textContent = question(g);
    $("keepWhat").title = g.items.map((i) => i.name).join("\n");
    $("keepWhy").textContent = looking ? `${state.status.builtIn ? "DAJ's AI" : "The AI"} on this computer is looking at it to find the class. You can also choose it yourself.` : g.reasons.join(". ");
    $("keepYes").disabled = saving || !$("keepClass").value;
    $("keepNo").disabled = saving;
    look(g);
  }

  /** No class in the name, and it wasn't taken during one: let the AI on this computer look at the first photo. Your own questions come first. */
  async function look(g) {
    const first = g.items[0];
    if (looking || g.looked || g.course || g.chosen || state.busy || !first.attached.image) return;
    g.looked = true;
    const mine = looking = new AbortController();
    draw();
    const r = await guess(first, { image: first.attached.image }, mine.signal).catch(() => null);
    if (mine.signal.aborted) return;
    looking = null;
    if (r && g === queue[0]) {
      if (r.reason) g.reasons = [r.reason];
      if (r.course && !g.chosen) { g.course = r.course; $("keepClass").value = r.course; }
    }
    draw();
  }
  function stopLooking() {
    looking?.abort();
    looking = null;
  }

  async function answer(save) {
    const code = $("keepClass").value;
    if (!shown || saving || (save && !code) || Date.now() - since < 400) return; // a double-click never answers the next question too
    const { items } = queue.shift();
    stopLooking();
    if (save) {
      saving = true;
      $("keepYes").disabled = $("keepNo").disabled = true;
      state.fileWarning = await keepInClass(items.map((i) => i.file), code);
      saving = false;
      renderNote();
    }
    draw();
  }

  $("keepClass").addEventListener("change", () => { if (shown) { shown.chosen = true; stopLooking(); draw(); } });
  $("keepYes").addEventListener("click", () => answer(true));
  $("keepNo").addEventListener("click", () => answer(false));

  root.dajKeep = {
    offer,
    /** You took a file out of the message again, so it isn't asked about any more. */
    drop(attached) {
      removed.add(attached);
      for (const g of [...queue]) {
        if (g === shown && g.items[0].attached === attached) { stopLooking(); g.looked = false; } // the AI was asked about this one
        g.items = g.items.filter((i) => i.attached !== attached);
        if (!g.items.length) queue.splice(queue.indexOf(g), 1);
      }
      draw();
    },
    /** An answer started or ended. */
    busy(on) {
      if (on && looking) { stopLooking(); if (shown) shown.looked = false; }
      draw();
    },
  };
})(typeof window === "object" ? window : globalThis);
