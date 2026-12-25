// What DAJ remembers about each class: a few short notes from your chats, such as "Finished lab 3" or "Finds Bode plots hard".
// The AI on this computer writes them from your own words only, and DAJ drops every note whose words you never typed.
// They stay in data/memory.json. You can read, change and delete them, and they're never sent to an online AI (see wireFor in public/app.js).
"use strict";
const fsp = require("fs/promises");
const { saveJson } = require("./save");

const MAX_NOTES = 12; // per class: your own notes stay, DAJ's oldest ones make room
const MAX_OWN = 30;
const MAX_LENGTH = 200;
const MAX_SAID = 6000; // characters: the newest part of a long chat

// Requests and small talk land in the last one, and DAJ drops them. Without it, a small AI files them as notes.
const ABOUT = ["finished work", "hard for them", "clear to them", "their project", "how to explain things", "something else"];
const REQUEST = {
  schema: {
    type: "object", additionalProperties: false, required: ["notes"],
    // The quote comes first, so the AI looks for proof before it writes the note.
    properties: { notes: { type: "array", maxItems: 4, items: { type: "object", additionalProperties: false, required: ["quote", "about", "note"], properties: { quote: { type: "string" }, about: { enum: ABOUT }, note: { type: "string" } } } } },
  },
  system: "You keep short notes about a student for their study helper. List what the student's own words show about the student: "
    + "work they say they finished, a topic they say is hard for them or clear to them now, what their project or lab is about, and how they want things explained. "
    + "A question by itself shows nothing: then the list is empty. Never note facts from the subject, dates, guesses, grades or anything about their health. "
    + "\"quote\": the student's words that show it, copied exactly. \"about\": \"something else\" for anything they only ask for. \"note\": at most 10 words, without \"the student\". Answer as JSON.",
  // Small AIs follow examples better than rules. A note from an example can't slip through, because its quote isn't in the chat.
  examples: [
    ["done with hw 2!! but KVL loops confuse me, what is a mesh current", [["done with hw 2", 0, "Finished homework 2"], ["KVL loops confuse me", 1, "Finds KVL loops hard"], ["what is a mesh current", 5, "Asks about mesh currents"]]],
    ["what is a mesh current", []],
    ["we're building a line follower robot for class. use bullet points pls, walls of text are too much for me. which motor driver?", [["we're building a line follower robot", 3, "Class project: a line follower robot"], ["use bullet points pls", 4, "Wants bullet points, not long text"], ["which motor driver", 5, "Asks for a motor driver"]]],
    ["make me a quiz on chapter 2, explain it like I'm new", [["make me a quiz on chapter 2", 5, "Asks for a quiz"]]],
    ["when is the quiz and what's on it?", []],
  ],
};

// The AI is told not to note anything about health, but a small one still does. You can write it down yourself.
const HEALTH = /\b(adhd|autis\w*|dyslexi\w*|dyscalculi\w*|anxi\w*|depress\w*|ocd|ptsd|medic\w*|diagnos\w*|disab\w*|disorder|therap\w*|illness|sick)\b/i;
const plain = (s) => String(s || "").toLowerCase().replace(/[^\p{L}\p{N}]+/gu, " ").trim();
/** Two notes about the same thing: the shorter one's words are nearly all in the other one. */
function alike(a, b) {
  const [x, y] = [a, b].map((s) => new Set(plain(s).split(" "))).sort((p, q) => p.size - q.size);
  return [...x].filter((w) => y.has(w)).length / x.size >= 0.75;
}
/** The notes in the AI's answer whose quote the student really typed. One word proves nothing, so a quote needs two. */
function notesFrom(raw, said) {
  let notes;
  try { notes = JSON.parse(String(raw).replace(/^[^{]*|[^}]*$/g, "")).notes; } catch { return []; }
  const typed = ` ${plain(said)} `;
  return (Array.isArray(notes) ? notes : [])
    .filter((n) => n?.about !== ABOUT.at(-1) && plain(n?.quote).includes(" ") && typed.includes(` ${plain(n.quote)} `))
    .map((n) => String(n.note || "").replace(/\s+/g, " ").trim().replace(/\.$/, "").slice(0, MAX_LENGTH))
    .map((n) => (HEALTH.test(n) ? n.replace(/,? (due to|because of|because|since) .*$/i, "") : n)).filter((n) => n && !HEALTH.test(n));
}

/**
 * @param {string} file where the notes are kept
 * @param {(request, model: string, options) => Promise<string>} ask asks the AI on this computer
 * @param {number} wait how long a chat has to be quiet first. Short, so the AI is still loaded from the last answer
 */
