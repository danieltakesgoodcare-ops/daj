// Phone box checks. Temporary folders only; nothing real. Run with: npm test
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const http = require("http");
const crypto = require("crypto");
const { spawnSync } = require("child_process");
const { createBox, nameFor, looksLike, IDLE_LECTURE, KEEP_CONFIRMED } = require("../phone/box");
const { makePdf, jpegSize, cleanPaper, takenAt, stamp } = require("../phone/public/scan");
const { Down } = require("../phone/public/mic-worklet");
const { trueNasApp, FILES } = require("../phone/truenas");
const { Sha256 } = require("../phone/public/sha256");

const DAJ = "daj-key-for-tests-0000001";
const id = () => crypto.randomBytes(16).toString("hex");
const sha = (b) => crypto.createHash("sha256").update(b).digest("hex");
const hasFfmpeg = spawnSync("ffmpeg", ["-version"], { stdio: "ignore" }).status === 0;

async function setup(t, options = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "daj-box-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  let clock = Date.UTC(2027, 0, 13, 21, 30);
  const box = createBox({ dir, dajHash: sha(DAJ), now: () => clock, freeBytes: async () => 50e9, ...options });
  const { key: PHONE } = box.pair({ code: box.openPairing().code, name: "iPhone" });
  const server = http.createServer(box.handle);
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (route, { key = PHONE, method = "GET", body, raw, headers = {} } = {}) => {
    if (route === "/api/uploads") body = { id: id(), ...body };
    const h = { ...headers };
    if (key) h.authorization = `Bearer ${key}`;
    if (body !== undefined && !raw) h["content-type"] = "application/json";
    const r = await fetch(base + route, { method, headers: h, body: raw ?? (body !== undefined ? JSON.stringify(body) : undefined) });
    const text = Buffer.from(await r.arrayBuffer());
    let json = null;
    try { json = JSON.parse(text.toString("utf8")); } catch { /* a file */ }
    return { status: r.status, json, body: text, headers: r.headers };
  };
  return { dir, box, base, call, PHONE, tick: (ms) => { clock += ms; } };
}
const jpeg = fs.readFileSync(path.join(__dirname, "sample-photos", "notes.jpg"));

test("names look like the plan's examples", () => {
  assert.equal(nameFor({ kind: "scan", course: "EEE-302", label: "notes", takenAt: "2027-01-13T14:30", ext: ".pdf" }), "EEE-302 notes 2027-01-13 1430.pdf");
  assert.equal(nameFor({ kind: "lecture", course: "EEE-302", label: "lecture", takenAt: "2027-01-13T10:00", ext: ".m4a" }), "EEE-302 lecture 2027-01-13 1000.m4a");
  assert.equal(nameFor({ kind: "scan", course: "", label: "homework", takenAt: "2027-01-13T10:00", ext: ".pdf" }), "Unsorted homework 2027-01-13 1000.pdf");
});

test("the page is open, everything else needs a key, and the phone can't do what DAJ can", async (t) => {
  const { call, dir } = await setup(t);
  assert.equal((await call("/", { key: "" })).status, 200);
  assert.match((await call("/", { key: "" })).headers.get("content-security-policy"), /default-src 'self'/);
  assert.equal((await call("/icon.png", { key: "" })).body.toString("latin1", 1, 4), "PNG");
  assert.equal((await call("/../phones.json", { key: "" })).status, 404);
  const x = id();
  const all = [["GET", "status"], ["GET", "classes"], ["PUT", "classes"], ["GET", "mine"], ["POST", "uploads"], ["GET", `uploads/${x}`], ["PUT", `uploads/${x}`], ["POST", `uploads/${x}/done`], ["POST", "questions"], ["GET", "questions"], ["GET", "questions/open"], ["POST", `questions/${x}/answer`],
    ["POST", "pair"], ["GET", "phones"], ["DELETE", `phones/${x}`], ["GET", "inbox"], ["GET", `files/${x}`], ["POST", `files/${x}/confirm`]];
  for (const [method, route] of all) for (const key of ["", "wrong-key-xxxxxxxxxxxxx"]) assert.equal((await call(`/api/${route}`, { key, method, body: method === "GET" ? undefined : {} })).status, 401, `${method} ${route} without a key`);
  for (const [method, route] of [["PUT", "classes"], ["GET", "questions/open"], ["POST", `questions/${x}/answer`], ["POST", "pair"], ["GET", "phones"], ["DELETE", `phones/${x}`], ["GET", "inbox"], ["GET", `files/${x}`], ["POST", `files/${x}/confirm`]]) assert.equal((await call(`/api/${route}`, { method, body: method === "GET" ? undefined : {} })).status, 403, `${method} ${route} is only for DAJ`);
  assert.equal((await call("/api/status")).json.role, "phone");
  assert.equal((await call("/api/status", { key: DAJ })).json.role, "daj");
  assert.equal((await call("/api/status", { headers: { "tailscale-funnel-request": "?1" } })).status, 403, "never from the internet");
  const kept = fs.readFileSync(path.join(dir, "phones.json"), "utf8");
  assert.ok(!kept.includes(DAJ) && JSON.parse(kept)[0].print.length === 64, "only fingerprints are kept");
  assert.throws(() => createBox({ dir }), /fingerprint/);
});

