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
const { makePdf, jpegSize } = require("../phone/public/scan");
const { Sha256 } = require("../phone/public/sha256");

const KEYS = { phone: "phone-key-for-tests-0001", daj: "daj-key-for-tests-0000001" };
const sha = (b) => crypto.createHash("sha256").update(b).digest("hex");
const hasFfmpeg = spawnSync("ffmpeg", ["-version"], { stdio: "ignore" }).status === 0;

async function setup(t, options = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "daj-box-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  let clock = Date.UTC(2027, 0, 13, 21, 30);
  const box = createBox({ dir, keys: KEYS, now: () => clock, freeBytes: async () => 50e9, ...options });
  const server = http.createServer(box.handle);
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => server.close());
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (route, { key = KEYS.phone, method = "GET", body, raw, headers = {} } = {}) => {
    const h = { ...headers };
    if (key) h.authorization = `Bearer ${key}`;
    if (body !== undefined && !raw) h["content-type"] = "application/json";
    const r = await fetch(base + route, { method, headers: h, body: raw ?? (body !== undefined ? JSON.stringify(body) : undefined) });
    const text = Buffer.from(await r.arrayBuffer());
    let json = null;
    try { json = JSON.parse(text.toString("utf8")); } catch { /* a file */ }
    return { status: r.status, json, body: text, headers: r.headers };
  };
  return { dir, box, base, call, tick: (ms) => { clock += ms; } };
}
const jpeg = fs.readFileSync(path.join(__dirname, "sample-photos", "notes.jpg"));

test("names look like the plan's examples", () => {
  assert.equal(nameFor({ kind: "scan", course: "EEE-302", label: "notes", takenAt: "2027-01-13T14:30", ext: ".pdf" }), "EEE-302 notes 2027-01-13 1430.pdf");
  assert.equal(nameFor({ kind: "lecture", course: "EEE-302", label: "lecture", takenAt: "2027-01-13T10:00", ext: ".m4a" }), "EEE-302 lecture 2027-01-13 1000.m4a");
  assert.equal(nameFor({ kind: "scan", course: "", label: "homework", takenAt: "2027-01-13T10:00", ext: ".pdf" }), "Unsorted homework 2027-01-13 1000.pdf");
});

test("keys: the page is open, the API needs a key, the phone can't collect, wrong keys get locked out, Funnel is refused", async (t) => {
  const { call, dir } = await setup(t);
  assert.equal((await call("/", { key: "" })).status, 200);
  assert.match((await call("/", { key: "" })).headers.get("content-security-policy"), /default-src 'self'/);
  assert.equal((await call("/../keys.json", { key: "" })).status, 404);
  assert.equal((await call("/api/status", { key: "" })).status, 401);
  assert.equal((await call("/api/status")).json.role, "phone");
  assert.equal((await call("/api/status", { key: KEYS.daj })).json.role, "daj");
  assert.equal((await call("/api/inbox")).status, 403);
  assert.equal((await call("/api/classes", { method: "PUT", body: { classes: [] } })).status, 403);
  assert.equal((await call("/api/status", { headers: { "tailscale-funnel-request": "?1" } })).status, 403);
  for (let i = 0; i < 30; i++) await call("/api/status", { key: "wrong-key-xxxxxxxxxxxxx" });
  assert.equal((await call("/api/status")).status, 429, "too many wrong keys from one address");
  assert.equal(fs.existsSync(path.join(dir, "keys.json")), false, "fixed keys aren't written");
});

test("keys are made once and kept", (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "daj-box-"));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const a = createBox({ dir });
  const b = createBox({ dir });
  assert.deepEqual(a.keys, b.keys);
  assert.notEqual(a.keys.phone, a.keys.daj);
  assert.ok(a.keys.phone.length >= 30);
});

test("DAJ sends classes; the phone can only use those", async (t) => {
  const { call } = await setup(t);
  await call("/api/classes", { key: KEYS.daj, method: "PUT", body: { classes: [{ code: "EEE-302", name: "Electronics" }, { code: "../bad" }] } });
  assert.deepEqual((await call("/api/classes")).json.classes, [{ code: "EEE-302", name: "Electronics" }]);
  const bad = await call("/api/uploads", { method: "POST", body: { kind: "scan", course: "MAT-999", takenAt: "2027-01-13T14:30", name: "a.pdf", size: 10 } });
  assert.equal(bad.status, 400);
  assert.match(bad.json.error, /isn't in DAJ's list/);
});

