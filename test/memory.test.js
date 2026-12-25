const test = require("node:test");
const assert = require("node:assert");
const fs = require("fs");
const http = require("http");
const os = require("os");
const path = require("path");
const { createMemory, notesFrom } = require("../memory");

const dir = () => fs.mkdtempSync(path.join(os.tmpdir(), "daj-memory-"));
const chat = (id, course, ...said) => ({ id, course, messages: said.flatMap((content) => [{ role: "user", content }, { role: "assistant", answers: [{ model: "small", state: "done", content: "Sure." }] }]) });
/** A memory whose "AI" gives these answers, one after the other. `asked` collects what it was asked. */
function withAi(...answers) {
  const asked = [];
  const file = path.join(dir(), "memory.json");
  const make = () => createMemory({ file, wait: 5, ask: async (request, model, options) => { asked.push({ request, model, options }); const a = answers.shift(); if (typeof a === "function") return a(options); return JSON.stringify({ notes: a || [] }); } });
  return { memory: make(), again: make, asked };
}
const said = "I finally finished lab 3. Bode plots still confuse me, mostly the phase part.";
const texts = async (m, code = "EEE-315") => (await m.view(code)).notes.map((n) => n.text);

test("a note is only kept when the student really wrote the words it's based on", () => {
  const raw = JSON.stringify({ notes: [
    { note: "Finished lab 3.", quote: "I finally  finished LAB 3" },
    { note: "Finds the phase part of Bode plots hard", quote: "Bode plots still confuse me" },
    { note: "Has an exam on Friday", quote: "my exam is on Friday" },
    { note: "Likes short answers", quote: "me" },
    { note: "Asks about the phase part", quote: "mostly the phase part", about: "something else" },
  ] });
  assert.deepEqual(notesFrom(raw, said), ["Finished lab 3", "Finds the phase part of Bode plots hard"]);
  assert.deepEqual(notesFrom("not json", said), []);
  assert.deepEqual(notesFrom("", said), []);
});

test("DAJ never writes down a health condition by itself", () => {
  const typed = "keep it short, I have ADHD and long text loses me. my anxiety is bad before exams";
  assert.deepEqual(notesFrom(JSON.stringify({ notes: [{ note: "Wants short answers due to ADHD", quote: "keep it short" }, { note: "Has anxiety before exams", quote: "my anxiety is bad" }, { note: "Wants answers short (ADHD)", quote: "keep it short" }] }), typed), ["Wants short answers"]);
});

test("after a class chat goes quiet, DAJ notes what the student said and has it for the next chat", async () => {
  const { memory, again, asked } = withAi([{ note: "Finished lab 3", quote: "finished lab 3" }]);
  memory.after(chat("a", "EEE-315", said));
  await memory.idle();
  assert.deepEqual(await texts(memory), ["Finished lab 3"]);
  assert.equal(asked[0].model, "small");
  assert.ok(!JSON.stringify(asked[0].request).includes("Sure."), "the AI's own answers are no source for notes");
  assert.match(await again().forChat("EEE-315"), /^- \w+ \d+: Finished lab 3$/); // still there after a restart
  assert.equal(await memory.forChat("PHY-121"), "");
});

test("chats without a class, or answered while the memory is off, are left alone", async () => {
  const { memory, asked } = withAi();
  memory.after(chat("a", "", said));
  await memory.save("EEE-315", { on: false });
  memory.after(chat("b", "EEE-315", said));
  await memory.idle();
  assert.equal(asked.length, 0);
  assert.equal((await memory.view("EEE-315")).on, false);
  await memory.save("EEE-315", { text: "My own note" });
  assert.equal(await memory.forChat("EEE-315"), "", "off means the notes aren't used either");
});

test("turning the memory off while the AI writes a note keeps that note out", async () => {
  let memory;
  ({ memory } = withAi(async () => { await memory.save("EEE-315", { on: false }); return JSON.stringify({ notes: [{ note: "Finished lab 3", quote: "finished lab 3" }] }); }));
  memory.after(chat("a", "EEE-315", said));
  await memory.idle();
  assert.deepEqual(await texts(memory), []);
});