test("pairing: a code works on five devices, runs out, and dies after five wrong tries; a phone can be forgotten", async (t) => {
  const { call, tick, PHONE } = await setup(t);
  const open = async (minutes) => (await call("/api/pair", { key: DAJ, method: "POST", body: { minutes } })).json.code;
  const use = (code, name = "Tablet") => call("/api/pair/use", { key: "", method: "POST", body: { code, name } });
  assert.equal((await use("ABCD-2345")).status, 403, "no code is open");
  const code = await open();
  assert.match(code, /^[A-HJKMNP-Z2-9]{4}-[A-HJKMNP-Z2-9]{4}$/);
  const paired = await use(code.toLowerCase().replace("-", " "), "Tab <b>S10</b>");
  assert.equal(paired.json.name, "Tab bS10b");
  assert.equal((await call("/api/mine", { key: paired.json.key })).status, 200);
  const more = await Promise.all([1, 2, 3, 4].map(() => use(code, "iPhone app")));
  assert.equal(new Set(more.map((m) => m.json.key)).size, 4, "the same code on the next devices, each with its own key");
  assert.equal((await use(code)).status, 403, "five are enough");
  const late = await open(5);
  tick(5 * 60000 + 1);
  assert.match((await use(late)).json.error, /run out/);
  const guessed = await open();
  for (let i = 0; i < 5; i++) assert.equal((await use("AAAA-AAAA")).status, 403);
  assert.equal((await use(guessed)).status, 403, "the right code is dead too now");
  const { phones } = (await call("/api/phones", { key: DAJ })).json;
  assert.deepEqual(phones.map((p) => p.name), ["iPhone", "Tab bS10b", ...Array(4).fill("iPhone app")]);
  assert.ok(phones.every((p) => !p.print), "DAJ's page doesn't need the fingerprints");
  await call(`/api/phones/${phones[0].id}`, { key: DAJ, method: "DELETE" });
  assert.equal((await call("/api/mine", { key: PHONE })).status, 401);
  assert.equal((await call("/api/mine", { key: paired.json.key })).status, 200, "the other one still works");
});

test("DAJ sends the classes with their times, and a phone only sees its own files", async (t) => {
  const { call, box } = await setup(t);
  await call("/api/classes", { key: DAJ, method: "PUT", body: { classes: [{ code: "EEE-302", name: "Electronics", days: ["Mon", "Funday"], start: "10:00", end: "late" }, { code: "../bad" }] } });
  assert.deepEqual((await call("/api/classes")).json.classes, [{ code: "EEE-302", name: "Electronics", days: ["Mon"], start: "10:00", end: "" }]);
  const body = { id: id(), kind: "scan", course: "EEE-302", takenAt: "2027-01-13T14:30", name: "a.pdf", size: 10 };
  assert.equal((await call("/api/uploads", { method: "POST", body: { ...body, course: "../x" } })).status, 400);
  assert.equal((await call("/api/uploads", { method: "POST", body })).json.received, 0);
  await call(`/api/uploads/${body.id}?offset=0`, { method: "PUT", raw: Buffer.from("%PDF-1") });
  assert.equal((await call("/api/uploads", { method: "POST", body })).json.received, 6, "asked twice, it's the same item, and says how far it got");
  assert.equal((await call("/api/mine")).json.files.length, 1);
  const { key: other } = box.pair({ code: box.openPairing().code, name: "Tablet" });
  assert.equal((await call("/api/mine", { key: other })).json.files.length, 0);
  assert.equal((await call(`/api/uploads/${body.id}`, { key: other })).status, 404);
  assert.equal((await call(`/api/uploads/${body.id}?offset=6`, { key: other, method: "PUT", raw: Buffer.from("x") })).status, 404);
  assert.equal((await call("/api/uploads", { key: other, method: "POST", body })).status, 404);
});

