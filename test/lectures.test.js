// Lecture checks. Run with: npm test  (uses temporary folders only; no microphone needed)
// To also test real speech, set DAJ_SPEECH to DAJ's speech folder and DAJ_SPEECH_WAV to a 16 kHz mono recording.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const o = require("../organizer");
const l = require("../lectures");

function setup(t, { speech = null, config = {} } = {}) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "daj-léçture-")));
  t.after(() => fs.rmSync(root, { recursive: true, force: true, maxRetries: 5 }));
  const settings = o.normalizeConfig({
    destination: path.join(root, "DAJ"), semester: "Spring Semester - 2027", classes: [{ code: "STG-242", name: "Statics", days: ["Mon", "Wed"], start: "10:00", end: "11:15" }], ...config,
  });
  const make = () => l.createLectures({ dir: path.join(root, "data", "lectures"), getConfig: async () => settings, speech });
  return { root, settings, make, lectures: make() };
}
const second = (value) => { const b = Buffer.alloc(l.BYTES_PER_SECOND); for (let i = 0; i < b.length; i += 2) b.writeInt16LE(value, i); return b; };
const until = async (lectures, id, states, ms = 120000) => {
  for (const end = Date.now() + ms; Date.now() < end;) {
    const m = (await lectures.list()).find((x) => x.id === id);
    if (states.includes(m.state)) return m;
    await new Promise((r) => setTimeout(r, 50));
  }
  throw new Error("timed out");
};
const today = () => o.toIsoDate(new Date()).slice(5);

test("audio is saved in order, resent pieces are harmless, and nothing is overwritten", async (t) => {
  const { root, lectures } = setup(t);
  const record = async () => {
    const { id } = await lectures.start();
    await lectures.append(id, 0, second(100));
    await lectures.append(id, 32000, second(200));
    await lectures.append(id, 32000, second(200));
    await assert.rejects(lectures.append(id, 96000, second(1)), /out of order/);
    await assert.rejects(lectures.append(id, 1, second(1)), /out of order/);
    return lectures.finish(id, { course: "STG-242", lecture: "8", topic: "5" });
  };
  const a = await record();
  assert.equal(path.relative(root, a.audio), path.join("DAJ", "Spring Semester - 2027", "STG-242", "Lectures", "Audio", `STG-242L8T5-Lecture-${today()}.wav`));
  assert.equal(a.state, "audio-only");
  assert.deepEqual(fs.readFileSync(a.audio), Buffer.concat([l.wavHeader(64000), second(100), second(200)]));
  const b = await record();
  assert.equal(path.basename(b.audio), `STG-242L8T5-Lecture-${today()}-2.wav`);
  await assert.rejects(lectures.append(a.id, 0, second(1)), /already ended/);
  await assert.rejects(lectures.discard(a.id), /already saved/);
  const unwanted = await lectures.start();
  await lectures.discard(unwanted.id);
  assert.ok(!(await lectures.list()).some((m) => m.id === unwanted.id));
  assert.ok(fs.existsSync(a.audio));
});

test("a recording cut off by a crash can be saved later, without any classes set up", async (t) => {
  const { root, make, lectures } = setup(t, { config: { classes: [], semester: "" } });
  const { id } = await lectures.start();
  await lectures.append(id, 0, second(100));
  fs.appendFileSync(path.join(root, "data", "lectures", id, "audio.wav"), Buffer.from([7])); // half a sample
  const again = make();
  const [found] = await again.list();
  assert.equal(found.state, "recording");
  assert.equal(found.seconds, 1);
  const saved = await again.finish(id, {});
  assert.equal(path.relative(root, saved.audio), path.join("DAJ", "Unsorted Lectures", "Audio", `Unsorted-Lecture-${today()}.wav`));
  assert.equal(fs.statSync(saved.audio).size, 44 + 32000);
});

