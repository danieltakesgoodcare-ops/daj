// DAJ picking up phone files from the box. Temporary folders only, with a real box on 127.0.0.1.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const http = require("http");
const crypto = require("crypto");
const o = require("../organizer");
const l = require("../lectures");
const { createBox } = require("../phone/box");
const { makePdf } = require("../phone/public/scan");
const { createPickup, cleanUrl, wavData } = require("../pickup");

const sha = (b) => crypto.createHash("sha256").update(b).digest("hex");
const jpeg = fs.readFileSync(path.join(__dirname, "sample-photos", "notes.jpg"));

async function setup(t, { config = {}, fetchImpl, lock, ownPort } = {}) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "daj-pickup-")));
  t.after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }));
  fs.mkdirSync(path.join(root, "Inbox"));
  const settings = o.normalizeConfig({
    inbox: path.join(root, "Inbox"), destination: path.join(root, "DAJ"), semester: "Spring Semester - 2027",
    classes: [{ code: "EEE-302", name: "Electronics", days: ["Wed"], start: "10:00", end: "11:15" }], ...config,
  });
  const lectures = l.createLectures({ dir: path.join(root, "data", "lectures"), getConfig: async () => settings });
  const pickup = createPickup({ file: path.join(root, "data", "pickup.json"), workDir: path.join(root, "data", "pickup"), getConfig: async () => settings, getLectures: () => lectures, fetchImpl, every: 0, ownPort });
  fs.mkdirSync(path.join(root, "data"), { recursive: true });
  pickup.setLock(lock || null);
  // The box gets DAJ's fingerprint the way it does in real life: out of the text for the server.
  const dajHash = /BOX_DAJ_KEY_SHA256: "([0-9a-f]{64})"/.exec((await pickup.app()).yaml)[1];
  const box = createBox({ dir: path.join(root, "box"), dajHash, freeBytes: async () => 50e9 });
  const server = http.createServer(box.handle);
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => { pickup.stop(); server.close(); server.closeAllConnections(); });
  const url = `http://127.0.0.1:${server.address().port}`;
  const phone = async (body, bytes) => {
    const up = await box.create({ id: crypto.randomBytes(16).toString("hex"), ...body, size: body.type === "pcm" ? undefined : bytes.length });
    await box.append(up.id, 0, bytes);
    return box.done(up.id, {});
  };
  return { root, settings, box, url, lectures, pickup, phone };
}

test("addresses are checked, and DAJ's key never leaves the laptop", async (t) => {
  assert.equal(cleanUrl("https://box.tail1234.ts.net:8790/some/path"), "https://box.tail1234.ts.net:8790");
  assert.throws(() => cleanUrl("file:///etc"), /http/);
  assert.throws(() => cleanUrl("https://user:pw@x"), /http/);
  const lock = { lock: (x) => Buffer.from(x).toString("base64"), unlock: (x) => Buffer.from(x, "base64").toString() };
  const { pickup, url, root } = await setup(t, { lock });
  assert.equal((await pickup.view()).connected, false);
  const v = await pickup.connect({ url });
  assert.equal(v.connected, true);
  const { key, locked } = JSON.parse(fs.readFileSync(path.join(root, "data", "pickup.json"), "utf8"));
  assert.equal(locked, true, "kept with the computer's own protection");
  for (const secret of [key, lock.unlock(key)]) assert.ok(![JSON.stringify(v), (await pickup.app()).yaml].some((x) => x.includes(secret)), "neither the page nor the server's text has it");
  const other = await setup(t);
  await assert.rejects(other.pickup.connect({ url }), /another DAJ/);
  // A key from before the desktop app could protect it gets protected, and still works.
  const file = path.join(other.root, "data", "pickup.json"), plain = JSON.parse(fs.readFileSync(file, "utf8")).key;
  const later = createPickup({ file, workDir: other.root, getConfig: async () => other.settings, getLectures: () => null, every: 0 });
  later.setLock(lock);
  await later.connect({ url: other.url });
  later.stop();
  assert.deepEqual([JSON.parse(fs.readFileSync(file, "utf8")).locked, fs.readFileSync(file, "utf8").includes(plain)], [true, false]);
  assert.equal((await other.pickup.view()).connected, false);
  assert.equal((await pickup.disconnect()).connected, false);
  assert.equal((await pickup.connect({ url })).connected, true, "the same box takes it back");
});

