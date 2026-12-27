// The first five minutes: a new student opens DAJ without an AI model, and gets it with one button inside DAJ.
"use strict";
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("node:fs"), os = require("node:os"), path = require("node:path"), crypto = require("node:crypto");
const { createEngine } = require("../engine");
const { createCatalog, MODELS } = require("../catalog");

const temp = (t) => { const dir = fs.mkdtempSync(path.join(os.tmpdir(), "daj-model-")); t.after(() => fs.rmSync(dir, { recursive: true, force: true })); return dir; };
const engineFor = (dir) => createEngine({ exe: process.execPath, modelsDir: dir, logFile: path.join(dir, "log.txt") });

test("DAJ gets its own model by itself: both parts, checked, and it carries on after a break", async (t) => {
  const dir = temp(t), real = globalThis.fetch, own = MODELS.find((m) => m.own), before = { ...own };
  t.after(() => { globalThis.fetch = real; Object.assign(own, before); });
  assert.deepEqual(own.files.map((f) => f.name), ["mmproj.gguf", "qwen3.5-4b.gguf"], "the model itself comes last, so it's only there when everything is");
  assert.equal(own.size, own.files.reduce((n, f) => n + f.size, 0));
  // small stand-ins with their own fingerprints, from a pretend download server
  const parts = { "mmproj.gguf": Buffer.from("reads pictures"), "qwen3.5-4b.gguf": Buffer.from("answers questions") };
  own.files = own.files.map((f) => ({ name: f.name, size: parts[f.name].length, hash: crypto.createHash("sha256").update(parts[f.name]).digest("hex") }));
  own.size = own.files.reduce((n, f) => n + f.size, 0);
  let broken = true;
  const asked = [];
  globalThis.fetch = async (url) => {
    const f = own.files.find((x) => String(url).endsWith(`/qwen3.5/blobs/sha256:${x.hash}`));
    asked.push(f.name);
    if (f.name === "qwen3.5-4b.gguf" && broken) return new Response("", { status: 503 });
    return new Response(parts[f.name]);
  };
  let changed = 0;
  const catalog = createCatalog({ dir, onChange: () => { changed++; } }), engine = engineFor(dir);
  const now = () => catalog.view().find((m) => m.own);
  const until = async (done) => { for (let i = 0; i < 200 && !done(now()); i++) await new Promise((r) => setTimeout(r, 10)); return now(); };

  catalog.get(own.id);
  const stopped = await until((m) => m.error);
  assert.match(stopped.error, /Download again to carry on/);
  assert.equal(stopped.installed, false);
  assert.equal(stopped.done, parts["mmproj.gguf"].length, "the bar shows both parts together");
  assert.deepEqual(engine.models(), [], "a folder with only the picture part isn't a model yet");

  broken = false; asked.length = 0;
  catalog.get(own.id);
  assert.equal((await until((m) => m.installed)).installed, true);
  assert.deepEqual(asked, ["qwen3.5-4b.gguf"], "the finished part isn't downloaded twice");
  assert.deepEqual(engine.models(), ["qwen3.5-4b"]);
  assert.equal(changed, 1);
  for (const [name, body] of Object.entries(parts)) assert.deepEqual(fs.readFileSync(path.join(dir, own.id, name)), body);
  assert.ok(!("files" in now()) && !("hash" in now()), "the page doesn't need the fingerprints");
});

