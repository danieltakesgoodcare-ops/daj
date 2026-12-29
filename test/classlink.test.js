// Class links: the real files, unchanged, in one locked file that only the link opens.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const os = require("os");
const path = require("path");
const { createShared } = require("../shared");
const c = require("../classlink");

const DRIVE = "https://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz012345/view?usp=sharing";
const answer = (buf, status = 200) => async (url) => { answer.url = url; return new Response(buf, { status }); };
function room(t) { const root = fs.mkdtempSync(path.join(os.tmpdir(), "daj-class-")); t.after(() => fs.rmSync(root, { recursive: true, force: true })); return root; }

test("files come out exactly as they went in, and only with the right key", () => {
  const pdf = Buffer.from("%PDF-1.7 \u0000 made up"), l = c.lock({ title: "Circuits", code: "EEE-202" }, [{ path: "Homework/HW 1.pdf", bytes: pdf }, { path: "../../evil.txt", bytes: Buffer.from("x") }, { path: "run.exe", bytes: pdf }]);
  assert.equal(l.files, 2, "programs are never shared");
  const u = c.unlock(l.file, l.key);
  assert.deepEqual(u.files.map((f) => f.path), ["Homework/HW 1.pdf", "evil.txt"]);
  assert.ok(u.files[0].bytes.equals(pdf));
  assert.ok(!l.file.includes("made up") && !l.file.includes("Circuits"), "nothing readable is stored");
  assert.throws(() => c.unlock(l.file, "A".repeat(43)), /doesn't open/);
  const bad = Buffer.from(l.file); bad[bad.length - 1] ^= 1;
  assert.throws(() => c.unlock(bad, l.key), /doesn't open/);
  assert.throws(() => c.unlock(Buffer.from("<html>sign in</html>".repeat(5)), l.key), /isn't a DAJ class/);
});

test("a link only ever points at Google Drive or Dropbox", () => {
  const key = "k".repeat(43), link = c.makeLink({ at: DRIVE, key, title: "Circuits" });
  assert.ok(link.startsWith(`${c.PAGE}#`));
  assert.equal(c.readLink(link).g, "1AbCdEfGhIjKlMnOpQrStUvWxYz012345");
  assert.equal(c.readLink(link.replace(`${c.PAGE}#`, "daj://class/")).key, key);
  assert.ok(c.readLink(c.makeLink({ at: "https://www.dropbox.com/scl/fi/abc123/x.dajclass?rlkey=zz9&dl=0", key })).d);
  for (const at of ["http://drive.google.com/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz012345/view", "https://evil.example/file/d/1AbCdEfGhIjKlMnOpQrStUvWxYz012345", "file:///c:/x", ""]) assert.throws(() => c.makeLink({ at, key }), /Google Drive or Dropbox/);
  const forged = Buffer.from(JSON.stringify({ d: "@evil.example/x", k: key })).toString("base64url");
  assert.throws(() => c.readLink(forged), /isn't a DAJ class link/);
});

test("making a class leaves out files with a name in them and never changes a document", async (t) => {
  const root = room(t), put = (n, s) => { fs.writeFileSync(path.join(root, n), s); return { full: path.join(root, n), path: n }; };
  const files = [put("clean.pdf", "pdf bytes"), put("named.pdf", "x"), put("scan.pdf", "y"), put("notes.txt", "Name: Amy Lopez\nV = IR"), put("tool.exe", "z")];
  const links = c.createClassLinks({ shared: createShared({ dir: path.join(root, "shared") }), read: async (f) => ({ "clean.pdf": "V = IR", "named.pdf": "Name: Amy Lopez", "scan.pdf": "" })[path.basename(f)] });
  const m = await links.make({ title: "T", code: "EEE-202", files });
  const u = c.unlock(m.file, m.key);
  assert.deepEqual(u.files.map((f) => f.path), ["clean.pdf", "notes.txt"]);
  assert.equal(u.files[0].bytes.toString(), "pdf bytes");
  assert.equal(u.files[1].bytes.toString(), "Name: a student\nV = IR");
  assert.deepEqual(m.left.map((x) => x.path), ["named.pdf", "scan.pdf", "tool.exe"]);
});

test("a newer class file opens with the link you already sent", async (t) => {
  const root = room(t), full = path.join(root, "a.md");
  fs.writeFileSync(full, "week 1");
  const links = c.createClassLinks({ shared: createShared({ dir: path.join(root, "shared") }), read: async () => "", file: path.join(root, "class-links.json") });
  const give = { title: "Circuits", code: "EEE-202", files: [{ full, path: "a.md" }] };
  const one = await links.make(give);
  assert.equal(one.link, "");
  const link = await links.link({ at: DRIVE, key: one.key, title: "Circuits", code: "EEE-202" });
  fs.writeFileSync(full, "week 2");
  const two = await links.make(give);
  assert.equal(two.link, link);
  assert.equal(c.unlock(two.file, c.readLink(link).key).files[0].bytes.toString(), "week 2");
  assert.notEqual((await links.make({ ...give, code: "MAT-364" })).key, one.key, "every class has its own key");
});

test("opening a link puts the files under Shared with you, view-only, and an update replaces them", async (t) => {
  const root = room(t), shared = createShared({ dir: path.join(root, "shared") });
  const one = c.lock({ title: "Circuits", code: "EEE-202" }, [{ path: "Labs/Lab 1.md", bytes: Buffer.from("Thevenin equivalent of the bridge") }]);
  const link = c.makeLink({ at: DRIVE, key: one.key, title: "Circuits" });
  await assert.rejects(c.createClassLinks({ shared, get: answer(one.file), inApp: false }).open(link, ""), /DAJ app/);
  const r = await c.createClassLinks({ shared, get: answer(one.file), inApp: true }).open(link, "EEE-302");
  assert.ok(answer.url.startsWith("https://drive.usercontent.google.com/download?id=1AbC"));
  const [p] = await shared.list();
  assert.equal(p.viewOnly, true); assert.equal(p.code, "EEE-302");
  const [f] = await shared.filesFor(["EEE-302"]);
  assert.equal(f.path, `${r.id}/files/Labs/Lab 1.md`);
  assert.equal(fs.readFileSync(f.full, "utf8"), "Thevenin equivalent of the bridge");
  await assert.rejects(c.createClassLinks({ shared, get: answer("gone", 404), inApp: true }).update(r.id), /isn't shared any more/);
  assert.equal((await shared.filesFor(["EEE-302"])).length, 1, "a failed update keeps what was there");
  await shared.remove(r.id);
  assert.equal((await shared.list()).length, 0);
});