test("a question waits for DAJ, the answer comes back as it grows, and only to the phone that asked", async (t) => {
  const { call, box, tick, dir } = await setup(t);
  const q = { id: id(), course: "EEE-302", text: "What is a diode?" };
  assert.equal((await call("/api/questions", { method: "POST", body: { ...q, text: " " } })).status, 400);
  const early = call("/api/questions/open?wait=20", { key: DAJ }); // DAJ is already waiting for one
  await new Promise((r) => setTimeout(r, 100));
  await call("/api/questions", { method: "POST", body: q });
  await call("/api/questions", { method: "POST", body: q }); // sent twice: still one
  const got = (await early).json.questions;
  assert.deepEqual(got.map((x) => [x.text, x.course, x.state]), [["What is a diode?", "EEE-302", "waiting"]]);
  const { rev } = (await call("/api/questions")).json;
  const next = call(`/api/questions?rev=${rev}&wait=20`);
  await new Promise((r) => setTimeout(r, 100));
  await call(`/api/questions/${q.id}/answer`, { key: DAJ, method: "POST", body: { html: "<p>A one-way" } });
  assert.equal((await next).json.questions[0].state, "answering");
  await call(`/api/questions/${q.id}/answer`, { key: DAJ, method: "POST", body: { html: "<p>A one-way valve.</p>", done: true } });
  assert.equal((await call("/api/questions")).json.questions[0].html, "<p>A one-way valve.</p>");
  assert.equal((await call("/api/questions/open", { key: DAJ })).json.questions.length, 0);
  const { key: other } = box.pair({ code: box.openPairing().code, name: "Tablet" });
  assert.deepEqual((await call("/api/questions", { key: other })).json.questions, []);
  assert.equal(createBox({ dir, dajHash: sha(DAJ) }).answers(got[0].phone).questions.length, 1, "it's still there after a restart");
  tick(KEEP_CONFIRMED + 1000);
  await box.sweep();
  assert.equal((await call("/api/questions")).json.questions.length, 0, "gone 30 days after the answer");
});

test("a phone gets only the questions that changed, also after a restart, and DAJ gets only open ones", async (t) => {
  const { call, dir } = await setup(t);
  const [a, b] = [id(), id()];
  for (const q of [a, b]) await call("/api/questions", { method: "POST", body: { id: q, text: "Why?" } });
  const [{ phone }] = (await call("/api/questions/open", { key: DAJ })).json.questions;
  const all = (await call("/api/questions")).json;
  assert.equal(all.questions.length, 2);
  await call(`/api/questions/${b}/answer`, { key: DAJ, method: "POST", body: { html: "<p>Because" } });
  const news = (await call(`/api/questions?rev=${all.rev}`)).json;
  assert.deepEqual(news.questions.map((q) => q.id), [b], "the other one didn't change, so it doesn't use your data plan again");
  await call(`/api/questions/${b}/answer`, { key: DAJ, method: "POST", body: { html: "<p>Because.</p>", done: true } });
  const again = createBox({ dir, dajHash: sha(DAJ) });
  assert.deepEqual(again.answers(phone, news.rev).questions.map((q) => q.html), ["<p>Because.</p>"]);
  assert.ok(again.answers(phone).rev > news.rev, "it never counts back");
  assert.deepEqual(Object.keys((await call("/api/questions/open", { key: DAJ })).json), ["questions"]);
});