test("without a model, DAJ says what to do", async (t) => {
  await assert.rejects(engineFor(temp(t)).ensure(), /isn't on this computer yet.*Download/);
});

test("the first page starts with one Download button, shows how far it is, and steps aside when the model is there", async () => {
  const read = (f) => fs.readFileSync(path.join(__dirname, "..", "public", f), "utf8");
  const html = read("index.html");
  assert.ok(html.indexOf('id="setupCard"') < html.indexOf('id="firstModel"') && html.indexOf('id="firstModel"') < html.indexOf('id="today"'), "above everything else on the page");

  // the real models.js on a tiny pretend page
  const own = { id: "qwen3.5-4b", own: true, name: "Qwen 3.5 4B", maker: "Alibaba", license: "Apache 2.0", about: "", size: 3324162336, installed: false, downloading: false, done: 0, error: "" };
  const other = { ...own, id: "phi4-mini", own: undefined, name: "Phi-4 mini", installed: true };
  const page = {}, sent = [], el = (id) => (page[id] ||= { innerHTML: "", hidden: null, on: {}, classList: { toggle: (_, v) => { page[id].hidden = v; } }, addEventListener: (name, f) => { page[id].on[name] = f; } });
  let refreshed = 0, tick;
  const api = async (url, o) => { if (o) { sent.push(JSON.parse(o.body)); own.downloading = true; own.done = 1662081168; } return { models: [{ ...own }, other] }; };
  new Function("$", "api", "esc", "refreshStatus", "confirm", "setTimeout", "clearTimeout", read("models.js"))(el, api, String, () => { refreshed++; }, () => true, (f) => { tick = f; }, () => {});
  const settled = () => new Promise((r) => setImmediate(r));
  await settled();
  assert.match(page.firstModel.innerHTML, /Qwen 3\.5 4B[\s\S]*btn-primary[^>]*>Download \(3\.3 GB\)/);
  assert.equal(page.retry.hidden, true, "one button, not two");
  assert.equal(refreshed, 0, "looking at the list for the first time changes nothing");

  const button = { dataset: { modelAct: "get" }, closest: (s) => (s === "[data-model-act]" ? button : { dataset: { id: "qwen3.5-4b" } }) };
  await page.firstModel.on.click({ target: button });
  assert.deepEqual(sent, [{ id: "qwen3.5-4b", action: "get" }]);
  assert.match(page.firstModel.innerHTML, /width:50\.0%[\s\S]*1\.7 GB of 3\.3 GB/);

  const before = refreshed;
  Object.assign(own, { downloading: false, installed: true });
  await tick();
  assert.equal(page.firstModel.innerHTML, "");
  assert.equal(page.retry.hidden, false);
  assert.equal(refreshed, before + 1, "DAJ connects to the new model by itself");
  assert.equal(page.moreModels.innerHTML.match(/Delete it/g).length, 1, "only the other one: nobody deletes DAJ's own model by accident");

  // The page for sorting files opens by itself for someone new, but not on top of the Download button.
  const opens = (models, classes) => {
    let opened = false;
    new Function("state", "window", "$", `${read("intro.js").match(/const openManager = .*/)[0]}\nopenManager();`)({ status: { models } }, { courseChoices: () => classes }, () => ({ classList: { contains: () => true }, click: () => { opened = true; } }));
    return opened;
  };
  assert.equal(opens([], []), false);
  assert.equal(opens(["qwen3.5-4b"], []), true);
  assert.equal(opens(["qwen3.5-4b"], ["EEE-202"]), false);
});

test("someone new can save their first classes right away: DAJ knows the semester and suggests the Downloads folder", () => {
  const o = require("../organizer"), day = (s) => new Date(`${s}T12:00:00`);
  for (const [date, name] of [["2027-01-04", "Spring Semester - 2027"], ["2027-05-31", "Spring Semester - 2027"], ["2027-06-01", "Summer Semester - 2027"], ["2027-08-01", "Fall Semester - 2027"],
    ["2026-12-20", "Fall Semester - 2026"], ["2026-12-21", "Spring Semester - 2027"]]) assert.equal(o.semesterOn(day(date)), name, date);
  const classes = [{ code: "BIO-201", name: "Anatomy" }];
  assert.equal(o.normalizeConfig({ classes }).semester, o.semesterOn(new Date()));
  assert.equal(o.normalizeConfig({ classes, semester: "Winter - 2027" }).semester, "Winter - 2027", "a name you gave stays");
  assert.equal(o.normalizeConfig({ classes: [{ code: "BIO-201", name: "Anatomy", semester: "Fall Semester - 2025" }] }).semester, "", "older classes don't need one");
  assert.equal(o.normalizeConfig({ classes: [{ code: "Robot", project: true }] }).semester, "", "projects don't either");

  const page = fs.readFileSync(path.join(__dirname, "../public/organizer.js"), "utf8");
  const usualInbox = new Function(`${page.match(/const usualInbox = .*/)[0]}\nreturn usualInbox;`)();
  assert.equal(usualInbox({ inbox: "", destination: "C:\\Users\\you\\Downloads\\DAJ" }), "C:\\Users\\you\\Downloads");
  assert.equal(usualInbox({ inbox: "", destination: "/home/you/Downloads/DAJ" }), "/home/you/Downloads");
  assert.equal(usualInbox({ inbox: "", destination: "D:\\School" }), "", "only a suggestion for someone who changed nothing yet");
  assert.equal(usualInbox({ inbox: "D:\\Mail", destination: "C:\\Users\\you\\Downloads\\DAJ" }), "D:\\Mail");
  assert.doesNotMatch(page, /Name the semester in step 1 first/);
});

test("the web page gives each computer the right file, and a phone gets the link for the laptop", () => {
  const page = fs.readFileSync(path.join(__dirname, "../docs/index.html"), "utf8");
  const pick = new Function(`${page.match(/  function pick[\s\S]*?\n  }\n/)[0]}\nreturn pick;`)();
  const files = ["checksums.txt", "DAJ-0.5.0-app.zip", "DAJ-0.5.0-linux-app.tar.gz", "DAJ-0.5.0-linux.AppImage", "DAJ-0.5.0-linux.deb", "DAJ-0.5.0-mac.zip", "DAJ-0.5.0-windows.zip", "update.json"]
    .map((name) => ({ name, size: 719e6, browser_download_url: `https://x/${name}` }));
  const agent = { windows: "Mozilla/5.0 (Windows NT 10.0; Win64; x64)", mac: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", linux: "Mozilla/5.0 (X11; Linux x86_64)", chromebook: "Mozilla/5.0 (X11; CrOS x86_64 14541.0.0)",
    iphone: "Mozilla/5.0 (iPhone; CPU iPhone OS 19_0 like Mac OS X)", android: "Mozilla/5.0 (Linux; Android 15; Pixel 9)" };
  assert.deepEqual(pick(agent.windows, false, files).slice(0, 2), ["Download for Windows (719 MB)", "https://x/DAJ-0.5.0-windows.zip"]);
  assert.equal(pick(agent.windows, true, files)[1], "https://x/DAJ-0.5.0-windows.zip", "a laptop with a touch screen is still a laptop");
  assert.equal(pick(agent.mac, false, files)[1], "https://x/DAJ-0.5.0-mac.zip");
  assert.equal(pick(agent.linux, false, files)[1], "https://x/DAJ-0.5.0-linux.deb");
  assert.match(pick(agent.chromebook, false, files)[1], /chromebook\.md$/);
  for (const [a, touch] of [[agent.iphone, true], [agent.android, true], [agent.mac, true]]) assert.match(pick(a, touch, files)[1], /^mailto:\?.*body=https%3A%2F%2Fdanieltakesgoodcare-ops\.github\.io%2Fdaj%2F$/); // the last one is an iPad
  assert.equal(pick(agent.mac, false, files.slice(0, 3)), null, "no Mac file in this release: the button keeps leading to the list");
  assert.ok(page.indexOf('id="get"') < page.indexOf("<video"), "the button comes before the videos");
});