function createMemory({ file, ask, wait = 60000 }) {
  const pending = new Map(); // chats with something new, by id
  let timer = null;
  let running = null;
  let abort = null;
  let kept = null;
  const load = () => (kept ||= fsp.readFile(file, "utf8").then(JSON.parse).catch(() => ({})).then((d) => ({ on: d.on !== false, classes: new Map(Object.entries(d.classes || {})), read: new Map(Object.entries(d.read || {})) })));
  const store = (d) => saveJson(file, () => ({ on: d.on, classes: Object.fromEntries(d.classes), read: Object.fromEntries(d.read) }));

  // `study` marks a request DAJ typed itself, such as "Make a study guide".
  const typedIn = (chat) => chat.messages.filter((m) => m.role === "user" && !m.study).map((m) => String(m.content || ""));
  /** What you type while DAJ keeps no notes stays unread, also once it's on again. */
  async function skip(chat) {
    const d = await load();
    if (d.on) return;
    d.read.set(chat.id, typedIn(chat).length);
    await store(d);
  }

  async function note(chat) {
    const d = await load();
    const typed = typedIn(chat);
    const said = typed.slice(d.read.get(chat.id) || 0).join("\n\n").slice(-MAX_SAID);
    if (d.on && said.trim()) {
      const known = (d.classes.get(chat.course) || []).map((n) => `- ${n.text}`).join("\n");
      const model = chat.messages.flatMap((m) => m.answers || []).findLast((a) => a.state === "done" && !String(a.model).startsWith("online:"))?.model || "";
      const typedBy = (words) => ({ role: "user", content: `The student typed:\n<<<\n${words}\n>>>` });
      const messages = [{ role: "system", content: REQUEST.system + (known && `\nAlready noted, so don't repeat:\n${known}`) },
        ...REQUEST.examples.flatMap(([words, notes]) => [typedBy(words), { role: "assistant", content: JSON.stringify({ notes: notes.map(([quote, about, note]) => ({ quote, about: ABOUT[about], note })) }) }]), typedBy(said)];
      const found = notesFrom(await ask({ messages, schema: REQUEST.schema }, model, { signal: abort.signal, timeoutMs: 60000 }), said);
      if (!d.on || !pending.has(chat.id)) return; // turned off or deleted meanwhile
      const list = d.classes.get(chat.course) || [];
      for (const text of found) {
        const same = list.findIndex((n) => alike(n.text, text));
        if (same >= 0 && !list[same].chat) continue; // you wrote it better
        if (same >= 0) list.splice(same, 1);
        list.push({ text, at: Date.now(), chat: chat.id });
      }
      for (let old; list.length > MAX_NOTES && (old = list.findIndex((n) => n.chat)) >= 0;) list.splice(old, 1);
      d.classes.set(chat.course, list);
      d.read.set(chat.id, typed.length);
      await store(d);
    }
    if (pending.get(chat.id) === chat) pending.delete(chat.id);
  }
  function run() {
    return running ||= (async () => {
      abort = new AbortController();
      for (const chat of [...pending.values()]) {
        try { await note(chat); } catch { if (abort.signal.aborted) return; pending.delete(chat.id); } // no AI running: tried again when this chat goes on
      }
    })().finally(() => { running = null; });
  }

  return {
    /** A chat was saved. DAJ reads it once nothing has happened for a while. */
    after(chat) {
      if (chat?.id && chat.course && Array.isArray(chat.messages)) { pending.set(chat.id, chat); skip(chat).catch(() => {}); }
      clearTimeout(timer);
      if (pending.size) (timer = setTimeout(run, wait)).unref();
    },
    /** A new question comes first. */
    stop() { clearTimeout(timer); abort?.abort(); },
    /** Finish what's waiting right now. */
    async idle() { clearTimeout(timer); await running; await run(); },
    async view(code) { const d = await load(); return { on: d.on, notes: (d.classes.get(code) || []).map(({ text, at }) => ({ text, at })) }; },
    /** The notes as you edited them, one per line, and whether DAJ keeps notes at all. */
    async save(code, { text, on }) {
      const d = await load();
      if (typeof on === "boolean") d.on = on;
      if (typeof text === "string") {
        const old = new Map((d.classes.get(code) || []).map((n) => [n.text, n]));
        const lines = new Set(text.split("\n").map((l) => l.replace(/^\s*[-•*]\s+/, "").trim().slice(0, MAX_LENGTH)).filter(Boolean));
        d.classes.set(code, [...lines].slice(0, MAX_OWN).map((l) => old.get(l) || { text: l, at: Date.now() }));
      }
      await store(d);
      return this.view(code);
    },
    /** The notes for the AI: "- Dec 23: Finished lab 3". */
    async forChat(code) {
      const { on, notes } = await this.view(code);
      return on ? notes.map((n) => `- ${new Date(n.at).toLocaleDateString("en-US", { month: "short", day: "numeric" })}: ${n.text}`).join("\n") : "";
    },
    /** A chat was deleted, so what DAJ noted from it goes too. */
    async forget(chatId) {
      const d = await load();
      pending.delete(chatId);
      for (const [code, list] of d.classes) d.classes.set(code, list.filter((n) => n.chat !== chatId));
      if (d.read.delete(chatId)) await store(d);
    },
  };
}

module.exports = { createMemory, notesFrom };
