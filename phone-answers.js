// Answers the questions you ask on your phone (Settings, then Phone) like any class chat: with your class files and the AI on this computer,
// never an online one. It also reads the pages you scan there, so class chats find what's on them.
// DAJ's page doesn't have to be open for it. On a home server nobody has it open, and with DAJ open on two devices a question would get two answers.
"use strict";

const crypto = require("crypto");
const { chooseModel } = require("./public/auto-model");
const { wireFor, isEngineering } = require("./public/wire");
const { toHtml } = require("./public/markdown");
const katex = require("./vendor/katex/katex.min.js");

const MINUTE = 60000;
const GOES_ON = 180 * MINUTE; // a question within 3 hours goes on in the same chat
const JUST_NOW = 15 * MINUTE; // pages scanned this shortly before a question go along with it: "what's on the page I just scanned" has no word that a search in the class files could find
const LONGEST = 20 * MINUTE; // an answer that takes longer than this is stopped. A server without a graphics card needs a few minutes
const PAGES = 60; // the same line as in scans.js
const BIG = 50 * 1024 * 1024; // from here on reader.js knows a file by another fingerprint. DAJ's page reads those
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
const jpegUrl = (bytes) => `data:image/jpeg;base64,${bytes.toString("base64")}`;

/** The pictures in a PDF that DAJ's phone page made (phone/public/scan.js), one for each page. Any other PDF gives none: DAJ's page draws those. */
function pagesIn(pdf) {
  const text = pdf.toString("latin1");
  const count = Number(/\/Type \/Pages \/Count (\d+) /.exec(text)?.[1] || 0), out = [];
  const picture = /\/Subtype \/Image \/Width \d+ \/Height \d+ \/ColorSpace \/\w+ \/BitsPerComponent 8 \/Filter \/DCTDecode \/Length (\d+) >>\nstream\n/g;
  for (let m; (m = picture.exec(text)); picture.lastIndex += Number(m[1])) out.push(pdf.subarray(picture.lastIndex, picture.lastIndex + Number(m[1])));
  return out.length === count && out.every((j) => j[0] === 0xff && j[1] === 0xd8) ? out : [];
}

/**
 * pickup: the way to the phone box (pickup.js). status, vision: which models there are, and which one can look at pictures.
 * context(query, course): the class files that fit. chat(request, onText, signal): the whole answer, with onText called as it grows.
 * extract(bytes, name), readPage(page, model, signal): the text of a file, and of one scanned page. load, save: a chat by its id.
 * busy(): somebody is chatting on DAJ's page right now. pace: how long the waits are, for the tests.
 */