test("a scan arrives in pieces, can resume, is checked, and waits for DAJ", async (t) => {
  const { call } = await setup(t);
  const pdf = Buffer.from(makePdf([jpeg, jpeg]));
  const up = (await call("/api/uploads", { method: "POST", body: { kind: "scan", course: "EEE-302", label: "notes", takenAt: "2027-01-13T14:30", name: "scan.pdf", size: pdf.length, client: "abc" } })).json;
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

  const inbox = (await call("/api/inbox", { key: KEYS.daj })).json.files;
  assert.equal(inbox.length, 1);
  assert.equal(inbox[0].sha256, sha(pdf));
  const file = await call(`/api/files/${up.id}`, { key: KEYS.daj });
  assert.equal(sha(file.body), sha(pdf));
  assert.equal((await call(`/api/files/${up.id}`)).status, 403, "the phone can't download");
  assert.equal((await call(`/api/files/${up.id}/confirm`, { key: KEYS.daj, method: "POST", body: { sha256: "1".repeat(64) } })).status, 422);
  assert.equal((await call(`/api/files/${up.id}/confirm`, { key: KEYS.daj, method: "POST", body: { sha256: sha(pdf), filedAs: "EEE-302/Notes/x.pdf" } })).json.state, "confirmed");
  assert.equal((await call("/api/inbox", { key: KEYS.daj })).json.files.length, 0);
  assert.equal((await call("/api/mine?client=abc")).json.files[0].state, "confirmed");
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

test("a recording made in the page becomes a WAV; one that stops sending is saved after 20 minutes", async (t) => {
  const { call, box, tick } = await setup(t);
  const rec = (await call("/api/uploads", { method: "POST", body: { kind: "lecture", type: "pcm", course: "EEE-302", takenAt: "2027-01-13T10:00" } })).json;
  assert.equal(rec.name, "EEE-302 lecture 2027-01-13 1000.wav");
  const second = Buffer.alloc(32000, 1);
  await call(`/api/uploads/${rec.id}?offset=0`, { method: "PUT", raw: second });
  assert.equal((await call(`/api/uploads/${rec.id}?offset=32000`, { method: "PUT", raw: Buffer.alloc(3) })).status, 409, "half a sample is refused");
  await call(`/api/uploads/${rec.id}?offset=32000`, { method: "PUT", raw: second });
  assert.equal((await call(`/api/uploads/${rec.id}`)).json.received, 64000);
  await call(`/api/uploads/${rec.id}/done`, { method: "POST", body: {} });
  const wav = await call(`/api/files/${rec.id}`, { key: KEYS.daj });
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
  const saved = (await call("/api/inbox", { key: KEYS.daj })).json.files.find((f) => f.id === locked.id);
  assert.equal(saved.partial, true);
  assert.equal(saved.wav, true);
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
  await call(`/api/files/${ids[0]}/confirm`, { key: KEYS.daj, method: "POST", body: { sha256: sha(pdf) } });
  tick(KEEP_CONFIRMED - 1000);
  assert.equal((await box.sweep()).removed, 0);
  tick(2000);
  assert.equal((await box.sweep()).removed, 1);
  tick(365 * 86400000);
  await box.sweep();
  assert.equal(fs.existsSync(path.join(dir, "items", ids[0])), false);
  assert.equal(fs.existsSync(path.join(dir, "items", ids[1], "file")), true, "never confirmed: kept, even a year later");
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
  const wav = await call(`/api/files/${up.id}?as=wav`, { key: KEYS.daj });
  assert.equal(sha(wav.body), done.wavSha256);
  assert.equal(wav.body.readUInt16LE(22), 1);
  assert.equal(wav.body.readUInt32LE(24), 16000);
  assert.equal(sha((await call(`/api/files/${up.id}`, { key: KEYS.daj })).body), sha(bytes), "the original is still there");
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

test("sha256.js matches Node's", () => {
  for (const n of [0, 55, 56, 64, 1000, 70001]) {
    const b = crypto.randomBytes(n);
    const h = new Sha256();
    for (let i = 0; i < n; i += 997) h.update(b.subarray(i, i + 997));
    assert.equal(h.hex(), sha(b));
  }
});