test("bad details and protected folders are refused, and the audio is kept", async (t) => {
  const { root, settings, lectures } = setup(t);
  const { id } = await lectures.start();
  await assert.rejects(lectures.finish(id, {}), /Nothing was recorded/);
  await lectures.append(id, 0, second(100));
  await assert.rejects(lectures.finish(id, { course: "NOPE-1" }), /one of your classes/);
  await assert.rejects(lectures.finish(id, { course: "STG-242", lecture: "../x" }), /must be a number/);
  settings.reference = path.join(root, "DAJ");
  await assert.rejects(lectures.finish(id, { course: "STG-242" }), /protected/);
  settings.reference = "";
  for (const bad of ["..", "../../x", ""]) await assert.rejects(lectures.details(bad).then(() => {}), /not found/);
  const saved = await lectures.finish(id, { course: "STG-242" });
  await assert.rejects(lectures.locate(id, "../../../data"), /outside/);
  assert.equal((await lectures.locate(id)).full, saved.audio);
});

test("when the speech engine fails, the recording is safe and can be retried", async (t) => {
  const speech = { exe: process.execPath, model: __filename, vad: __filename }; // not a speech engine, so it fails
  const { lectures } = setup(t, { speech });
  const { id } = await lectures.start();
  await lectures.append(id, 0, second(100));
  const saved = await lectures.finish(id, { course: "STG-242" });
  const failed = await until(lectures, id, ["failed", "done"]);
  assert.equal(failed.state, "failed");
  assert.equal(failed.canRetry, true);
  assert.ok(fs.existsSync(saved.audio));
  await lectures.retry(id);
  await until(lectures, id, ["failed"]);
});

test("the class meeting now comes from the schedule", () => {
  const config = o.normalizeConfig({ semesterStart: "2027-01-11", semesterEnd: "2027-05-01", classes: [
    { code: "A-1", days: ["Mon"], start: "10:00", end: "11:00" }, { code: "B-2", days: ["Mon"], start: "11:05", end: "12:00" }] });
  const at = (time, day = "2027-01-18") => o.classNow(config, new Date(`${day}T${time}:00`));
  assert.deepEqual([at("09:40"), at("09:52"), at("10:58"), at("11:02"), at("11:30"), at("12:00")], ["", "A-1", "A-1", "B-2", "B-2", ""]);
  assert.equal(at("10:30", "2027-01-19"), "");
  assert.equal(at("10:30", "2027-06-07"), "");
});

test("transcripts are grouped into timed paragraphs", () => {
  const seg = (from, to, text) => ({ offsets: { from: from * 1000, to: to * 1000 }, text });
  const parts = l.paragraphs([seg(0, 5, " Hello."), seg(5, 31, " More"), seg(31, 33, " words."), seg(33, 35, " New part."), seg(50, 52, " After a gap."), seg(52, 53, " ")]);
  assert.deepEqual(parts, [{ at: 0, text: "Hello. More words." }, { at: 33, text: "New part." }, { at: 50, text: "After a gap." }]);
  assert.deepEqual(l.paragraphs([seg(0, 28, "One long"), seg(28, 38, "start. Then x")]), [{ at: 0, text: "One long start." }, { at: 32.6, text: "Then x" }]);
  assert.match(l.transcriptText("STG-242", parts), /\[00:33\] New part\./);
  assert.match(l.transcriptText("STG-242", []), /No speech was found/);
  assert.equal(l.clock(3725), "1:02:05");
});

test("related notes rank by topic words, day and lecture number", () => {
  const lecture = { text: "Trusses and the method of joints. Every truss member is in tension or compression.", date: "2027-01-22", lecture: "6" };
  const files = [
    { path: "grocery.txt", text: "milk eggs bread", date: "", lecture: "" },
    { path: "truss.txt", text: "Truss joint tension compression", date: "", lecture: "" },
    { path: "board.jpg", text: "", date: "2027-01-22", lecture: "6" },
    { path: "other.txt", text: "Friction and compression today in lecture", date: "2027-01-25", lecture: "7" },
  ];
  const found = l.rankRelated(lecture, files);
  assert.deepEqual(found.map((f) => f.path).sort(), ["board.jpg", "truss.txt"]);
  assert.equal(found.find((f) => f.path === "board.jpg").why, "same day; lecture 6");
  assert.match(found.find((f) => f.path === "truss.txt").why, /both mention .*truss/);
});

