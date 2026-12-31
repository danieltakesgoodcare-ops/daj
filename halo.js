// Reads your due dates from Halo (a school learning site) inside the DAJ app.
// You sign in to Halo yourself in a DAJ window, on Halo's own sign-in page. DAJ never sees or keeps your password;
// Halo's sign-in stays in a separate part of DAJ's window data, the same way a browser remembers it.
// DAJ then opens Halo's "Calendar (All Classes)" page out of sight and reads it like you would: it opens each item to see its
// exact due date and closes it again. It never submits, posts, or changes anything in Halo.
"use strict";

const HALO = "https://halo.gcu.edu";
const CALENDAR = `${HALO}/?tab=calendar`;
const PARTITION = "persist:halo";
const WEEKS = 6; // this week and the next five; the rest of the semester is read once a day, see calendar.js

/**
 * Runs inside Halo's calendar page. Returns { signedIn, now, items: [{ id, label, course, title, start, due, status }] }.
 * skip: start this many weeks from now. Kept as a plain function so it can be sent to the page as text, and tested with a pretend page.
 */
async function readCalendarPage(weeks, skip = 0) {
  const wait = (ms) => new Promise((r) => setTimeout(r, ms));
  const until = async (test, ms = 15000) => { for (let t = 0; t < ms; t += 250) { const v = test(); if (v) return v; await wait(250); } return null; };
  const ITEM = '[data-testid^="dashboard_calendar_assessment="]';
  const field = (root, id) => (root.querySelector(`[data-testid="${id}"]`)?.innerText || "").trim();
  const grid = await until(() => document.querySelector('button[aria-label="Go to next week"]') && document.querySelector('[data-testid="close_assessment_popover"], ' + ITEM + ', main'), 20000);
  if (!grid || !location.hostname.endsWith("halo.gcu.edu") || !document.querySelector('button[aria-label="Go to next week"]')) return { signedIn: false, items: [] };
  const now = (/GCU Time\s*\n?\s*([^\n]+)/.exec(document.querySelector("main")?.innerText || "") || [])[1] || "";
  const items = new Map();
  const open = (el) => {
    const r = el.getBoundingClientRect();
    const at = { bubbles: true, cancelable: true, clientX: r.x + 4, clientY: r.y + 4, pointerType: "mouse", view: window };
    for (const t of ["pointerover", "pointerenter", "mouseover", "mouseenter", "pointerdown", "mousedown", "pointerup", "mouseup", "click"]) el.dispatchEvent(t.startsWith("pointer") ? new PointerEvent(t, at) : new MouseEvent(t, at));
  };
  const nextWeek = async () => {
    const first = document.querySelector(ITEM)?.getAttribute("data-testid");
    document.querySelector('button[aria-label="Go to next week"]').click();
    await until(() => document.querySelector(ITEM)?.getAttribute("data-testid") !== first, 4000);
    await wait(600);
  };
  for (let s = 0; s < skip; s++) await nextWeek();
  for (let w = 0; w < weeks; w++) {
    await until(() => document.querySelectorAll(ITEM).length, w ? 6000 : 15000);
    for (const el of [...document.querySelectorAll(ITEM)]) {
      const id = el.getAttribute("data-testid").split("=").slice(1).join("=");
      if (items.has(id)) continue;
      const label = el.innerText.replace(/\s*\n\s*/g, " | ").trim();
      const item = { id, label };
      open(el);
      const due = await until(() => document.querySelector('[data-testid="date_time_data_due_date_time"]'), 3000);
      if (due) {
        const box = due.closest('[class*="AssessmentBarPopover_popoverStaticSection"]') || due.parentElement.parentElement;
        const lines = box.innerText.split("\n").map((s) => s.trim()).filter(Boolean);
        Object.assign(item, { course: lines[0] || "", title: lines[1] || "", start: field(document, "date_time_data_start_date_time"), due: due.innerText.trim(), status: field(document, "status") });
        document.querySelector('[data-testid="close_assessment_popover"]')?.click();
        await until(() => !document.querySelector('[data-testid="date_time_data_due_date_time"]'), 2000);
      }
      items.set(id, item);
    }
    if (w < weeks - 1) await nextWeek();
  }
  return { signedIn: true, now, items: [...items.values()] };
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const pad = (n) => String(n).padStart(2, "0");
/** "Dec 20, 2026, 11:59 PM" in the school's time zone (Arizona). Returns "2026-12-20T23:59", or "" if it isn't a date. */
function haloDate(text) {
  const m = /([A-Za-z]{3})[a-z]*\.?\s+(\d{1,2}),?\s+(\d{4})(?:,?\s+(\d{1,2}):(\d{2})\s*([AP])M)?/i.exec(String(text || ""));
  if (!m) return "";
  const mo = MONTHS.indexOf(m[1].toLowerCase());
  if (mo < 0) return "";
  const day = `${m[3]}-${pad(mo + 1)}-${pad(+m[2])}`;
  if (!m[4]) return day;
  const h = (+m[4] % 12) + (m[6].toUpperCase() === "P" ? 12 : 0);
  return `${day}T${pad(h)}:${m[5]}`;
}

/** Turn what was read from Halo into due dates. Items without a due date, such as weekly participation that's only published, are left out. */
function haloEvents(read) {
  const events = [];
  for (const it of (read && read.items) || []) {
    const date = haloDate(it.due);
    // Halo's details box sometimes shows only the points, such as "0pts", where the name goes. The item's label starts with its name.
    const notName = (s) => !s || /^\(?\d+(?:\.\d+)?\s*pts?\)?$/i.test(s) || /^due\b/i.test(s);
    // Some labels run together with no name at all, such as "0ptsDue in 23 Days(0 pts)ESG-384-M1200A". Take out the
    // points, the "Due in" and the class section; if nothing is left, the item has no name and is left out.
    const fromLabel = String(it.label || "").split("|")[0]
      .replace(/\(?\d+(?:\.\d+)?\s*pts?\)?/gi, " ").replace(/due\s+(?:in\s+\d+\s+days?|today|tomorrow)/gi, " ")
      .replace(/\b[A-Z]{2,4}-\d{3}[A-Z]?-[A-Z0-9]+\b/g, " ").replace(/\s+/g, " ").trim();
    const title = !notName(String(it.title || "").trim()) ? String(it.title).trim() : !notName(fromLabel) ? fromLabel : "";
    if (!date || !title) continue;
    const points = /\((\d+(?:\.\d+)?)\s*pts?\)/i.exec(it.label || "");
    const e = { title: title.slice(0, 160), date, course: String(it.course || "").slice(0, 40) };
    const start = haloDate(it.start);
    if (start && start.slice(0, 10) !== date.slice(0, 10)) e.opens = start;
    if (points) e.points = +points[1];
    if (it.status) e.status = String(it.status).slice(0, 30);
    events.push(e);
  }
  return events;
}

/**
 * Halo windows for the desktop app. `electron` is Electron's module. Only used by main.js.
 * connect() shows Halo so you can sign in; read() reads the calendar out of sight.
 */
function createHalo({ electron, parent }) {
  const { BrowserWindow, session, shell } = electron;
  const halo = () => session.fromPartition(PARTITION);
  const web = { partition: PARTITION, sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: false };
  const safe = (w) => {
    halo().setPermissionRequestHandler((_, __, done) => done(false)); // Halo gets no camera, microphone, or location
    w.webContents.setWindowOpenHandler(({ url }) => { if (url.startsWith("https://")) shell.openExternal(url); return { action: "deny" }; });
  };
  let reading = null;

  /** Show Halo. Resolves when you've signed in and the calendar shows, or when you close the window. */
  function connect() {
    return new Promise((resolve) => {
      const w = new BrowserWindow({ width: 1100, height: 800, parent: parent() || undefined, title: "Sign in to Halo", autoHideMenuBar: true, webPreferences: web });
      safe(w);
      let done = false;
      const finish = (ok) => { if (done) return; done = true; clearInterval(timer); resolve(ok); if (!w.isDestroyed()) w.close(); };
      const timer = setInterval(async () => {
        if (w.isDestroyed()) return finish(false);
        try {
          const ready = await w.webContents.executeJavaScript(`location.hostname.endsWith("halo.gcu.edu") && !!document.querySelector('button[aria-label="Go to next week"]')`);
          if (ready) finish(true);
        } catch { /* still loading */ }
      }, 1500);
      w.on("closed", () => finish(false));
      w.loadURL(CALENDAR);
    });
  }

  /** Read the calendar out of sight. Returns what readCalendarPage returns. One reading at a time; asking for the same weeks again joins it. */
  function read({ weeks = WEEKS, skip = 0 } = {}) {
    const what = `${weeks}|${skip}`;
    if (reading?.what === what) return reading.run;
    const before = reading ? reading.run.catch(() => {}) : Promise.resolve();
    const mine = { what, run: before.then(() => readOnce(weeks, skip)).finally(() => { if (reading === mine) reading = null; }) };
    reading = mine;
    return mine.run;
  }
  async function readOnce(weeks, skip) {
    const w = new BrowserWindow({ show: false, width: 1300, height: 900, webPreferences: { ...web, backgroundThrottling: false } });
    safe(w);
    // Signed out, Halo moves you to its login page (or the school's), sometimes a few seconds after the page loads.
    const signedOut = () => { try { const u = new URL(w.webContents.getURL()); return u.hostname !== "halo.gcu.edu" || /^\/login/i.test(u.pathname); } catch { return true; } };
    const pause = (ms) => new Promise((r) => setTimeout(r, ms));
    try {
      await w.loadURL(CALENDAR).catch(() => {}); // a redirect stops the first load; that's checked below
      for (let t = 0; t < 20 && !signedOut(); t++) {
        const ready = await w.webContents.executeJavaScript(`!!document.querySelector('button[aria-label="Go to next week"]')`).catch(() => false);
        if (ready) break;
        await pause(1000);
      }
      if (signedOut()) return { signedIn: false, items: [] };
      const result = await Promise.race([
        w.webContents.executeJavaScript(`(${readCalendarPage.toString()})(${Number(weeks)}, ${Number(skip)})`, true),
        new Promise((_, no) => setTimeout(() => no(new Error("Halo took too long to answer.")), skip ? 300000 : 180000)),
      ]).catch((e) => { if (signedOut()) return { signedIn: false, items: [] }; throw e; });
      return result;
    } finally {
      if (!w.isDestroyed()) w.destroy();
    }
  }

  /** Forget Halo's sign-in. */
  async function disconnect() {
    await halo().clearStorageData();
  }

  return { connect, read, disconnect };
}

module.exports = { createHalo, readCalendarPage, haloEvents, haloDate, CALENDAR, WEEKS };
