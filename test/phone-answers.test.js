// Questions and scans from the phone, answered and read without DAJ's page being open. A real phone box, a pretend AI, temporary folders only.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const http = require("http");
const crypto = require("crypto");
const o = require("../organizer");
const { createBox } = require("../phone/box");
const { makePdf } = require("../phone/public/scan");
const { createPickup } = require("../pickup");
const { createScans } = require("../scans");
const { createPhoneAnswers, pagesIn } = require("../phone-answers");
const reader = require("../reader");

const jpeg = fs.readFileSync(path.join(__dirname, "sample-photos", "notes.jpg"));
const id = () => crypto.randomBytes(16).toString("hex");
const until = async (test, why, ms = 8000) => { const end = Date.now() + ms; while (!(await test())) { if (Date.now() > end) assert.fail(why); await new Promise((r) => setTimeout(r, 15)); } };

/** say(request): what the pretend AI answers, in pieces. seePage(n): what it reads on a page. */
async function setup(t, { say = () => ["It is ", "$V = IR$."], seePage = async () => "KVL: the sum of all voltages is zero", models = ["qwen3.5:4b"], seeing = "qwen3.5:4b" } = {}) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "daj-answers-")));
  t.after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }));
  for (const d of ["Inbox", "data", "chats"]) fs.mkdirSync(path.join(root, d));
  const settings = o.normalizeConfig({ inbox: path.join(root, "Inbox"), destination: path.join(root, "DAJ"), semester: "Spring Semester - 2027", classes: [{ code: "EEE-302", name: "Electronics" }, { code: "STG-350", name: "Statistics" }] });
  const pickup = createPickup({ file: path.join(root, "data", "phone.json"), workDir: path.join(root, "data", "phone"), getConfig: async () => settings, every: 0 });
  const dajHash = /BOX_DAJ_KEY_SHA256: "([0-9a-f]{64})"/.exec((await pickup.app()).yaml)[1];
  const box = createBox({ dir: path.join(root, "box"), dajHash, freeBytes: async () => 50e9 });
  const server = http.createServer(box.handle);
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  await pickup.connect({ url: `http://127.0.0.1:${server.address().port}` });
  const scans = createScans({ dir: path.join(root, "data", "scans") });
  reader.useScans(scans);
  const seen = { requests: [], pages: [], queries: [], busy: false };
  const file = (c) => path.join(root, "chats", `${c}.json`);
  const answers = createPhoneAnswers({
    pickup, pace: 0.001, busy: () => seen.busy,
    status: async () => ({ ok: models.length > 0, models, model: models[0], detail: "Your server gets its AI by itself." }),
    vision: async () => ({ model: seeing }),
    context: async (query, course) => { seen.queries.push(query); return { classes: [course], files: [{ name: "Ohm.pdf", path: "Week 1/Ohm.pdf", place: "organized", text: "V = IR" }], list: ["Ohm.pdf"], total: 1, dueDates: "", memory: "" }; },
    chat: async (request, onText, signal) => { seen.requests.push(request); let text = ""; for (const piece of await say(request, signal)) { onText(text += piece); await new Promise((r) => setTimeout(r, 5)); } return text; },
    extract: (bytes, name) => reader.extractText(bytes, name, { maxChars: 60000 }),
    readPage: (page, model, signal) => scans.read(page, model, async () => { seen.pages.push(page.page); return seePage(page.page, signal); }),
    load: async (c) => JSON.parse(fs.readFileSync(file(c), "utf8")),
    save: async (c) => fs.writeFileSync(file(c.id), JSON.stringify(c)),
  });
  t.after(() => { answers.stop(); pickup.stop(); server.close(); server.closeAllConnections(); });
  const ask = (text, extra = {}) => { const q = { id: id(), text, course: "EEE-302", ...extra }; box.ask(q, "phone-1"); return q.id; };
  const mine = (q) => box.answers("phone-1").questions.find((x) => x.id === q);
  const scan = async (bytes, course = "EEE-302") => { const up = await box.create({ id: id(), kind: "scan", course, name: "scan.pdf", label: "notes", takenAt: "2027-01-06T10:20", size: bytes.length }, "phone-1"); await box.append(up.id, 0, Buffer.from(bytes), "phone-1"); await box.done(up.id, {}, "phone-1"); return up.id; };
  const chats = () => fs.readdirSync(path.join(root, "chats")).map((f) => JSON.parse(fs.readFileSync(path.join(root, "chats", f), "utf8")));
  return { root, box, pickup, answers, seen, scans, ask, mine, scan, chats };
}

