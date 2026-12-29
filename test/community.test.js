// The community server: packs by course, nobody's name, and your files leave when you do.
"use strict";
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("fs"), os = require("os"), path = require("path");
const { createCommunity, courseOf } = require("../community/server");
const OWNER = "o".repeat(30), PDF = (s) => Buffer.from(`%PDF-1.7 ${s}`);
async function open(t, more = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "daj-com-")), s = await createCommunity({ dir, ownerKey: OWNER, ...more });
  await new Promise((r) => s.listen(0, "127.0.0.1", r));
  t.after(() => new Promise((r) => { s.closeAllConnections(); s.close(() => { fs.rmSync(dir, { recursive: true, force: true }); r(); }); }));
  const call = async (who, method, p, body) => { const r = await fetch(`http://127.0.0.1:${s.address().port}${p}`, { method, body, headers: who ? { Authorization: `Bearer ${who}` } : {} }); const b = Buffer.from(await r.arrayBuffer()); let j = null; try { j = JSON.parse(b); } catch {} return { status: r.status, j, b }; };
  const join = async () => (await call("", "POST", "/join")).j.code;
  return { dir, call, join };
}
test("course codes written in different ways are one pack", () => {
  assert.equal(courseOf("ese 374"), "ESE-374"); assert.equal(courseOf("ESE374"), "ESE-374"); assert.equal(courseOf("ESE-374L"), "ESE-374L");
  for (const bad of ["../x", "", "General", "ESE-374/.."]) assert.throws(() => courseOf(bad));
});
test("files wait for the owner, then everybody sees one pack and nobody sees whose they are", async (t) => {
  const { dir, call, join } = await open(t), a = await join(), b = await join();
  const one = await call(a, "POST", "/packs/ese374?name=HW%201.pdf&year=2025", PDF("a"));
  assert.equal(one.j.waiting, true);
  await call(b, "POST", "/packs/ESE-374?name=Notes.pdf", PDF("b"));
  assert.deepEqual((await call(b, "GET", "/packs")).j, []);
  assert.equal((await call(b, "GET", `/files/${one.j.id}`)).status, 404);
  assert.equal((await call(b, "PATCH", `/files/${one.j.id}`, '{"ok":true}')).status, 404, "a member can't let files in");
  for (const f of (await call(OWNER, "GET", "/waiting")).j) await call(OWNER, "PATCH", `/files/${f.id}`, '{"ok":true}');
  const pack = await call(b, "GET", "/packs/ESE%20374");
  assert.deepEqual(pack.j.files.map((f) => [f.name, f.year]), [["HW 1.pdf", 2025], ["Notes.pdf", null]]);
  assert.ok(!/"by"|sha/.test(pack.b.toString()));
  assert.ok((await call(b, "GET", `/files/${one.j.id}`)).b.equals(PDF("a")));
  const kept = fs.readFileSync(path.join(dir, "community.json"), "utf8");
  assert.ok(!kept.includes(a) && !kept.includes(b), "member codes are never stored");
});
test("unticking the box takes your files out, and only yours", async (t) => {
  const { dir, call, join } = await open(t, { review: false }), a = await join(), b = await join();
  await call(a, "POST", "/packs/ESE-374?name=Same.pdf", PDF("same")); await call(b, "POST", "/packs/ESE-374?name=Same.pdf", PDF("same"));
  await call(a, "POST", "/packs/MAT-345?name=Mine.pdf", PDF("mine"));
  assert.equal((await call(a, "DELETE", "/mine?course=MAT-345")).j.removed, 1);
  assert.equal(fs.readdirSync(path.join(dir, "files")).length, 1, "the bytes are gone too");
  assert.equal((await call(a, "DELETE", "/mine")).j.removed, 1);
  const left = (await call(b, "GET", "/packs/ESE-374")).j.files;
  assert.equal(left.length, 1); assert.ok((await call(b, "GET", `/files/${left[0].id}`)).b.equals(PDF("same")));
  assert.equal((await call(a, "DELETE", `/files/${left[0].id}`)).status, 403);
});
test("tests, answer keys, programs and fakes are refused, and strangers get nothing", async (t) => {
  const { call, join } = await open(t, { review: false }), a = await join();
  for (const n of ["Exam 1.pdf", "HW 2 solutions.pdf", "Course Text Book.pdf", "run.exe", "page.html", "x"]) assert.equal((await call(a, "POST", `/packs/ESE-374?name=${encodeURIComponent(n)}`, PDF("x"))).status, 400, n);
  assert.equal((await call(a, "POST", "/packs/ESE-374?name=fake.pdf", "MZ program")).status, 400);
  assert.equal((await call(a, "POST", "/packs/ESE-374?name=big.txt", Buffer.alloc(41 * 1024 * 1024))).status, 413);
  for (const p of ["/packs", "/mine", "/waiting"]) assert.equal((await call("wrong", "GET", p)).status, 401);
  assert.equal((await call(a, "GET", "/waiting")).status, 404);
});
test("a reported file is hidden at once, and the owner can put it back, move it or delete it", async (t) => {
  const { call, join } = await open(t, { review: false }), a = await join(), b = await join(), id = (await call(a, "POST", "/packs/ESE-374?name=Lab.pdf", PDF("l"))).j.id;
  await call(b, "POST", `/files/${id}/report`);
  assert.deepEqual((await call(b, "GET", "/packs/ESE-374")).j.files, []);
  await call(OWNER, "PATCH", `/files/${id}`, '{"ok":true,"course":"ESE-375","name":"Lab 1.pdf"}');
  assert.equal((await call(b, "GET", "/packs/ESE-375")).j.files[0].name, "Lab 1.pdf");
  assert.equal((await call(OWNER, "DELETE", `/files/${id}`)).status, 200);
  assert.deepEqual((await call(a, "GET", "/mine")).j, []);
});
test("it won't start without a real owner key", async () => { await assert.rejects(createCommunity({ dir: os.tmpdir(), ownerKey: "short" }), /OWNER_KEY/); });