test("a lecture's own transcript isn't one of its related files", async (t) => {
  const { root, lectures } = setup(t);
  const id = "11111111-1111-1111-1111-111111111111", course = path.join(root, "DAJ", "STG-242"), file = (...p) => path.join(course, ...p);
  for (const d of ["Audio", "Transcripts", "Notes"]) fs.mkdirSync(file(d), { recursive: true });
  const said = "The method of joints: every truss member is in tension or compression.";
  for (const [d, n] of [["Transcripts", "STG-242L6-Lecture-01-22.txt"], ["Transcripts", "STG-242L5-Lecture-01-20.txt"], ["Notes", "joints.txt"]]) fs.writeFileSync(file(d, n), said);
  const dir = path.join(root, "data", "lectures", id);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, "lecture.json"), JSON.stringify({ id, startedAt: Date.now(), state: "done", course: "STG-242", date: "2027-01-22", lecture: "6", audio: file("Audio", "STG-242L6-Lecture-01-22.wav"), transcript: file("Transcripts", "STG-242L6-Lecture-01-22.txt") }));
  fs.writeFileSync(path.join(dir, "parts.json"), JSON.stringify([{ text: said }]));
  const { files } = await lectures.related(id);
  assert.ok(files.length && !files.some((f) => /L6/.test(f.path)), JSON.stringify(files));
});

const { DAJ_SPEECH: dir, DAJ_SPEECH_WAV: wav } = process.env;
test("real speech becomes a transcript, and an interrupted one continues", { skip: !dir || !wav }, async (t) => {
  const speech = { exe: path.join(dir, "whisper-cli.exe"), model: path.join(dir, "ggml-small.en-q5_1.bin"), vad: path.join(dir, "ggml-silero-v6.2.0.bin") };
  const { make, lectures } = setup(t, { speech });
  const sound = fs.readFileSync(wav);
  const audio = sound.subarray(sound.indexOf("data") + 8);
  const { id } = await lectures.start();
  for (let i = 0; i < audio.length; i += 960000) await lectures.append(id, i, audio.subarray(i, Math.min(audio.length, i + 960000)));
  const saved = await lectures.finish(id, { course: "STG-242", lecture: "6" });
  const notes = path.join(path.dirname(path.dirname(saved.audio)), "Notes");
  fs.mkdirSync(notes);
  fs.writeFileSync(path.join(notes, "joints.txt"), "Method of joints: truss members in tension or compression");
  await until(lectures, id, ["transcribing"]);
  await new Promise((r) => setTimeout(r, 700));
  lectures.close();
  await new Promise((r) => setTimeout(r, 1000));
  const reopened = make();
  await reopened.resume();
  const done = await until(reopened, id, ["done", "failed"]);
  assert.equal(done.state, "done", done.error);
  assert.equal(done.transcript, path.join(path.dirname(saved.audio), "..", "Transcripts", path.basename(saved.audio).replace(/wav$/, "txt")));
  assert.match(fs.readFileSync(done.transcript, "utf8"), /method of joints/i);
  assert.match((await reopened.related(id)).files[0].path, /joints\.txt/);
  assert.ok(!fs.existsSync(path.join(path.dirname(path.dirname(notes)), "audio.wav")));
});

test("saved lectures can be cleared from the list and brought back, but busy ones can't", async (t) => {
  const { root, make } = setup(t);
  const lectures = make();
  const dir = path.join(root, "data", "lectures");
  const ids = ["11111111-1111-1111-1111-111111111111", "22222222-2222-2222-2222-222222222222"];
  for (const [i, state] of [[0, "done"], [1, "recording"]]) {
    fs.mkdirSync(path.join(dir, ids[i]), { recursive: true });
    fs.writeFileSync(path.join(dir, ids[i], "lecture.json"), JSON.stringify({ id: ids[i], startedAt: Date.now() - i, state }));
  }
  assert.deepEqual(await lectures.hide([...ids, "../x", 5]), { changed: 1 });
  const list = await lectures.list();
  assert.deepEqual(list.map((m) => [m.id, !!m.hidden]).sort(), [[ids[0], true], [ids[1], false]]);
  assert.deepEqual(await lectures.hide([ids[0]], false), { changed: 1 });
  assert.equal((await lectures.list()).some((m) => m.hidden), false);
  lectures.close?.();
});
