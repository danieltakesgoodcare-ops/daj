// iPhone import checks. The dates are in the past because DAJ uses the earlier of a photo's created and changed times.
// A normal folder laid out like an iPhone stands in for the phone, so nothing needs to be plugged in.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const o = require("../organizer");
const { createPhone, FOLDER } = require("../phone");

const skip = process.platform !== "win32";

function setup(t, patch = {}) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "daj-phöne-")));
  const phone = path.join(root, "phone");
  const inbox = path.join(root, "inbox");
  const data = path.join(root, "data");
  for (const d of [phone, inbox, data]) fs.mkdirSync(d);
  const config = o.normalizeConfig({
    inbox, destination: path.join(root, "DAJ"), semester: "Spring", semesterStart: "2026-01-12", semesterEnd: "2026-05-01",
    classes: [{ code: "STG-242", name: "Statics", days: ["Mon", "Wed", "Fri"], start: "10:00", end: "11:15" }], ...patch,
  });
  const p = createPhone({ dir: data, getConfig: async () => config, root: phone });
  t.after(async () => { p.close(); await new Promise((r) => setTimeout(r, 300)); fs.rmSync(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 100 }); });
  const add = (rel, when, text = rel) => {
    const file = path.join(phone, "Internal Storage", rel);
    fs.mkdirSync(path.dirname(file), { recursive: true });
    fs.writeFileSync(file, text);
    fs.utimesSync(file, new Date(when), new Date(when));
    return file;
  };
  return { root, phone, inbox, data, config, p, add };
}
const snapshot = (dir) => fs.readdirSync(dir, { recursive: true }).sort().map((rel) => { const st = fs.statSync(path.join(dir, rel)); return `${rel}|${st.isFile() ? `${st.size}|${st.mtimeMs}` : ""}`; });
const week = { from: "2026-01-19", to: "2026-01-25" };

test("lists photos in the dates, matches class times, and copies only approved ones", { skip }, async (t) => {
  const { phone, inbox, data, p, add } = setup(t);
  add("202601_a/IMG_0001.HEIC", "2026-01-23T10:15:00");
  add("202601_a/IMG_0002.JPG", "2026-01-23T19:00:00");
  add("202601_a/IMG_0003.MOV", "2026-01-23T10:16:00");
  add("202601_a/IMG_0004.HEIC", "2026-01-26T10:16:00");
  add("202512_a/IMG_0009.HEIC", "2026-01-23T10:17:00"); // a month folder outside the dates is skipped
  add("DCIM/100APPLE/IMG_0001.HEIC", "2026-01-21T10:30:00", "a different photo");
  const before = snapshot(phone);
  const found = await p.look(week);
  assert.deepEqual(found.photos.map((x) => [x.name, x.taken, x.course, x.had]), [
    ["IMG_0002.JPG", "2026-01-23T19:00:00", "", false], ["IMG_0001.HEIC", "2026-01-23T10:15:00", "STG-242", false], ["IMG_0001.HEIC", "2026-01-21T10:30:00", "STG-242", false]]);
  assert.deepEqual(fs.readdirSync(inbox), []);

  const ids = found.photos.filter((x) => x.course).map((x) => x.id);
  const summary = await p.copy(ids);
  assert.deepEqual([summary.copied, summary.failed], [2, 0]);
  const folder = path.join(inbox, FOLDER);
  assert.deepEqual(fs.readdirSync(folder).sort(), ["IMG_0001-2.HEIC", "IMG_0001.HEIC"]);
  assert.deepEqual(new Set(fs.readdirSync(folder).map((f) => fs.readFileSync(path.join(folder, f), "utf8"))), new Set(["202601_a/IMG_0001.HEIC", "a different photo"]));
  assert.equal(fs.statSync(path.join(folder, "IMG_0001.HEIC")).mtime.getTime(), new Date("2026-01-23T10:15:00").getTime());
  assert.deepEqual(snapshot(phone), before);
  assert.ok(!fs.existsSync(path.join(data, "phone-temp")));

  const again = await p.look(week);
  assert.equal(again.photos.filter((x) => x.had).length, 2);
  const repeat = await p.copy(again.photos.filter((x) => x.had).map((x) => x.id));
  assert.equal(repeat.failed, 0);
  assert.equal(repeat.copied, 0);
  assert.equal(fs.readdirSync(folder).length, 2);
});

test("stopping, old lists, and a missing phone are handled", { skip }, async (t) => {
  const { phone, inbox, p, add } = setup(t);
  await assert.rejects(p.look(week), /not its photos/);
  add("202601_a/IMG_0001.HEIC", "2026-01-23T10:15:00");
  add("202601_a/IMG_0002.HEIC", "2026-01-23T10:16:00");
  await assert.rejects(p.look({ from: "2026-01-25", to: "2026-01-19" }), /after the last/);
  await assert.rejects(p.look({ from: "x; calc", to: "2026-01-19" }), /both dates/);
  const { photos } = await p.look(week);
  await assert.rejects(p.copy([]), /at least one/);
  await assert.rejects(p.copy([99]), /out of date/);
  let done = 0;
  const stopped = await p.copy(photos.map((x) => x.id), () => { done++; }, () => done >= 1);
  assert.deepEqual([stopped.copied, stopped.notStarted], [1, 1]);
  fs.unlinkSync(path.join(phone, "Internal Storage", "202601_a", "IMG_0002.HEIC"));
  fs.unlinkSync(path.join(phone, "Internal Storage", "202601_a", "IMG_0001.HEIC"));
  p.close();
  await assert.rejects(p.copy([0]), /timed out/);
  assert.equal(fs.readdirSync(path.join(inbox, FOLDER)).length, 1);
});

test("setup problems are explained before the phone is touched", { skip }, async (t) => {
  const none = setup(t, { classes: [] });
  await assert.rejects(none.p.look(week), /steps 1 and 2/);
  const clash = setup(t);
  clash.config.destination = path.join(clash.inbox, FOLDER);
  await assert.rejects(clash.p.look(week), /something else/);
});

test("HEIC photos give their date taken", () => {
  const tiff = Buffer.alloc(80);
  tiff.write("MM\0*", 0, "latin1");
  tiff.writeUInt32BE(8, 4);
  tiff.writeUInt16BE(1, 8); // one entry: pointer to the photo details
  tiff.writeUInt16BE(0x8769, 10); tiff.writeUInt16BE(4, 12); tiff.writeUInt32BE(1, 14); tiff.writeUInt32BE(26, 18);
  tiff.writeUInt16BE(1, 26);
  tiff.writeUInt16BE(0x9003, 28); tiff.writeUInt16BE(2, 30); tiff.writeUInt32BE(20, 32); tiff.writeUInt32BE(50, 36);
  tiff.write("2027:01:22 10:15:30\0", 50, "latin1");
  const heic = Buffer.concat([Buffer.from("\0\0\0\x18ftypheic", "latin1"), Buffer.alloc(5000, 1), Buffer.from("Exif\0\0", "latin1"), Buffer.alloc(20, 2), Buffer.from("Exif\0\0", "latin1"), tiff]);
  assert.deepEqual(o.heicDate(heic), { date: "2027-01-22", minutes: 615, source: "photo" });
  assert.equal(o.heicDate(heic.subarray(0, 5060)), null);
  assert.equal(o.heicDate(Buffer.from("not a photo Exif\0\0MM")), null);
});