test("DAJ's side: nothing goes out before you agree, the packs come in view-only, and turning it off takes your files back", async (t) => {
  const { createCommunity: side } = require("../community"), { createShared } = require("../shared"), { createClassLinks } = require("../classlink");
  const { call } = await open(t, { review: false }), root = fs.mkdtempSync(path.join(os.tmpdir(), "daj-side-")); t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const person = (who, files, made = []) => {
    const d = path.join(root, who); fs.mkdirSync(d); for (const [n, x] of Object.entries(files)) fs.writeFileSync(path.join(d, n), x);
    const shared = createShared({ dir: path.join(d, "shared") }), { screen } = createClassLinks({ shared, read: async (f) => fs.readFileSync(f, "utf8") });
    const hub = (u, o) => call(o.headers.Authorization?.slice(7) || "", o.method, new URL(u).pathname + new URL(u).search, o.body).then((r) => new Response(r.b, { status: r.status }));
    return { d, shared, c: side({ file: path.join(d, "community.json"), address: "http://hub", classes: async () => [{ code: "ESE-374", name: "Design" }, { code: "My project", name: "" }], list: async (code) => (code === "ESE-374" ? fs.readdirSync(d).filter((n) => /\.(md|pdf)$/.test(n)).map((n) => ({ full: path.join(d, n), path: n })) : []), made: async () => made, screen, shared, get: hub }) };
  };
  const amy = person("amy", { "Week 1.md": "Notes by Amy Lopez on ANOVA", "HW 1.pdf": "%PDF-1.7 Amy Lopez", "HW 2.pdf": "%PDF-1.7 clean", "Quiz 1.pdf": "%PDF-1.7 quiz" }, [{ title: "ANOVA guide", markdown: "# ANOVA for Amy Lopez" }]), bo = person("bo", {});
  assert.deepEqual([(await amy.c.state()).send, (await amy.c.state()).receive], [false, false]);
  await assert.rejects(amy.c.set({ send: true }), /terms/);
  await amy.c.set({ send: true, agree: true, names: "Amy Lopez" });
  const r = await amy.c.sync();
  assert.equal(r.sent, 3); assert.deepEqual(r.left.map((x) => x.path).sort(), ["HW 1.pdf", "Quiz 1.pdf"]);
  assert.equal((await amy.c.sync()).sent, 0, "nothing is sent twice");
  await bo.c.set({ receive: true }); assert.equal((await bo.c.sync()).got, 3);
  const [p] = await bo.shared.list(); assert.equal(p.title, "ESE-374 content pack"); assert.equal(p.viewOnly, true);
  const text = fs.readdirSync(path.join(bo.d, "shared", p.id, "files")).map((n) => fs.readFileSync(path.join(bo.d, "shared", p.id, "files", n), "utf8")).join(); assert.ok(!/Amy|Lopez/.test(text)); assert.match(text, /ANOVA/);
  fs.rmSync(path.join(amy.d, "HW 2.pdf")); await amy.c.sync(); await bo.c.sync();
  assert.deepEqual(fs.readdirSync(path.join(bo.d, "shared", p.id, "files")).sort(), ["ANOVA guide.md", "Week 1.md"], "a file you delete leaves the pack");
  await amy.c.set({ send: false }); await bo.c.sync(); assert.deepEqual(await bo.shared.list(), [], "unticking takes everything out");
  await bo.c.set({ receive: false });
});