test("words typed while the memory is off stay unread, also after it's on again", async () => {
  const { memory, again, asked } = withAi([]);
  await memory.save("EEE-315", { on: false });
  memory.after(chat("a", "EEE-315", said));
  await new Promise((r) => setTimeout(r, 50)); // DAJ is closed and opened again
  const later = again();
  await later.save("EEE-315", { on: true });
  later.after(chat("a", "EEE-315", said, "What is a mesh current?"));
  await later.idle();
  const seen = JSON.stringify(asked.map((a) => a.request.messages.at(-1)));
  assert.ok(seen.includes("What is a mesh current?") && !seen.includes("finished lab 3"), seen);
});

test("the same thing said again replaces the old note, and a chat is not noted twice", async () => {
  const { memory, asked } = withAi([{ note: "Finds Bode plots hard", quote: "Bode plots still confuse me" }], [{ note: "Finds Bode plots very hard", quote: "Bode plots still confuse me" }]);
  memory.after(chat("a", "EEE-315", said));
  await memory.idle();
  memory.after(chat("a", "EEE-315", said)); // saved again, such as after a rename: nothing new was said
  await memory.idle();
  assert.equal(asked.length, 1);
  memory.after(chat("b", "EEE-315", said));
  await memory.idle();
  assert.deepEqual(await texts(memory), ["Finds Bode plots very hard"]);
  assert.match(JSON.stringify(asked[1].request), /Finds Bode plots hard/); // it's told what's already noted
});

test("your own notes stay, DAJ's oldest ones make room", async () => {
  const topics = ["op amps", "filters", "diodes", "transistors", "phasors", "matrices", "Laplace", "Fourier", "noise", "Karnaugh maps", "counters", "registers", "adders", "timers"];
  const { memory } = withAi(...topics.map((t) => [{ note: `Struggles with ${t}`, quote: `${t} is hard` }]));
  await memory.save("EEE-315", { text: "I learn best with pictures" });
  for (const t of topics) { memory.after(chat(t, "EEE-315", `${t} is hard`)); await memory.idle(); }
  const now = await texts(memory);
  assert.equal(now.length, 12);
  assert.equal(now[0], "I learn best with pictures");
  assert.equal(now.at(-1), "Struggles with timers");
  assert.ok(!now.includes("Struggles with op amps"));
});

test("editing keeps, changes, adds and deletes notes; deleting a chat deletes its notes", async () => {
  const { memory } = withAi([{ note: "Finished lab 3", quote: "finished lab 3" }, { note: "Finds Bode plots hard", quote: "Bode plots still confuse me" }]);
  memory.after(chat("a", "EEE-315", said));
  await memory.idle();
  const view = await memory.save("EEE-315", { text: "Finished lab 3\n\n  - Exam on March 4 \nFinished lab 3" });
  assert.deepEqual(view.notes.map((n) => n.text), ["Finished lab 3", "Exam on March 4"]);
  await memory.forget("a");
  assert.deepEqual(await texts(memory), ["Exam on March 4"]);
});

test("a new question comes first: noting stops at once and is done after the next quiet moment", async () => {
  const { memory, asked } = withAi(({ signal }) => new Promise((_, no) => signal.addEventListener("abort", () => no(new Error("stopped")))), [{ note: "Finished lab 3", quote: "finished lab 3" }]);
  memory.after(chat("a", "EEE-315", said));
  while (!asked.length) await new Promise((r) => setTimeout(r, 2));
  memory.stop();
  await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual(await texts(memory), []);
  memory.after(chat("b", "", "hi")); // the answer to the new question was saved
  await memory.idle();
  assert.deepEqual(await texts(memory), ["Finished lab 3"]);
});