test("a scan arrives in pieces, can resume, is checked, and waits for DAJ", async (t) => {
  const { call } = await setup(t);
  const pdf = Buffer.from(makePdf([jpeg, jpeg]));
  const up = (await call("/api/uploads", { method: "POST", body: { kind: "scan", course: "EEE-302", label: "notes", takenAt: "2027-01-13T14:30", name: "scan.pdf", size: pdf.length } })).json;
  assert.equal(up.name, "EEE-302 notes 2027-01-13 1430.pdf");
  const half = Math.floor(pdf.length / 2);
  assert.equal((await call(`/api/uploads/${up.id}?offset=0`, { method: "PUT", raw: pdf.subarray(0, half) })).json.received, half);
  assert.equal((await call(`/api/uploads/${up.id}?offset=${half + 10}`, { method: "PUT", raw: pdf.subarray(half) })).status, 409, "a gap is refused");
  assert.equal((await call(`/api/uploads/${up.id}`)).json.received, half, "the phone can ask where to go on");
  assert.equal((await call(`/api/uploads/${up.id}/done`, { method: "POST", body: {} })).status, 409, "not all there yet");
  await call(`/api/uploads/${up.id}?offset=${half}`, { method: "PUT", raw: pdf.subarray(half) });
  await call(`/api/uploads/${up.id}?offset=${half}`, { method: "PUT", raw: pdf.subarray(half) }); // sent twice: harmless
  assert.equal((await call(`/api/uploads/${up.id}?offset=${pdf.length}`, { method: "PUT", raw: Buffer.from("x") })).status, 413, "no more than the size");
  assert.equal((await call(`/api/uploads/${up.id}/done`, { method: "POST", body: { sha256: "0".repeat(64) } })).status, 422);
  const done = await call(`/api/uploads/${up.id}/done`, { method: "POST", body: { sha256: sha(pdf) } });
  assert.equal(done.json.state, "ready");
  assert.equal((await call(`/api/uploads/${up.id}/done`, { method: "POST", body: { sha256: sha(pdf) } })).json.state, "ready", "said twice: fine");

  const inbox = (await call("/api/inbox", { key: DAJ })).json.files;
  assert.equal(inbox.length, 1);
  assert.equal(inbox[0].sha256, sha(pdf));
  const file = await call(`/api/files/${up.id}`, { key: DAJ });
  assert.equal(sha(file.body), sha(pdf));
  assert.equal((await call(`/api/files/${up.id}`)).status, 403, "the phone can't download");
  assert.equal((await call(`/api/files/${up.id}/confirm`, { key: DAJ, method: "POST", body: { sha256: "1".repeat(64) } })).status, 422);
  assert.equal((await call(`/api/files/${up.id}/confirm`, { key: DAJ, method: "POST", body: { sha256: sha(pdf), filedAs: "EEE-302/Notes/x.pdf" } })).json.state, "confirmed");
  assert.equal((await call("/api/inbox", { key: DAJ })).json.files.length, 0);
  const [mine] = (await call("/api/mine")).json.files;
  assert.deepEqual([mine.state, mine.filedAs], ["confirmed", "EEE-302/Notes/x.pdf"], "the phone can say where it went");
});

test("limits: types, sizes, fakes, a full disk", async (t) => {
  const { call } = await setup(t, { limits: { scan: 1000, lecture: 5000 } });
  const make = (body) => call("/api/uploads", { method: "POST", body: { kind: "scan", takenAt: "2027-01-13T14:30", ...body } });
  assert.equal((await make({ name: "x.exe", size: 10 })).status, 415);
  assert.equal((await make({ name: "x.pdf", size: 1001 })).status, 413);
  assert.equal((await make({ name: "x.pdf", size: 10, takenAt: "soon" })).status, 400);
  const fake = (await make({ name: "x.pdf", size: 10 })).json;
  await call(`/api/uploads/${fake.id}?offset=0`, { method: "PUT", raw: Buffer.from("not a pdf!") });
  const r = await call(`/api/uploads/${fake.id}/done`, { method: "POST", body: {} });
  assert.equal(r.status, 415);
  assert.equal((await call(`/api/uploads/${fake.id}`)).json.state, "rejected");
  const full = await setup(t, { freeBytes: async () => 10 });
  assert.equal((await full.call("/api/uploads", { method: "POST", body: { kind: "scan", takenAt: "2027-01-13T14:30", name: "x.pdf", size: 5 } })).status, 507);
});