function createPhoneAnswers({ pickup, status, vision, context, chat, extract, readPage, load, save, busy = () => false, pace = 1, now = Date.now }) {
  const nap = (ms) => new Promise((go) => { setTimeout(go, ms * pace).unref?.(); });
  const soon = (work, ms) => Promise.race([work, nap(ms)]);
  const threads = new Map(); // "phone class" -> { id, at }: the chat that a follow-up question goes on in
  const byPage = new Set(); // scans that only DAJ's page can draw, such as a PDF from another app
  const tries = new Map();
  const answered = { count: 0, chat: "" };
  let on = false, asking = false, background = new AbortController();

  // ---------- pages scanned on the phone ----------
  /** Copies out the writing on a new scan, page by page, so it's read only once. True when it's done. */
  async function read(id, name, signal) {
    const pdf = await pickup.picture(id).catch((e) => { if (e.status !== 404) throw e; return null; }); // 404: the box dropped it long ago
    if (pdf && (pdf.length > BIG || !(await extract(pdf, name).then((r) => !r.left, (e) => !e.scanned)))) { // else its text is there already, or the file is damaged
      const pages = pdf.length > BIG ? [] : pagesIn(pdf).slice(0, PAGES);
      if (!pages.length) { byPage.add(id); return false; }
      const { model } = await vision();
      if (!model) return false; // tried again later, when there is one
      const hash = crypto.createHash("sha256").update(pdf).digest("hex"), total = pagesIn(pdf).length;
      let away = null;
      for (const [i, jpeg] of pages.entries()) {
        if (signal?.aborted) return false;
        await readPage({ hash, page: i + 1, pages: total, image: jpegUrl(jpeg) }, model, signal).catch((e) => { away = e; }); // one page that can't be read doesn't stop the others
      }
      if (signal?.aborted) return false;
      const n = (tries.get(id) || 0) + 1;
      if (away && n < 3) { tries.set(id, n); return false; }
    }
    tries.delete(id);
    await pickup.read(id);
    return true;
  }
  async function readOn() {
    while (on) {
      const { connected, unread = [] } = await pickup.view().catch(() => ({}));
      for (const { id, name } of connected ? unread.filter((s) => !byPage.has(s.id)).reverse() : []) { // the newest first
        for (let calm = 0; on && calm < 15; calm = busy() || asking ? 0 : calm + 1) await nap(1000); // when nobody is chatting
        if (!on) return;
        background = new AbortController();
        await read(id, name, background.signal).catch(() => {});
      }
      await nap(15000);
    }
  }

  // ---------- questions ----------
  async function chatFor(q) {
    const spot = `${q.phone || ""} ${q.course}`, t = threads.get(spot);
    const old = t && q.at - t.at < GOES_ON ? await load(t.id).catch(() => null) : null;
    const it = old || { id: crypto.randomUUID(), title: `Phone: ${q.text.slice(0, 50)}`, named: true, course: q.course, createdAt: q.at, updatedAt: q.at, messages: [] };
    threads.set(spot, { id: it.id, at: q.at });
    return it;
  }
  /** What was scanned for the class just before the question, read and ready to go along with it. */
  async function pagesFor(q, chat) {
    const { recent = [] } = await pickup.view(), had = chat.messages.flatMap((m) => m.files || []).map((f) => f.name), files = [];
    for (const { id, name } of recent.filter((s) => s.course === q.course && s.sentAt <= q.at && q.at - s.sentAt < JUST_NOW && !had.includes(s.name)).slice(-3)) {
      await soon(read(id, name).catch(() => {}), LONGEST / 2); // the question is worth nothing without them
      const r = await pickup.picture(id).then((pdf) => extract(pdf, name)).catch(() => null);
      files.push({ name, text: r?.text || "[A page scanned on the phone. DAJ couldn't read the writing on it. Say so, and suggest a brighter, closer photo.]", truncated: !!r?.truncated, totalChars: r?.totalChars || 0 });
    }
    return files;
  }

  async function answer(q) {
    await pickup.answer(q.id, { html: "" }); // the phone can say that DAJ is at it: an engineering question gets a minute of thinking first
    await soon(pickup.collect().catch(() => {}), 2.5 * MINUTE); // the page you scanned a moment ago belongs to the answer. A long recording on a slow connection doesn't hold it up for ever
    let ai = await status();
    for (let n = 0; !ai.ok && n < 7; n++) { await nap(10000); ai = await status(); } // right after the computer starts, Ollama or LM Studio can still be on its way
    if (!ai.ok || !ai.models.length) throw new Error(`No AI is running in DAJ yet. ${ai.detail || "Open DAJ and pick one."}`);

    const files = q.picture ? [{ name: "photo.jpg", text: "", image: jpegUrl(await pickup.picture(q.picture)), truncated: false, totalChars: 0 }] : [];
    const talk = await chatFor(q);
    files.push(...await pagesFor(q, talk));
    const user = { id: crypto.randomUUID(), role: "user", content: q.text, files, createdAt: q.at };
    const history = [...talk.messages, user];
    if (q.course) {
      const before = history.filter((m) => m.role === "user").slice(-2, -1).map((m) => m.content);
      const r = await context([q.text, ...before].join("\n"), q.course).catch(() => null);
      if (r && (r.total || r.dueDates || r.memory)) user.context = { course: q.course, classes: r.classes, files: r.files, list: r.list, total: r.total, dueDates: r.dueDates || "", memory: r.memory || "" };
    }
    const seeing = q.picture ? (await vision()).model : "";
    const { model, note } = chooseModel({ text: q.text, pictures: files.filter((f) => f.image).length, fileChars: files.reduce((n, f) => n + f.text.length, 0), classFiles: !!q.course, installed: ai.models, visionModel: seeing, fallback: ai.model, fixed: ai.fixed });
    if (!model) throw new Error("No AI is running in DAJ yet. Open DAJ and pick one.");

    // The answer goes to the phone as it grows. One piece at a time, so an older one never comes after a newer one.
    const html = (text) => toHtml(text, { math: true, mathml: true, katex });
    let last = 0, sending = null;
    const grows = (text) => {
      if (sending || now() - last < 900) return;
      last = now();
      sending = pickup.answer(q.id, { html: html(text) }).catch(() => {}).finally(() => { sending = null; });
    };
    const content = await chat({ model, messages: wireFor(model, history), think: isEngineering(history) }, grows, AbortSignal.timeout(LONGEST));
    await sending;
    if (!content.trim()) throw new Error("The AI gave an empty answer. Ask again.");
    const it = { id: crypto.randomUUID(), role: "assistant", council: false, answers: [{ model, auto: note, content, state: "done", error: null }], comparison: null, createdAt: now() };
    const newest = talk.messages.length ? await load(talk.id).catch(() => talk) : talk; // somebody may have gone on in it on DAJ's page meanwhile
    await save({ ...newest, updatedAt: now(), messages: [...newest.messages, user, it] });
    Object.assign(answered, { count: answered.count + 1, chat: talk.id });
    await send(q, html(content));
  }
  /** The finished answer. It took a while to make, so a short break in the connection doesn't throw it away. */
  async function send(q, html) {
    for (let n = 1; ; n++) try { return await pickup.answer(q.id, { html, done: true }); } catch (e) { if (n === 5 || e.status === 404) throw e; await nap(5000); }
  }
  async function answerOn() {
    while (on) {
      if (!(await pickup.view().catch(() => ({}))).connected) { await nap(3000); continue; }
      try {
        const { questions } = await pickup.questions(); // waits up to 25 seconds for one
        for (const q of questions) {
          asking = true;
          background.abort(); // a page that was being read in a quiet moment: its turn comes again
          for (let n = 0; busy() && n < 900; n++) await nap(700); // a chat on DAJ's page goes first
          await answer(q).catch((e) => send(q, `<p>${esc(e.message)}</p>`));
        }
      } catch { await nap(15000); } finally { asking = false; } // the box is out of reach
    }
  }

  return {
    start() { if (!on) { on = true; answerOn(); readOn(); } },
    stop() { on = false; background.abort(); },
    /** For DAJ's page: when a chat from the phone is new, and which scans it has to draw itself. */
    view: () => ({ answered: { ...answered }, byPage: [...byPage] }),
    /** DAJ's page has read this one. */
    drawn: (id) => byPage.delete(id),
    read, answer,
  };
}

module.exports = { createPhoneAnswers, pagesIn };