test("a new server that doesn't answer: DAJ names what people forget, and keeps the connection it has", async (t) => {
  const { pickup, url } = await setup(t);
  await assert.rejects(pickup.connect({ url: "https://127.0.0.1:1" }), /HTTPS Certificates/);
  assert.equal((await pickup.view()).connected, false);
  await pickup.connect({ url });
  await assert.rejects(pickup.connect({ url: "https://127.0.0.1:1" }), /HTTPS Certificates/);
  assert.equal((await pickup.view()).address, url);
});

test("the phone gets this semester's classes and the ones you always want to see, not every class since freshman year", async (t) => {
  const { pickup, url, box } = await setup(t, { config: { classes: [
    { code: "EEE-302" }, { code: "CHM-113", semester: "Fall Semester - 2024" }, { code: "ENG-105", semester: "Fall Semester - 2024", pinned: true }, { code: "Drone", project: true },
  ] } });
  await pickup.connect({ url });
  assert.deepEqual((await box.classes()).classes.map((c) => c.code), ["EEE-302", "ENG-105"]);
});

test("connecting sends DAJ's classes with their times, and a code pairs a phone", async (t) => {
  const { pickup, url, box } = await setup(t);
  await pickup.connect({ url });
  assert.deepEqual((await box.classes()).classes, [{ code: "EEE-302", name: "Electronics", days: ["Wed"], start: "10:00", end: "11:15" }]);
  const { code, address } = await pickup.pair(15);
  assert.equal(address, url);
  box.pair({ code, name: "iPhone" });
  const { phones } = await pickup.phones();
  assert.deepEqual(phones.map((p) => p.name), ["iPhone"]);
  assert.equal((await pickup.forget(phones[0].id)).phones?.length ?? (await pickup.phones()).phones.length, 0);
});

test("a question from the phone comes to DAJ with its photo, and the answer goes back", async (t) => {
  const { pickup, url, box, phone } = await setup(t);
  await pickup.connect({ url });
  const photo = await phone({ kind: "scan", course: "EEE-302", label: "photo", takenAt: "2027-01-13T14:30", name: "photo.jpg" }, jpeg);
  await pickup.collect(); // it's filed in the class too
  box.ask({ id: "a".repeat(32), course: "EEE-302", text: "What is this?", picture: photo.id }, "p1");
  const [q] = (await pickup.questions(0)).questions;
  assert.deepEqual([q.text, q.course], ["What is this?", "EEE-302"]);
  assert.equal(sha(await pickup.picture(q.picture)), sha(jpeg));
  await pickup.answer(q.id, { html: "<p>A diode.</p>", done: true });
  assert.equal(box.answers("p1").questions[0].html, "<p>A diode.</p>");
});

test("what the phone says it is decides the folder, and the week comes from the day it was taken", async (t) => {
  const { pickup, url, phone, root } = await setup(t, { config: { layout: "weeks", semesterStart: "2027-01-04" } });
  await pickup.connect({ url });
  const pdf = (n) => Buffer.from(makePdf(Array(n).fill(jpeg)));
  await phone({ kind: "scan", course: "EEE-302", label: "notes", takenAt: "2027-01-13T14:30", name: "scan.pdf" }, pdf(1));
  await phone({ kind: "scan", course: "EEE-302", label: "homework", takenAt: "2027-01-13T14:31", name: "scan.pdf" }, pdf(2));
  await phone({ kind: "scan", course: "EEE-302", label: "slides", takenAt: "2027-01-05T10:30", name: "scan.pdf" }, pdf(3));
  const v = await pickup.collect();
  assert.equal(v.problem, "");
  const at = Object.fromEntries(v.files.map((f) => [/notes|homework|slides/.exec(f.name)[0], f.filedAs.split(path.sep).join("/")]));
  t.diagnostic(JSON.stringify(at));
  assert.match(at.notes, /EEE-302\/.*Week 2\/.*Notes.*01-13/);
  assert.match(at.homework, /EEE-302\/.*Week 2\/.*homework.*2027-01-13/i);
  assert.match(at.slides, /EEE-302\/.*Week 1\/.*slides.*2027-01-05/i);
  assert.ok(Object.values(at).every((f) => fs.existsSync(path.join(root, "DAJ", f))));
  // They're pictures of pages: DAJ's page reads them in a quiet moment, each one once.
  assert.deepEqual(v.unread.map((f) => f.name).sort(), Object.values(at).map((f) => path.basename(f)).sort());
  assert.deepEqual((await pickup.read(v.unread[0].id)).unread, v.unread.slice(1));
});

