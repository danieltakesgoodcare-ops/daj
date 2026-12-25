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

const KEYS = { phone: "phone-key-for-tests-0001", daj: "daj-key-for-tests-0000001" };
const sha = (b) => crypto.createHash("sha256").update(b).digest("hex");
const jpeg = fs.readFileSync(path.join(__dirname, "sample-photos", "notes.jpg"));

async function setup(t, { config = {}, fetchImpl } = {}) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "daj-pickup-")));
  t.after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }));
  fs.mkdirSync(path.join(root, "Inbox"));
  const settings = o.normalizeConfig({
    inbox: path.join(root, "Inbox"), destination: path.join(root, "DAJ"), semester: "Spring Semester - 2027",
    classes: [{ code: "EEE-302", name: "Electronics", days: ["Wed"], start: "10:00", end: "11:15" }], ...config,
  });
  const box = createBox({ dir: path.join(root, "box"), keys: KEYS, freeBytes: async () => 50e9 });
  const server = http.createServer(box.handle);
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => server.close());
  const url = `http://127.0.0.1:${server.address().port}`;
  const lectures = l.createLectures({ dir: path.join(root, "data", "lectures"), getConfig: async () => settings });
  const pickup = createPickup({ file: path.join(root, "data", "pickup.json"), workDir: path.join(root, "data", "pickup"), getConfig: async () => settings, getLectures: () => lectures, fetchImpl, every: 0 });
  fs.mkdirSync(path.join(root, "data"), { recursive: true });
  const phone = async (body, bytes) => {
    const up = await box.create({ ...body, size: body.type === "pcm" ? undefined : bytes.length });
    await box.append(up.id, 0, bytes);
    return box.done(up.id, {});
  };
  return { root, settings, box, url, lectures, pickup, phone };
}

test("addresses and keys are checked before they're kept", async (t) => {
  assert.equal(cleanUrl("https://box.tail1234.ts.net:8790/some/path"), "https://box.tail1234.ts.net:8790");
  assert.throws(() => cleanUrl("file:///etc"), /http/);
  assert.throws(() => cleanUrl("https://user:pw@x"), /http/);
  const { pickup, url } = await setup(t);
  await assert.rejects(pickup.connect({ url, key: KEYS.phone }), /phone's key/);
  await assert.rejects(pickup.connect({ url, key: "short" }), /key/);
  assert.equal((await pickup.view()).connected, false);
  const v = await pickup.connect({ url, key: KEYS.daj, phoneKey: KEYS.phone });
  assert.equal(v.connected, true);
  assert.equal(v.phoneLink, `${url}/#key=${KEYS.phone}`);
});

test("connecting sends DAJ's classes to the box", async (t) => {
  const { pickup, url, box } = await setup(t);
  await pickup.connect({ url, key: KEYS.daj });
  assert.deepEqual((await box.classes()).classes, [{ code: "EEE-302", name: "Electronics" }]);
});

test("a scan is filed in its class with the phone's date, confirmed once, and never filed twice", async (t) => {
  const { pickup, url, box, phone, root } = await setup(t);
  await pickup.connect({ url, key: KEYS.daj });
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
  assert.equal((await box.mine()).files.find((f) => f.id === sent.id).state, "confirmed");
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
  await pickup.connect({ url, key: KEYS.daj });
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
  await pickup.connect({ url, key: KEYS.daj });
  await phone({ kind: "scan", course: "", label: "notes", takenAt: "2027-01-13T14:30", name: "scan.pdf" }, Buffer.from(makePdf([jpeg])));
  const v = await pickup.collect();
  assert.equal(v.files[0].how, "to sort");
  assert.ok(fs.existsSync(path.join(root, "Inbox", "Unsorted notes 2027-01-13 1430.pdf")));
});

test("a phone recording becomes a DAJ lecture in its class, dated when it was recorded", async (t) => {
  const { pickup, url, phone, lectures, root } = await setup(t);
  await pickup.connect({ url, key: KEYS.daj });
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
  assert.ok(fs.readdirSync(path.join(root, "data", "pickup")).length === 0, "the work folder is cleaned up");
});

test("without a WAV from the box, the recording itself is kept in the class's Lectures folder", async (t) => {
  const { pickup, url, phone, root } = await setup(t);
  await pickup.connect({ url, key: KEYS.daj });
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
  await pickup.connect({ url, key: KEYS.daj });
  await phone({ kind: "scan", course: "EEE-302", label: "notes", takenAt: "2027-01-13T14:30", name: "scan.pdf" }, Buffer.from(makePdf([jpeg])));
  const v = await pickup.collect();
  assert.match(v.problem, /damaged/);
  assert.equal((await box.inbox()).files.length, 1);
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