test("a recording made in the page becomes a WAV; one that stops sending is saved, and can still go on", async (t) => {
  const { call, box, tick } = await setup(t);
  const rec = (await call("/api/uploads", { method: "POST", body: { kind: "lecture", type: "pcm", course: "EEE-302", takenAt: "2027-01-13T10:00" } })).json;
  assert.equal(rec.name, "EEE-302 lecture 2027-01-13 1000.wav");
  const second = Buffer.alloc(32000, 1);
  await call(`/api/uploads/${rec.id}?offset=0`, { method: "PUT", raw: second });
  assert.equal((await call(`/api/uploads/${rec.id}?offset=32000`, { method: "PUT", raw: Buffer.alloc(3) })).status, 409, "half a sample is refused");
  await call(`/api/uploads/${rec.id}?offset=32000`, { method: "PUT", raw: second });
  assert.equal((await call(`/api/uploads/${rec.id}`)).json.received, 64000);
  assert.equal((await call(`/api/uploads/${rec.id}/done`, { method: "POST", body: { bytes: 64001 } })).status, 409, "the phone has more");
  assert.equal((await call(`/api/uploads/${rec.id}/done`, { method: "POST", body: { bytes: 64000, sha256: "0".repeat(64) } })).status, 422);
  await call(`/api/uploads/${rec.id}/done`, { method: "POST", body: { bytes: 64000, sha256: sha(Buffer.concat([second, second])) } });
  const wav = await call(`/api/files/${rec.id}`, { key: DAJ });
  assert.equal(wav.body.length, 44 + 64000);
  assert.equal(wav.body.toString("latin1", 0, 4), "RIFF");
  assert.equal(wav.body.readUInt32LE(40), 64000);
  assert.equal(wav.body.readUInt32LE(24), 16000);

  // The iPhone locks: the page stops sending and never says done.
  const locked = (await call("/api/uploads", { method: "POST", body: { kind: "lecture", type: "pcm", course: "", takenAt: "2027-01-13T11:00" } })).json;
  await call(`/api/uploads/${locked.id}?offset=0`, { method: "PUT", raw: second });
  assert.deepEqual(await box.sweep(), { removed: 0, sealed: 0 }, "too soon");
  tick(IDLE_LECTURE + 1000);
  assert.deepEqual(await box.sweep(), { removed: 0, sealed: 1 });
  const saved = (await call("/api/inbox", { key: DAJ })).json.files.find((f) => f.id === locked.id);
  assert.equal(saved.partial, true);
  assert.equal(saved.wav, true);
  // Later the phone is back and has more of the same lecture.
  assert.equal((await call(`/api/uploads/${locked.id}?offset=32000`, { method: "PUT", raw: second })).json.received, 64000);
  assert.equal((await call("/api/inbox", { key: DAJ })).json.files.some((f) => f.id === locked.id), false, "DAJ waits for the rest");
  const whole = (await call(`/api/uploads/${locked.id}/done`, { method: "POST", body: { bytes: 64000 } })).json;
  assert.deepEqual([whole.state, whole.partial, whole.bytes], ["ready", false, 64044]);
});

test("nothing is deleted until DAJ confirms, and confirmed files stay 30 more days", async (t) => {
  const { call, box, tick, dir } = await setup(t);
  const pdf = Buffer.from(makePdf([jpeg]));
  const ids = [];
  for (let i = 0; i < 2; i++) {
    const up = (await call("/api/uploads", { method: "POST", body: { kind: "scan", takenAt: "2027-01-13T14:30", name: "s.pdf", size: pdf.length } })).json;
    await call(`/api/uploads/${up.id}?offset=0`, { method: "PUT", raw: pdf });
    await call(`/api/uploads/${up.id}/done`, { method: "POST", body: {} });
    ids.push(up.id);
  }
  await call(`/api/files/${ids[0]}/confirm`, { key: DAJ, method: "POST", body: { sha256: sha(pdf) } });
  tick(KEEP_CONFIRMED - 1000);
  assert.equal((await box.sweep()).removed, 0);
  tick(2000);
  assert.equal((await box.sweep()).removed, 1);
  tick(365 * 86400000);
  await box.sweep();
  assert.equal(fs.existsSync(path.join(dir, "items", ids[0])), false);
  assert.equal(fs.existsSync(path.join(dir, "items", ids[1], "file")), true, "never confirmed: kept, even a year later");
});