test("a question gets its answer with the class files, without DAJ's page, and is kept as a chat", async (t) => {
  const { answers, ask, mine, chats, seen } = await setup(t);
  answers.start();
  const q = ask("What is Ohm's law?");
  await until(() => mine(q)?.state === "done", "no answer came");
  assert.match(mine(q).html, /<math/, "formulas are ready for the phone");
  const [chat] = chats();
  assert.equal(chat.title, "Phone: What is Ohm's law?");
  assert.equal(chat.course, "EEE-302");
  assert.deepEqual(chat.messages.map((m) => m.role), ["user", "assistant"]);
  assert.equal(chat.messages[1].answers[0].content, "It is $V = IR$.");
  assert.equal(chat.messages[1].answers[0].state, "done");
  const [system, user] = seen.requests[0].messages;
  assert.match(system.content, /You are DAJ/);
  assert.match(user.content, /<<<FILE name="Ohm\.pdf"[\s\S]*V = IR[\s\S]*What is Ohm's law\?$/);
  assert.deepEqual(answers.view().answered, { count: 1, chat: chat.id });
});

test("a second question soon after goes on in the same chat, another class gets its own", async (t) => {
  const { answers, ask, mine, chats, seen } = await setup(t);
  answers.start();
  const one = ask("What is Ohm's law?");
  await until(() => mine(one)?.state === "done", "no first answer");
  const two = ask("And for power?");
  await until(() => mine(two)?.state === "done", "no second answer");
  assert.equal(chats().length, 1);
  assert.equal(chats()[0].messages.length, 4);
  assert.match(seen.queries[1], /And for power\?\nWhat is Ohm's law\?/, "the files are looked up with the question before, too");
  assert.equal(seen.requests[1].messages.length, 4, "the AI sees the talk so far");
  const three = ask("What is a median?", { course: "STG-350" });
  await until(() => mine(three)?.state === "done", "no third answer");
  assert.equal(chats().length, 2);
});

test("what somebody wrote in the chat on DAJ's page meanwhile stays", async (t) => {
  let hold;
  const { root, answers, ask, mine, chats } = await setup(t, { say: (r) => (/slow/.test(r.messages.at(-1).content) ? new Promise((go) => { hold = () => go(["done"]); }) : ["ok"]) });
  answers.start();
  const one = ask("first");
  await until(() => mine(one)?.state === "done", "no first answer");
  const two = ask("slow one");
  await until(() => hold, "the AI wasn't asked");
  const [chat] = chats();
  fs.writeFileSync(path.join(root, "chats", `${chat.id}.json`), JSON.stringify({ ...chat, title: "Renamed", messages: [...chat.messages, { id: "x", role: "user", content: "typed on the page", files: [] }] }));
  hold();
  await until(() => mine(two)?.state === "done", "no second answer");
  assert.equal(chats()[0].title, "Renamed");
  assert.deepEqual(chats()[0].messages.map((m) => m.content || m.answers[0].content), ["first", "ok", "typed on the page", "slow one", "done"]);
});

test("a photo with the question goes to a model that can look at pictures", async (t) => {
  const { box, answers, ask, mine, seen } = await setup(t, { models: ["llama3.2:3b", "qwen3.5:4b"] });
  const up = await box.create({ id: id(), kind: "scan", course: "EEE-302", label: "photo", name: "photo.jpg", takenAt: "2027-01-06T10:20", size: jpeg.length }, "phone-1");
  await box.append(up.id, 0, jpeg, "phone-1"); await box.done(up.id, {}, "phone-1");
  answers.start();
  const q = ask("What is on this photo?", { picture: up.id });
  await until(() => mine(q)?.state === "done", "no answer came");
  assert.equal(seen.requests[0].model, "qwen3.5:4b");
  assert.equal(seen.requests[0].messages.at(-1).content.at(-1).image_url.url, `data:image/jpeg;base64,${jpeg.toString("base64")}`);
});

test("a page scanned just before the question is read first and goes along with it", async (t) => {
  const { box, scan, answers, ask, mine, seen, pickup } = await setup(t, { seePage: async (n) => `Problem ${n}: find R2` });
  const pdf = makePdf([jpeg, jpeg]);
  assert.deepEqual(pagesIn(Buffer.from(pdf)).map((p) => p.equals(jpeg)), [true, true], "the pictures come out of the PDF as they went in");
  const sent = await scan(pdf);
  await scan(makePdf([jpeg]), "STG-350"); // another class: the question doesn't wait for this one
  await new Promise((r) => setTimeout(r, 5)); // the question comes after them
  const q = ask("What does the page I just scanned say?");
  answers.start();
  await until(() => mine(q)?.state === "done", "no answer came");
  assert.match(seen.requests[0].messages.at(-1).content, /Problem 1: find R2[\s\S]*Problem 2: find R2/);
  assert.ok(!(await pickup.view()).unread.some((s) => s.id === sent), "it counts as read");
  await until(async () => !(await pickup.view()).unread.length, "the other scan is read in a quiet moment");
  assert.equal(seen.pages.length, 3, "every page only once");
  assert.ok(box);
});

test("a scan with writing DAJ can't read says so to the AI, and one from another app waits for DAJ's page", async (t) => {
  const { scan, answers, ask, mine, seen, pickup } = await setup(t, { seePage: async () => { throw Object.assign(new Error("The local model didn't answer: timed out"), { status: 502 }); } });
  answers.start();
  await scan(makePdf([jpeg]));
  await new Promise((r) => setTimeout(r, 5));
  const q = ask("What is on the page?");
  await until(() => mine(q)?.state === "done", "no answer came");
  assert.match(seen.requests[0].messages.at(-1).content, /DAJ couldn't read the writing on it/);
  await until(async () => !(await pickup.view()).unread.length, "after three tries DAJ lets it be");

  // the same picture in a PDF that isn't DAJ's: no page to take out, so DAJ's page has to draw it
  const foreign = Buffer.from(Buffer.from(makePdf([jpeg])).toString("latin1").replace("/BitsPerComponent 8 /Filter", "/BitsPerComponent  8 /Filter").replace("/Type /Pages /Count 1 ", "/Type /Pages /Count 1  "), "latin1");
  assert.deepEqual(pagesIn(foreign), []);
  const other = await scan(foreign);
  await pickup.collect();
  await until(() => answers.view().byPage.length, "it's on the list for the page");
  assert.deepEqual(answers.view().byPage, [other]);
  answers.drawn(other);
  assert.deepEqual(answers.view().byPage, []);
});

test("a question stops a page that is being read in the background, and the page gets its turn again", async (t) => {
  let stopped = 0;
  const { scan, answers, ask, mine, pickup, seen } = await setup(t, { seePage: (n, signal) => (stopped ? "Read at last" : new Promise((_, no) => signal.addEventListener("abort", () => { stopped++; no(Object.assign(new Error("stopped"), { status: 502 })); }))) });
  answers.start();
  await scan(makePdf([jpeg]), "STG-350");
  await pickup.collect();
  await until(() => seen.pages.length, "the page wasn't read in the background");
  const q = ask("What is Ohm's law?");
  await until(() => mine(q)?.state === "done", "no answer came");
  assert.equal(stopped, 1);
  await until(async () => !(await pickup.view()).unread.length, "the page is read later");
});

test("a chat on DAJ's page goes first", async (t) => {
  const { answers, ask, mine, seen } = await setup(t);
  seen.busy = true;
  answers.start();
  const q = ask("What is Ohm's law?");
  await new Promise((r) => setTimeout(r, 120));
  assert.equal(seen.requests.length, 0);
  seen.busy = false;
  await until(() => mine(q)?.state === "done", "no answer came");
});

test("without an AI, or with one that says nothing, the phone gets plain words", async (t) => {
  const none = await setup(t, { models: [] });
  none.answers.start();
  const a = none.ask("Hello?");
  await until(() => none.mine(a)?.state === "done", "no word came");
  assert.match(none.mine(a).html, /No AI is running in DAJ yet\. Your server gets its AI by itself\./);
  assert.deepEqual(none.chats(), [], "nothing to keep");
  const quiet = await setup(t, { say: () => ["  "] });
  quiet.answers.start();
  const b = quiet.ask("<img src=x onerror=alert(1)>");
  await until(() => quiet.mine(b)?.state === "done", "no word came");
  assert.match(quiet.mine(b).html, /gave an empty answer/);
});

test("the AI's words never become live HTML on the phone", async (t) => {
  const { answers, ask, mine } = await setup(t, { say: () => ['<script>alert(1)</script> <img src=x onerror=alert(1)> [x](javascript:alert(1)) $\\href{javascript:alert(1)}{x}$'] });
  answers.start();
  const q = ask("Hi");
  await until(() => mine(q)?.state === "done", "no answer came");
  assert.ok(!/<script|<img|href="javascript|onerror=[^&]*>/i.test(mine(q).html.replace(/&lt;[\s\S]*?&gt;/g, "")), mine(q).html);
});

test("pieces of an answer never arrive after the finished one", async (t) => {
  const { box, pickup } = await setup(t);
  const q = id();
  box.ask({ id: q, text: "x" }, "phone-1");
  await pickup.answer(q, { html: "whole", done: true });
  await pickup.answer(q, { html: "half" });
  assert.deepEqual((({ html, state }) => ({ html, state }))(box.answers("phone-1").questions[0]), { html: "whole", state: "done" });
});

test("a scanned homework page counts for how DAJ answers, so 'solve number 2' about a circuit gets its thinking", () => {
  const { isEngineering, wireFor } = require("../public/wire");
  const sheet = "EEE-302 HW 1 Problem 2\nVoltage divider bias, NPN\nR1 = 47 kΩ, R2 = 10 kΩ\na) find VB";
  const asks = (content, text) => [{ role: "user", content, files: [{ name: "Notes.pdf", text }] }];
  assert.equal(isEngineering(asks("solve number 2", sheet)), true);
  assert.match(wireFor("m", asks("solve number 2", sheet))[0].content, /This is engineering work/);
  assert.equal(isEngineering(asks("when is this due?", sheet)), false, "a date needs no thinking");
  assert.equal(isEngineering(asks("make this sound better", "Justice is a virtue.")), false);
  assert.equal(isEngineering(asks("sum this up", `${sheet}${" and more".repeat(1000)}`)), false, "a whole chapter says nothing about the question");
});