test("what DAJ typed for you, such as a study guide request, says nothing about you", async () => {
  const { memory, asked } = withAi([{ note: "Finished lab 3", quote: "finished lab 3" }]);
  const c = chat("a", "EEE-315", "Make a study guide. Give the idea in plain words.", said);
  c.messages[0].study = "guide";
  memory.after(c);
  await memory.idle();
  assert.ok(!JSON.stringify(asked[0].request).includes("study guide"));
  assert.deepEqual(await texts(memory), ["Finished lab 3"]);
});

test("names that JavaScript objects already have are just class codes", async () => {
  const { memory } = withAi();
  assert.deepEqual((await memory.view("constructor")).notes, []);
  await memory.save("__proto__", { text: "x" });
  assert.deepEqual(await texts(memory, "toString"), []);
});

test("the notes go to the AI on this computer and never to an online one", () => {
  const app = fs.readFileSync(path.join(__dirname, "../public/app.js"), "utf8");
  const take = (name) => app.match(new RegExp(`function ${name}\\([\\s\\S]*?\\n}\\n`))[0];
  const wire = new Function("courseLabel", "MAX_LIST_CHARS", `${take("contextWire")}${take("userWireContent")} return userWireContent;`)(String, 1000);
  const question = { content: "What is a Bode plot?", context: { course: "EEE-315", files: [], list: [], total: 0, dueDates: "- lab 4", memory: "- Dec 23: Finished lab 3" } };
  assert.match(wire(question), /Finished lab 3/);
  assert.match(wire(question, true, true), /lab 4[\s\S]*Bode plot/);
  assert.ok(!wire(question, true, true).includes("Finished lab 3"));
  assert.ok(!wire(question, false).includes("Finished lab 3"), "only the newest question carries them");
  const calls = [...app.matchAll(/userWireContent\((?!msg)(.*?)\)[ }]/g)].map((m) => m[1]);
  assert.ok(calls.length >= 2 && calls.every((c) => c.includes("isOnline(model)")), `every request says whether its AI is online: ${calls}`);
});

test("in DAJ itself: a saved chat becomes a note, the next question gets it, and deleting the chat removes it", async (t) => {
  const ai = http.createServer((req, res) => {
    res.setHeader("Content-Type", "application/json");
    if (req.url === "/v1/models") return res.end(JSON.stringify({ data: [{ id: "small" }] }));
    res.end(JSON.stringify({ choices: [{ message: { content: JSON.stringify({ notes: [{ quote: "finished lab 3", about: "finished work", note: "Finished lab 3" }] }) } }] }));
  });
  await new Promise((r) => ai.listen(0, "127.0.0.1", r));
  process.env.DAJ_DATA = dir();
  process.env.DAJ_QUIET_MS = "5";
  const { startServer, stopHelpers } = require("../server");
  const base = `http://127.0.0.1:${await startServer({ port: 0 })}`;
  t.after(() => { ai.close(); stopHelpers(); setTimeout(() => process.exit(), 100).unref(); });
  const call = async (p, method = "GET", body) => (await fetch(base + p, { method, headers: { "Content-Type": "application/json" }, body: body && JSON.stringify(body) })).text();
  await call("/api/settings", "PUT", { serverUrl: `http://127.0.0.1:${ai.address().port}`, model: "small" });
  await call("/api/organizer", "PUT", { classes: [{ code: "EEE-315", name: "Digital Circuits", semester: "Spring 2027" }] });
  await call("/api/conversations/chat-0001", "PUT", chat("chat-0001", "EEE-315", said));
  const notes = async () => JSON.parse(await call("/api/memory?code=EEE-315")).notes.map((n) => n.text);
  for (let i = 0; i < 100 && !(await notes()).length; i++) await new Promise((r) => setTimeout(r, 20));
  assert.deepEqual(await notes(), ["Finished lab 3"]);
  assert.match(await call("/api/course/context", "POST", { course: "EEE-315", query: "bode" }), /"memory":"- \w+ \d+: Finished lab 3"/);
  await call("/api/conversations/chat-0001", "DELETE");
  assert.deepEqual(await notes(), []);
  assert.equal((await fetch(`${base}/api/memory`, { method: "PUT", body: "{}" })).status, 400);
});