test("without a server, the box runs inside DAJ and only on this computer", async (t) => {
  const { pickup, root } = await setup(t, { ownPort: 18790 });
  await assert.rejects(pickup.connect({ url: "http://127.0.0.1:1", own: true }), /https address/);
  const v = await pickup.connect({ url: "https://laptop.tail1234.ts.net:8443", own: true });
  assert.deepEqual([v.connected, v.own, v.address], [true, true, "https://laptop.tail1234.ts.net:8443"]);
  assert.match(await (await fetch("http://127.0.0.1:18790/")).text(), /DAJ/);
  assert.equal((await pickup.pair(15)).address, v.address);
  assert.ok(fs.existsSync(path.join(root, "data", "pickup", "box")));
  assert.equal((await pickup.collect()).problem, "");
  pickup.stop();
  await assert.rejects(fetch("http://127.0.0.1:18790/"), /fetch failed/);
  assert.equal((await pickup.collect()).problem, "", "it opens again when DAJ does");
});

test("a scan is filed in its class with the phone's date, confirmed once, and never filed twice", async (t) => {
  const { pickup, url, box, phone, root } = await setup(t);
  await pickup.connect({ url });
  const pdf = Buffer.from(makePdf([jpeg, jpeg]));
  const sent = await phone({ kind: "scan", course: "EEE-302", label: "notes", takenAt: "2027-01-13T14:30", name: "scan.pdf" }, pdf);
  const v = await pickup.collect();
  assert.equal(v.problem, "");
  assert.equal(v.files.length, 1);
  const filed = path.join(root, "DAJ", v.files[0].filedAs);
  assert.equal(sha(fs.readFileSync(filed)), sha(pdf));
  assert.match(v.files[0].filedAs, /EEE-302/);
  assert.match(v.files[0].filedAs, /01-13/, "named for the day it was scanned");
  assert.equal((await box.inbox()).files.length, 0, "confirmed");
  const seen = (await box.mine("")).files.find((f) => f.id === sent.id);
  assert.deepEqual([seen.state, seen.filedAs], ["confirmed", v.files[0].filedAs], "the phone can say where it is");
  await pickup.collect();
  assert.equal(fs.readdirSync(path.dirname(filed)).filter((n) => n.endsWith(".pdf")).length, 1);
});