test("Wipe: what DAJ has filed or answered leaves that phone, the rest stays, and the box keeps its spare copy", async (t) => {
  const { call, box } = await setup(t);
  const { key: other } = box.pair({ code: box.openPairing().code, name: "Tablet" });
  const scan = async (key) => {
    const up = (await call("/api/uploads", { key, method: "POST", body: { kind: "scan", course: "EEE-302", label: "notes", takenAt: "2027-01-13T14:30", name: "a.jpg", size: jpeg.length } })).json;
    await call(`/api/uploads/${up.id}?offset=0`, { key, method: "PUT", raw: jpeg });
    return (await call(`/api/uploads/${up.id}/done`, { key, method: "POST", body: { sha256: sha(jpeg) } })).json;
  };
  const ask = async (key) => { const q = { id: id(), course: "", text: "What is a diode?" }; await call("/api/questions", { key, method: "POST", body: q }); return q; };
  const file = (f) => call(`/api/files/${f.id}/confirm`, { key: DAJ, method: "POST", body: { sha256: f.sha256, filedAs: "EEE-302/Week 2/a.jpg" } });
  const answer = (q) => call(`/api/questions/${q.id}/answer`, { key: DAJ, method: "POST", body: { html: "<p>A one-way valve.</p>", done: true } });
  const [filed, waits, theirs] = [await scan(), await scan(), await scan(other)], [answered, open, theirsAnswered] = [await ask(), await ask(), await ask(other)];
  await file(filed); await file(theirs); await answer(answered); await answer(theirsAnswered);
  assert.equal((await call("/api/wipe", { key: DAJ, method: "POST", body: {} })).status, 404, "only a phone wipes itself");
  const left = (await call("/api/wipe", { method: "POST", body: {} })).json;
  assert.deepEqual(left.files.map((f) => f.id), [waits.id], "DAJ doesn't have this one yet, so it stays");
  assert.deepEqual((await call("/api/mine")).json.files, left.files);
  assert.deepEqual((await call("/api/questions")).json.questions.map((q) => q.id), [open.id]);
  assert.deepEqual((await call("/api/mine", { key: other })).json.files.map((f) => f.id), [theirs.id], "the other phone keeps its own");
  assert.equal((await call("/api/questions", { key: other })).json.questions.length, 1);
  assert.equal((await call(`/api/files/${filed.id}`, { key: DAJ })).body.equals(jpeg), true, "the spare copy stays for the 30 days");
  assert.deepEqual((await call("/api/wipe", { method: "POST", body: { everything: true } })).json.files, []);
  assert.equal((await call("/api/questions")).json.questions.length, 0);
  assert.deepEqual((await call("/api/inbox", { key: DAJ })).json.files, [], "DAJ doesn't get what was deleted");
  assert.equal((await call("/api/mine", { key: other })).json.files.length, 1);
});

test("Voice Memos files are turned into WAV when the box has ffmpeg", { skip: !hasFfmpeg && "no ffmpeg here" }, async (t) => {
  const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "daj-m4a-"));
  t.after(() => fs.rmSync(tmp, { recursive: true, force: true }));
  const m4a = path.join(tmp, "memo.m4a");
  assert.equal(spawnSync("ffmpeg", ["-nostdin", "-loglevel", "error", "-f", "lavfi", "-i", "sine=frequency=440:duration=3", "-ac", "2", "-ar", "44100", "-c:a", "aac", m4a]).status, 0);
  const bytes = fs.readFileSync(m4a);
  const { call } = await setup(t, { ffmpeg: "ffmpeg" });
  const up = (await call("/api/uploads", { method: "POST", body: { kind: "lecture", takenAt: "2027-01-13T10:00", name: "file.m4a", size: bytes.length } })).json;
  await call(`/api/uploads/${up.id}?offset=0`, { method: "PUT", raw: bytes });
  const done = (await call(`/api/uploads/${up.id}/done`, { method: "POST", body: { sha256: sha(bytes) } })).json;
  assert.equal(done.wav, true);
  const wav = await call(`/api/files/${up.id}?as=wav`, { key: DAJ });
  assert.equal(sha(wav.body), done.wavSha256);
  assert.equal(wav.body.readUInt16LE(22), 1);
  assert.equal(wav.body.readUInt32LE(24), 16000);
  assert.equal(sha((await call(`/api/files/${up.id}`, { key: DAJ })).body), sha(bytes), "the original is still there");
});

