// The community server: packs by course, nobody's name, and your files leave when you do.
"use strict";
const test = require("node:test"), assert = require("node:assert/strict"), fs = require("fs"), os = require("os"), path = require("path");
const { createCommunity, courseOf } = require("../community/server");
const OWNER = "o".repeat(30), PDF = (s) => Buffer.from(`%PDF-1.7 ${s}`);
async function open(t, more = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "daj-com-")), s = await createCommunity({ dir, ownerKey: OWNER, ...more });
  await new Promise((r) => s.listen(0, "127.0.0.1", r));
  t.after(() => new Promise((r) => { s.closeAllConnections(); s.close(() => { fs.rmSync(dir, { recursive: true, force: true }); r(); }); }));
  const call = async (who, method, p, body) => { const r = await fetch(`http://127.0.0.1:${s.address().port}${p}`, { method, body, headers: who ? { Authorization: `Bearer ${who}` } : {} }); const b = Buffer.from(await r.arrayBuffer()); let j = null; try { j = JSON.parse(b); } catch {} return { url: r.url, status: r.status, j, b }; };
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
  for (const n of ["Exam 1.pdf", "Midterm.pdf", "Course Text Book.pdf", "run.exe", "page.html", "x"]) assert.equal((await call(a, "POST", `/packs/ESE-374?name=${encodeURIComponent(n)}`, PDF("x"))).status, 400, n);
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