test("if the confirm gets lost, the next run only confirms", async (t) => {
  let dropConfirm = true;
  const real = globalThis.fetch;
  const fetchImpl = async (u, opts) => {
    if (dropConfirm && /confirm$/.test(u)) { dropConfirm = false; throw new Error("network gone"); }
    return real(u, opts);
  };
  const { pickup, url, box, phone, root } = await setup(t, { fetchImpl });
  await pickup.connect({ url });
  await phone({ kind: "scan", course: "EEE-302", label: "homework", takenAt: "2027-01-14T09:05", name: "scan.pdf" }, Buffer.from(makePdf([jpeg])));
  const first = await pickup.collect();
  assert.match(first.problem, /can't reach/);
  assert.equal((await box.inbox()).files.length, 1, "the box still has it");
  await pickup.collect();
  assert.equal((await box.inbox()).files.length, 0);
  const all = o.walk ? (await o.walk(path.join(root, "DAJ"), { maxFiles: 100 })).files.filter((f) => f.full.endsWith(".pdf")) : [];
  assert.equal(all.length, 1, "filed once");
});

test("a scan with no class goes to the folder DAJ organizes", async (t) => {
  const { pickup, url, phone, root } = await setup(t);
  await pickup.connect({ url });
  await phone({ kind: "scan", course: "", label: "notes", takenAt: "2027-01-13T14:30", name: "scan.pdf" }, Buffer.from(makePdf([jpeg])));
  const v = await pickup.collect();
  assert.equal(v.files[0].how, "to sort");
  assert.ok(fs.existsSync(path.join(root, "Inbox", "Unsorted notes 2027-01-13 1430.pdf")));
});

test("a phone recording becomes a DAJ lecture in its class, dated when it was recorded", async (t) => {
  const { pickup, url, phone, lectures, root } = await setup(t);
  await pickup.connect({ url });
  const sound = Buffer.alloc(16000 * 2 * 3);
  for (let i = 0; i < sound.length; i += 2) sound.writeInt16LE(Math.round(8000 * Math.sin(i / 20)), i);
  // A recent day, because DAJ only takes a start time from the past year.
  const d = new Date(Date.now() - 3 * 86400000);
  const day = o.toIsoDate(d);
  await phone({ kind: "lecture", type: "pcm", course: "EEE-302", takenAt: `${day}T10:00` }, sound);
  const v = await pickup.collect();
  assert.equal(v.problem, "");
  const [m] = await lectures.list();
  assert.equal(m.course, "EEE-302");
  assert.equal(m.date, day);
  assert.equal(m.seconds, 3);
  assert.equal(m.state, "audio-only", "no speech engine in tests; with DAJ's engine it is written down");
  assert.ok(m.audio.endsWith(path.join("Lectures", "Audio", `EEE-302-Lecture-${day.slice(5)}.wav`)), m.audio);
  const saved = fs.readFileSync(m.audio);
  assert.equal(sha(saved.subarray(44)), sha(sound));
  assert.deepEqual(fs.readdirSync(path.join(root, "data", "pickup")), [], "the work folder is cleaned up");
});

test("pages come before recordings, because a question may be waiting for them", async (t) => {
  const { pickup, url, phone } = await setup(t);
  await pickup.connect({ url });
  await phone({ kind: "lecture", type: "pcm", course: "EEE-302", takenAt: "2027-01-13T10:05" }, Buffer.alloc(32000, 1));
  await phone({ kind: "scan", course: "EEE-302", takenAt: "2027-01-13T11:20", name: "scan.pdf" }, Buffer.from(makePdf([jpeg])));
  assert.deepEqual((await pickup.collect()).files.map((f) => f.name.split(" ")[1]), ["lecture", "notes"], "the newest is on top");
});

test("DAJ remembers when a page was scanned and for which class, so a question asked right after gets it", async (t) => {
  const { pickup, url, phone } = await setup(t);
  await pickup.connect({ url });
  const before = Date.now();
  await phone({ kind: "scan", course: "EEE-302", takenAt: "2027-01-13T11:20", name: "scan.pdf" }, Buffer.from(makePdf([jpeg])));
  await phone({ kind: "scan", takenAt: "2027-01-13T11:25", name: "scan.pdf" }, Buffer.from(makePdf([jpeg, jpeg])));
  await phone({ kind: "scan", course: "EEE-302", label: "photo", takenAt: "2027-01-13T11:26", name: "photo.jpg" }, jpeg);
  const { recent, unread } = await pickup.collect();
  assert.deepEqual(recent.map((s) => s.course), ["EEE-302", ""], "pages only: a photo goes with its own question");
  assert.deepEqual(unread.map((s) => s.id), recent.map((s) => s.id), "both get read");
  assert.ok(recent.every((s) => s.sentAt >= before && s.name.endsWith(".pdf")));
});

test("without a WAV from the box, the recording itself is kept in the class's Lectures folder", async (t) => {
  const { pickup, url, phone, root } = await setup(t);
  await pickup.connect({ url });
  const m4a = Buffer.concat([Buffer.from([0, 0, 0, 0x18]), Buffer.from("ftypM4A "), Buffer.alloc(200, 7)]);
  await phone({ kind: "lecture", course: "EEE-302", takenAt: "2027-01-13T10:00", name: "file.m4a" }, m4a);
  const v = await pickup.collect();
  assert.equal(v.files[0].how, "audio only");
  const file = path.join(root, "DAJ", v.files[0].filedAs);
  assert.match(file, /Lectures[\\/]Audio[\\/]EEE-302 lecture 2027-01-13 1000\.m4a$/);
  assert.equal(sha(fs.readFileSync(file)), sha(m4a));
});

test("a damaged download is refused and the box keeps the file", async (t) => {
  const real = globalThis.fetch;
  const fetchImpl = async (u, opts) => {
    const r = await real(u, opts);
    if (!/\/api\/files\/[0-9a-f]+$/.test(u)) return r;
    const body = Buffer.from(await r.arrayBuffer());
    body[body.length - 1] ^= 1;
    return new Response(body, { status: 200 });
  };
  const { pickup, url, box, phone } = await setup(t, { fetchImpl });
  await pickup.connect({ url });
  await phone({ kind: "scan", course: "EEE-302", label: "notes", takenAt: "2027-01-13T14:30", name: "scan.pdf" }, Buffer.from(makePdf([jpeg])));
  const v = await pickup.collect();
  assert.match(v.problem, /damaged/);
  assert.equal((await box.inbox()).files.length, 1);
});

test("a box that somebody took over can't name a file out of DAJ's folders", async (t) => {
  let change = {};
  const { pickup, url, phone, root } = await setup(t, { fetchImpl: async (u, options) => {
    const r = await fetch(u, options);
    return u.endsWith("/api/inbox") ? Response.json({ files: (await r.json()).files.map((f) => ({ ...f, ...change })) }) : r;
  } });
  await pickup.connect({ url });
  const mine = path.join(root, "mine.part"); // something of the user's, two folders above DAJ's work folder
  fs.writeFileSync(mine, "keep me");
  const all = () => fs.readdirSync(root, { recursive: true }).filter((f) => !/^(box|data)\b/.test(f)).sort();
  await phone({ kind: "scan", course: "EEE-302", label: "notes", takenAt: "2027-01-13T14:30", name: "scan.jpg" }, jpeg);
  await phone({ kind: "lecture", course: "EEE-302", takenAt: "2027-01-13T10:01", name: "memo.m4a" }, Buffer.concat([Buffer.from([0, 0, 0, 32]), Buffer.from("ftypM4A "), Buffer.alloc(500, 7)]));
  const before = all();
  for (change of [{ id: "../../mine" }, { id: "__proto__" }, { ext: "/../../../mine" }, { ext: undefined }, { name: "../../../out.m4a" }, { name: "..\\..\\out.m4a" }, { name: ".." }, { name: 7 }]) {
    const v = await pickup.collect();
    assert.match(v.problem, /doesn't take/, JSON.stringify(change));
    assert.deepEqual([all(), fs.readFileSync(mine, "utf8"), v.filed], [before, "keep me", 0], JSON.stringify(change));
  }
  change = {};
  assert.equal((await pickup.collect()).filed, 2, "real names go through");
});

test("wavData reads DAJ-style WAVs and refuses others", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "daj-wav-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const good = path.join(dir, "a.wav");
  fs.writeFileSync(good, Buffer.concat([l.wavHeader(10), Buffer.alloc(10)]));
  assert.deepEqual(await wavData(good), { start: 44, bytes: 10 });
  const stereo = Buffer.concat([l.wavHeader(10), Buffer.alloc(10)]);
  stereo.writeUInt16LE(2, 22);
  fs.writeFileSync(path.join(dir, "b.wav"), stereo);
  await assert.rejects(wavData(path.join(dir, "b.wav")), /16 kHz mono/);
  fs.writeFileSync(path.join(dir, "c.wav"), "nope");
  await assert.rejects(wavData(path.join(dir, "c.wav")), /isn't a WAV/);
});