test("scan.js makes a PDF that DAJ and other readers open", { skip: false }, async () => {
  const pdf = Buffer.from(makePdf([jpeg, jpeg, jpeg]));
  assert.equal(pdf.toString("latin1", 0, 5), "%PDF-");
  assert.ok(looksLike(pdf.subarray(0, 16), "pdf"));
  const { width, height } = jpegSize(jpeg);
  assert.ok(width > 0 && height > 0);
  assert.throws(() => makePdf([]), /Take a picture/);
  assert.throws(() => jpegSize(Buffer.from("nope")), /isn't a JPEG/);
  const tmp = path.join(os.tmpdir(), `daj-scan-${process.pid}.pdf`);
  fs.writeFileSync(tmp, pdf);
  try {
    const info = spawnSync("pdfinfo", [tmp], { encoding: "utf8" });
    if (info.status !== null && !info.error) assert.match(info.stdout, /Pages:\s+3/);
  } finally { fs.rmSync(tmp, { force: true }); }
});

test("a photo page: the paper gets white, the ink stays, a dark slide is left alone, and the date comes from the camera", () => {
  const W = 480, H = 240, image = { width: W, height: H, data: new Uint8ClampedArray(W * H * 4) };
  const paint = (f) => { for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const v = f(x, y); image.data.set([v, v, v, 255], (y * W + x) * 4); } };
  const at = (x, y) => image.data[(y * W + x) * 4];
  const ink = (x, y) => x % 40 > 17 && x % 40 < 22 && y > 20 && y < 220;
  const drawing = (x, y) => x > 340 && x < 460 && y > 60 && y < 180;
  const light = (x) => 220 - 90 * Math.max(0, Math.min(1, (x - 120) / 100)); // the shadow of a hand: from 220 down to 130 within 100 pixels
  paint((x, y) => (drawing(x, y) ? 0.12 : ink(x, y) ? 0.3 : 1) * light(x));
  assert.equal(cleanPaper(image), true);
  const row = Array.from({ length: 330 }, (_, x) => x), paper = row.filter((x) => x % 40 < 16 || x % 40 > 24).map((x) => at(x, 120)), lines = row.filter((x) => ink(x, 120)).map((x) => at(x, 120));
  assert.ok(Math.min(...paper) > 235, `paper is white in the light, in the shadow and at its edge: ${Math.min(...paper)}`);
  assert.ok(Math.max(...lines) < 90, `ink stays dark: ${Math.max(...lines)}`);
  assert.ok(at(400, 120) < 90, `a dark drawing stays dark in the middle: ${at(400, 120)}`);
  paint(() => 30);
  assert.equal(cleanPaper(image), false);
  assert.equal(at(5, 5), 30);
  const exif = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe1, 1, 0]), Buffer.from("Exif\0\0MM 2026:09:20 09:00:00\0 2026:09:16 10:02:59\0")]);
  assert.equal(takenAt(exif, 0), "2026-09-16T10:02", "the earliest one is when it was taken");
  assert.equal(takenAt(Buffer.from("2199:01:01 10:00:00"), new Date(2026, 8, 16, 8, 5).getTime()), "2026-09-16T08:05", "a camera with a wrong clock");
  assert.match(stamp(), /^20\d\d-\d\d-\d\dT\d\d:\d\d$/, "now, for a recording that starts");
  assert.equal(takenAt(Buffer.from("no date"), new Date(2027, 0, 14, 8, 5).getTime()), "2027-01-14T08:05");
});

test("the microphone's sound becomes 16 kHz without noise from high tones", () => {
  for (const rate of [44100, 48000, 16000]) {
    const loud = (hz) => {
      const down = new Down(rate), out = [];
      for (let from = 0; from < rate; from += 128) down.push(Float32Array.from({ length: 128 }, (_, i) => Math.sin(2 * Math.PI * hz * (from + i) / rate)), (v) => out.push(v));
      if (hz === 1000) assert.ok(Math.abs(out.length - 16000) < 60, `${rate}: one second is ${out.length} samples`);
      return Math.sqrt(out.slice(1000, 15000).reduce((n, v) => n + v * v, 0) / 14000) * Math.SQRT2;
    };
    assert.ok(Math.abs(loud(1000) - 1) < 0.02 && Math.abs(loud(5000) - 1) < 0.05, `${rate}: speech stays as loud: ${loud(1000)}, ${loud(5000)}`);
    if (rate > 16000) assert.ok(loud(11000) < 0.02, `${rate}: 11 kHz would come back as 5 kHz: ${loud(11000)}`);
  }
});

