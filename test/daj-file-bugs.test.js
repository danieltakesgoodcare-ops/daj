// Five file bugs that were in DAJ 0.10.0.
process.env.TZ = "America/New_York"; // bug 5 only shows where the clock changes, so not in Arizona
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), os = require("node:os"), path = require("node:path"), { Readable } = require("node:stream");
const o = require("../organizer");
const CLASSES = [{ code: "EEE-302", name: "Electromagnetics", days: ["Mon", "Wed"], start: "14:00", end: "15:15" }];
function folders(t) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), "daj-bug-")));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const d of ["in", "out"]) fs.mkdirSync(path.join(root, d));
  return { root, config: o.normalizeConfig({ inbox: path.join(root, "in"), destination: path.join(root, "out"), semester: "Spring Semester - 2027", semesterStart: "2027-01-04", semesterEnd: "2027-04-25", layout: "weeks", classes: CLASSES }) };
}
const put = (c, name, text, day) => o.fileInto(c, "EEE-302", name, Readable.from([Buffer.from(text)]), day).then((r) => r.path.split(path.sep).slice(2).join("/"));

test("two devices that save a file with the same name at the same moment both keep their file", async (t) => {
  const { root, config } = folders(t);
  await put(config, "seed.txt", "seed", "2027-01-05");
  const said = (await Promise.allSettled([1, 2, 3, 4, 5].map((n) => put(config, "scan.pdf", `page ${n}`, "2027-01-05")))).filter((r) => r.status === "fulfilled").length;
  const kept = fs.readdirSync(path.join(root, "out"), { recursive: true }).filter((f) => f.endsWith(".pdf")).length;
  assert.deepEqual({ said, kept }, { said: 5, kept: 5 }, `DAJ said ${said} of 5 were saved, ${kept} are there`);
});
test("when the last step of saving fails, no empty file is left behind", async (t) => {
  const { root, config } = folders(t), fsp = fs.promises;
  t.mock.method(fsp, "rename", async () => { throw new Error("locked"); });
  await assert.rejects(put(config, "scan.pdf", "page", "2027-01-05"), /locked/);
  assert.deepEqual(fs.readdirSync(path.join(root, "out"), { recursive: true, withFileTypes: true }).filter((f) => f.isFile()), []);
});
test("'Week 1 slides.pdf' posted before the first week still goes in Week 1", async (t) => {
  const { config } = folders(t);
  assert.match(await put({ ...config, layout: "types" }, "Week 1 slides.pdf", "y", "2027-01-02"), /^Slides\//, "folders by type stay by type");
  assert.match(await put(config, "Week 1 slides.pdf", "x", "2027-01-02"), /^Week 1\//);
});
test("a Sunday after the clock change is in the right week", async (t) => {
  const { config } = folders(t);
  assert.match(await put(config, "notes.txt", "x", "2027-03-21"), /^Week 12\//);
});
test("a Squid note with new pages is not left out without a word", async (t) => {
  const { root, config } = folders(t), home = path.join(root, "out", "Spring Semester - 2027", "EEE-302", "My Squid notes");
  fs.mkdirSync(home, { recursive: true }); fs.mkdirSync(path.join(root, "in/Squid/PDFs/x"), { recursive: true });
  fs.writeFileSync(path.join(home, "Lab.pdf"), "old notes"); fs.writeFileSync(path.join(root, "in/Squid/PDFs/x/Lab.pdf"), "old notes and two new pages");
  const plan = await o.makePlan(config, [{ path: "Squid/PDFs/x/Lab.pdf", course: "EEE-302", kind: "notes", date: "2027-01-05", dateSource: "file" }]);
  assert.equal(plan.entries.length, 1);
});
test("Google Docs shortcuts are not copied as if they were documents", async (t) => {
  const { config } = folders(t);
  await assert.rejects(put(config, "Essay.gdoc", '{"doc_id":"x"}', "2027-01-05"), /doesn't organize/);
});