test("the library: any browser can open it, search finds the right page of work, and taken-out files are out of the search too", async (t) => {
  const { call, join } = await open(t, { review: false, read: async (f) => fs.readFileSync(f, "utf8") }), a = await join();
  await call(a, "POST", "/packs/MAT-345?name=HW%203.1%20solutions.md", "Problem 4. Find the eigenvectors of the matrix [2 1; 1 2]. The eigenvalues are 1 and 3.");
  await call(a, "POST", "/packs/MAT-345?name=Lecture%207%20slides.md", "To find eigenvectors, solve (A - lambda I) x = 0 for each eigenvalue.");
  await call(a, "POST", "/packs/EEE-302?name=Lab.md", "Bode plot of a filter");
  const page = await call("", "GET", "/"); assert.equal(page.status, 200); assert.match(page.b.toString(), /DAJ library/);
  assert.equal((await call("", "GET", "/pdfjs/pdf.min.mjs")).status, 200);
  for (const p of ["/pdfjs/..%2f..%2fserver.js", "/pdfjs/../server.js", "/community.json"]) assert.notEqual((await call("", "GET", p)).status, 200, p);
  const r = (await call(a, "GET", "/search?q=how+to+find+eigenvectors+of+a+matrix")).j;
  assert.deepEqual(r.map((x) => [x.name, x.kind]), [["HW 3.1 solutions.md", "work"], ["Lecture 7 slides.md", "slides"]]); assert.match(r[0].bit, /eigenvectors/); assert.ok(!("by" in r[0]));
  assert.equal((await call("", "GET", "/search?q=x1")).status, 401);
  await call(a, "DELETE", "/mine"); assert.deepEqual((await call(a, "GET", "/search?q=eigenvectors")).j, []);
});
test("the owner's own door needs no key, the public one always does", async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), "daj-own-")), s = await createCommunity({ dir, ownerKey: OWNER });
  for (const x of [s, s.owners]) await new Promise((r) => x.listen(0, "127.0.0.1", r));
  t.after(async () => { for (const x of [s, s.owners]) { x.closeAllConnections(); await new Promise((r) => x.close(r)); } fs.rmSync(dir, { recursive: true, force: true }); });
  const at = (x, p, o) => fetch(`http://127.0.0.1:${x.address().port}${p}`, o), mine = { "X-Owner": "1" };
  const { code } = await (await at(s, "/join", { method: "POST" })).json(), auth = { Authorization: `Bearer ${code}` };
  const { id } = await (await at(s, "/packs/ESE-374?name=a.pdf", { method: "POST", headers: auth, body: PDF("a") })).json(), yes = '{"ok":true}';
  assert.match(await (await at(s.owners, "/")).text(), /community - owner/); assert.doesNotMatch(await (await at(s, "/")).text(), /community - owner/);
  assert.equal((await at(s, "/waiting", { headers: mine })).status, 401); assert.equal((await at(s, `/files/${id}`, { method: "PATCH", headers: mine, body: yes })).status, 401);
  assert.equal((await at(s.owners, `/files/${id}`, { method: "PATCH", body: yes })).status, 401, "another website can't press the button");
  assert.equal((await (await at(s.owners, "/waiting")).json()).length, 1);
  assert.equal((await at(s.owners, `/files/${id}`, { method: "PATCH", headers: mine, body: yes })).status, 200);
  assert.equal((await (await at(s, "/packs", { headers: auth })).json()).length, 1);
});
test("a refused file still gets its answer, however big it is", async (t) => {
  const { call, join } = await open(t), a = await join(), r = await call(a, "POST", "/packs/ESE-374?name=Exam%201.pdf", Buffer.alloc(30 * 1024 * 1024, "%PDF-"));
  assert.equal(r.status, 400); assert.match(r.b.toString(), /No tests/);
});
test("a question about code finds the line", async (t) => {
  const { call, join } = await open(t, { review: false }), a = await join();
  const asm = "; LED demo\n.cseg\nstart:\n  ldi r16, 0xFF\n  out DDRB, r16 ; port B is output\nloop:\n  sbi PORTB, 5 ; turn the LED on\n  rcall delay\n  cbi PORTB, 5 ; LED off\n  rjmp loop\n";
  await call(a, "POST", "/packs/EEE-232?name=blink.asm", Buffer.from(asm));
  await call(a, "POST", "/packs/EEE-232?name=LED%20notes.txt", Buffer.from("The LED is on when the pin is high. Turn the LED on, then off."));
  const r = (await call(a, "GET", `/search?q=${encodeURIComponent("which line of code turns the LED on")}`)).j;
  assert.equal(r[0].name, "blink.asm"); assert.equal(r[0].code.line, 7); assert.equal(r[0].code.lines[r[0].code.line - r[0].code.from], "  sbi PORTB, 5 ; turn the LED on");
  assert.equal((await call(a, "GET", "/search?q=zebra%20giraffe")).j.length, 0);
});
test("the code guide gathers every class's programs, new ones too", async (t) => {
  const { call, join } = await open(t, { review: false }), a = await join();
  await call(a, "POST", "/packs/EEE-232?name=blink.asm", Buffer.from("sbi PORTB, 5 ; LED on\n"));
  await call(a, "POST", "/packs/EEE-232?name=LED.txt", Buffer.from("LED on"));
  assert.deepEqual((await call(a, "GET", "/code")).j.map((f) => f.name), ["blink.asm"]);
  await call(a, "POST", "/packs/ESG-162?name=plots.m", Buffer.from("plot(t, v)\nxlabel('LED on time')\n"));
  assert.deepEqual((await call(a, "GET", "/code")).j.map((f) => f.course), ["EEE-232", "ESG-162"]);
  assert.deepEqual((await call(a, "GET", "/search?code=m&q=LED%20time")).j.map((f) => f.name), ["plots.m"]);
  assert.equal((await call("", "GET", "/code")).status, 401);
});
test("files that nobody has looked at can't fill the disk", async (t) => {
  const { call, join } = await open(t, { waiting: 30 }), a = await join();
  assert.equal((await call(a, "POST", "/packs/ESE-374?name=a.pdf", PDF("0123456789"))).status, 200);
  assert.equal((await call(a, "POST", "/packs/ESE-374?name=b.pdf", PDF("9876543210"))).status, 507);
});
test("the chat: sources first, then the answer, only for members, and one at a time", async (t) => {
  const http = require("http"), asked = []; let now = 0, most = 0;
  const ai = http.createServer(async (q, r) => { let b = ""; for await (const c of q) b += c; asked.push(JSON.parse(b)); most = Math.max(most, ++now); await new Promise((x) => setTimeout(x, 60)); r.write('{"message":{"content":"Use V = "}}\n{"mess'); await new Promise((x) => setTimeout(x, 20)); now--; r.end('age":{"content":"I*R [1]"}}\n{"done":true}\n'); });
  await new Promise((r) => ai.listen(0, "127.0.0.1", r)); t.after(() => { ai.closeAllConnections(); ai.close(); });
  const { call, join } = await open(t, { review: false, ai: `http://127.0.0.1:${ai.address().port}`, model: "small" }), a = await join();
  await call(a, "POST", "/packs/EEE-202?name=Ohms%20law.txt", "Ohms law says the voltage is the current times the resistance.");
  await call(a, "POST", "/packs/PHY-122?name=Secret%20other.txt", "Ohms law in physics, voltage too.");
  assert.equal((await call("", "POST", "/ask", "{}")).status, 401);
  assert.equal((await call(a, "POST", "/ask", "nonsense")).status, 400); assert.equal((await call(a, "POST", "/ask", '{"q":" "}')).status, 400);
  assert.equal((await call(a, "POST", "/ask", '{"q":"x","course":"../etc"}')).status, 400);
  const ask = (q, more) => call(a, "POST", "/ask", JSON.stringify({ q, course: "eee 202", ...more })).then((r) => r.b.toString().trim().split("\n").map((x) => JSON.parse(x)));
  const [one] = await Promise.all([ask("please explain ohms law voltage to me slowly", { before: [{ q: "old", a: "older" }] }), ask("ohms law"), ask("ohms law")]);
  assert.deepEqual(one[0].sources.map((f) => f.name), ["Ohms law.txt"], "only the course that was picked"); assert.ok(!("bit" in one[0].sources[0]) && !JSON.stringify(one).includes('"by"'));
  assert.equal(one.filter((x) => x.t).map((x) => x.t).join(""), "Use V = I*R [1]"); assert.equal(one.at(-1).end, true); assert.equal(most, 1, "one at a time");
  assert.match(asked[0].messages.at(-1).content, /\[1\] Ohms law\.txt \(EEE-202\)/); assert.equal(asked[0].messages[1].content, "old");
  const off = await open(t, { review: false }), b = await off.join(); assert.deepEqual((await off.call(b, "GET", "/ask")).j, { on: false, ahead: 0 }); assert.equal((await off.call(b, "POST", "/ask", '{"q":"x"}')).status, 503);
});
test("a chat with a broken AI says so and lets the next one ask", async (t) => {
  const { call, join } = await open(t, { review: false, ai: "http://127.0.0.1:9", model: "small" }), a = await join();
  for (let i = 0; i < 2; i++) assert.match((await call(a, "POST", "/ask", '{"q":"ohm"}')).b.toString(), /couldn't answer/);
  assert.equal((await call(a, "GET", "/ask")).j.ahead, 0);
});
test("new codes don't give one address new tries, and nobody can wash a limit away", async (t) => {
  const { dir, call, join } = await open(t, { review: false }), who = [await join(), await join(), await join()];
  const at = async (code, p, from) => (await fetch(`${(await call("", "GET", "/health")).url}`.replace("/health", p), { method: "POST", headers: { "X-Forwarded-For": from, ...(code ? { Authorization: `Bearer ${code}` } : {}) } })).status;
  const id = (await call(who[0], "POST", "/packs/ESE-374?name=A.pdf", PDF("a"))).j.id, said = [];
  for (let i = 0; i < 45; i++) { said.push(await at(who[i % 3], `/files/${id}/report`, "made up, 203.0.113.9")); await call(OWNER, "PATCH", `/files/${id}`, '{"ok":true}'); }
  assert.equal(said.filter((x) => x === 200).length, 40); assert.equal(said.at(-1), 429);
  assert.equal(await at(who[0], `/files/${id}/report`, "203.0.113.10"), 200, "another address still can");
  for (let i = 0; i < 20; i++) assert.equal(await at("", "/join", `invented ${i}, 203.0.113.20`), 200);
  assert.equal(await at("", "/join", "invented again, 203.0.113.20"), 429, "only the last part, written by our own door, counts");
  assert.ok(fs.existsSync(dir));
});