test("the TrueNAS text has every file, no secret, no open port and no way in from the internet", async (t) => {
  const yaml = await trueNasApp({ dajHash: sha(DAJ) });
  const files = fs.readdirSync(path.join(__dirname, "..", "phone"), { recursive: true }).map((f) => String(f).replace(/\\/g, "/")).filter((f) => /\.\w+$/.test(f) && f !== "truenas.js").sort();
  assert.deepEqual([...FILES].sort(), files, "a new file in phone/ has to go into FILES too");
  assert.ok(yaml.includes(sha(DAJ)) && !yaml.includes(DAJ));
  const setup = yaml.slice(0, yaml.indexOf("  app:\n"));
  assert.ok(!/^\s*ports:/m.test(setup) && !/Funnel"/.test(setup), setup.slice(0, 200));
  assert.ok(yaml.includes("$${TS_CERT_DOMAIN}:443") && !/(^|[^$])\$(\$\$)*[^$]/.test(yaml), "every $ is doubled, or the server would read it as a variable");
  const size = JSON.stringify(yaml).length;
  assert.ok(size < 64000, `TrueNAS hangs up on a message over 65,536 characters, and this one has ${size}`);
  // Start it the way the server does, only in another folder: every file comes out as it was, only without the lines that are just a comment.
  const code = (s) => s.replace(/\r/g, "").split("\n").filter((l) => !/^\s*(\/\/|\/\*\*.*\*\/\s*$)/.test(l)).join("\n");
  const part = (name) => new RegExp(`^  ${name}:\\n    content: \\|\\n((?: {6}.*\\n|\\n)+)`, "m").exec(yaml)[1].replace(/^ {6}/gm, "").replaceAll("$$", "$");
  const root = fs.mkdtempSync(path.join(os.tmpdir(), "daj-truenas-")).replaceAll("\\", "/");
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.writeFileSync(`${root}/app.b64`, part("app"));
  fs.writeFileSync(`${root}/start.js`, part("start").replaceAll('"/app', `"${root}/app`));
  require("child_process").execFileSync(process.execPath, [`${root}/start.js`]);
  for (const f of FILES) {
    const out = fs.readFileSync(`${root}/app/phone/${f}`, "utf8"), own = fs.readFileSync(path.join(__dirname, "..", "phone", f), "utf8");
    assert.equal(out, f.endsWith(".js") ? code(own) : own.replace(/\r/g, ""), f);
    if (f.endsWith(".js")) require("child_process").execFileSync(process.execPath, ["--check", `${root}/app/phone/${f}`]);
  }
});

test("the offline part keeps every file the page needs", () => {
  const dir = path.join(__dirname, "..", "phone", "public");
  const kept = JSON.parse(/const FILES = (\[.*?\]);/.exec(fs.readFileSync(path.join(dir, "sw.js"), "utf8"))[1]);
  const page = fs.readFileSync(path.join(dir, "index.html"), "utf8");
  for (const [, f] of page.matchAll(/(?:src|href)="([^"#]+)"/g)) assert.ok(kept.includes(f), `${f} is missing in sw.js`);
  assert.ok(kept.includes("mic-worklet.js"));
  assert.ok(![page, fs.readFileSync(path.join(dir, "app.js"), "utf8")].some((s) => /(?:src|href)="\/|fetch\("\//.test(s)), "every address is relative: on a home server the page is at /phone/");
});

test("sha256.js matches Node's", () => {
  for (const n of [0, 55, 56, 64, 1000, 70001]) {
    const b = crypto.randomBytes(n);
    const h = new Sha256();
    for (let i = 0; i < n; i += 997) h.update(b.subarray(i, i + 997));
    assert.equal(h.hex(), sha(b));
  }
});
