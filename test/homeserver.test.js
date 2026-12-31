// DAJ on a home server: nothing opens without the password, and the text people paste holds the real start file.
"use strict";
const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("crypto");
const { spawn, spawnSync } = require("child_process");
const fs = require("fs");
const http = require("http");
const os = require("os");
const path = require("path");
const { createDoor } = require("../door");

const ROOT = path.join(__dirname, "..");
const PASS = "correct horse battery";
const temp = (t) => { const dir = fs.mkdtempSync(path.join(os.tmpdir(), "daj-home-")); t.after(() => fs.rmSync(dir, { recursive: true, force: true, maxRetries: 5 })); return dir; };
const send = (base, where, { form, cookie, origin, ...more } = {}) => fetch(base + where, { redirect: "manual", method: form ? "POST" : "GET", body: form && new URLSearchParams(form), headers: { ...(cookie ? { Cookie: cookie } : {}), ...(origin ? { Origin: origin } : {}), ...more } });
const cookieOf = (r) => (r.headers.get("set-cookie") || "").split(";")[0];

async function house(t, options = {}) {
  const file = path.join(temp(t), "door.json");
  const door = createDoor({ file, ...options });
  const server = http.createServer(async (req, res) => { try { if (await door(req, res, new URL(req.url, "http://daj"))) res.end("inside"); } catch { res.destroy(); } }); // server.js catches it too
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  t.after(() => { server.closeAllConnections(); server.close(); });
  return { base: `http://127.0.0.1:${server.address().port}`, file };
}

test("the first visit chooses the password, and only then does DAJ open", async (t) => {
  const { base, file } = await house(t);
  assert.equal((await send(base, "/")).headers.get("location"), "/login");
  assert.equal((await send(base, "/api/settings")).status, 401);
  assert.match(await (await send(base, "/login")).text(), /Choose a password/);
  assert.equal((await send(base, "/login", { form: { password: "short", again: "short" } })).status, 400);
  assert.equal((await send(base, "/login", { form: { password: PASS, again: "something else" } })).status, 400);
  const ok = await send(base, "/login", { form: { password: PASS, again: PASS }, "X-Forwarded-Proto": "https" });
  assert.equal(ok.status, 303);
  assert.match(ok.headers.get("set-cookie"), /HttpOnly; SameSite=Strict; Max-Age=\d+; Secure/);
  assert.equal(await (await send(base, "/", { cookie: cookieOf(ok) })).text(), "inside");
  assert.doesNotMatch(fs.readFileSync(file, "utf8"), new RegExp(`${PASS}|${cookieOf(ok).slice(4)}`)); // neither the password nor the sign-in is kept
  assert.match(await (await send(base, "/login")).text(), /Type your DAJ password/);
  assert.equal((await send(base, "/login", { form: { password: "a new one from a stranger", again: "a new one from a stranger" } })).status, 401);
  await send(base, "/logout", { cookie: cookieOf(ok) });
  assert.equal((await send(base, "/api/settings", { cookie: cookieOf(ok) })).status, 401);
});

test("somebody who sends the sign-in form very slowly doesn't hold up everybody else", async (t) => {
  const { base } = await house(t);
  await send(base, "/login", { form: { password: PASS, again: PASS } });
  const s = require("net").connect(Number(new URL(base).port), "127.0.0.1");
  t.after(() => s.destroy());
  s.on("error", () => {}).write("POST /login HTTP/1.1\r\nHost: x\r\nContent-Length: 500\r\n\r\npass");
  await new Promise((r) => setTimeout(r, 100));
  const r = await Promise.race([send(base, "/login", { form: { password: PASS } }), new Promise((r) => setTimeout(r, 3000, { status: "stuck" }))]);
  assert.equal(r.status, 303);
});

test("guessing gets slow, a made-up cookie and other websites get nothing, and a sign-in ends", async (t) => {
  let now = 1e12;
  const { base } = await house(t, { now: () => now });
  const cookie = cookieOf(await send(base, "/login", { form: { password: PASS, again: PASS } }));
  assert.equal((await send(base, "/", { cookie: `daj=${"0".repeat(64)}` })).status, 303);
  assert.equal((await send(base, "/", { cookie, origin: "https://evil.example" })).status, 403);
  assert.equal((await send(base, "/", { cookie, origin: "null" })).status, 403);
  assert.equal((await send(base, "/", { cookie, origin: base })).status, 200);
  await Promise.all(Array.from({ length: 5 }, () => send(base, "/login", { form: { password: "wrong" } })));
  assert.equal((await send(base, "/login", { form: { password: PASS } })).status, 429); // even the right one has to wait
  now += 16000;
  assert.equal((await send(base, "/login", { form: { password: PASS } })).status, 303);
  now += 91 * 86400000;
  assert.equal((await send(base, "/", { cookie })).status, 303);
});

test("a damaged sign-in file never lets a stranger choose a new password", async (t) => {
  const file = path.join(temp(t), "door.json");
  fs.writeFileSync(file, "{ half");
  assert.throws(() => createDoor({ file }), /can't be read/);
});

test("the whole DAJ runs behind the door and uses the AI beside it", async (t) => {
  const dir = temp(t);
  const ai = http.createServer((req, res) => { res.setHeader("Content-Type", "application/json"); res.end(JSON.stringify({ data: [{ id: "qwen3.5:4b" }] })); });
  await new Promise((r) => ai.listen(0, "127.0.0.1", r));
  const port = await new Promise((ok) => { const s = http.createServer().listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => ok(p)); }); });
  const child = spawn(process.execPath, ["homeserver.js"], { cwd: ROOT, env: { ...process.env, ELECTRON_RUN_AS_NODE: "1", DAJ_DATA: path.join(dir, "data"), DAJ_FILES: path.join(dir, "files"), DAJ_HOST: "127.0.0.1", DAJ_PORT: String(port), DAJ_AI_URL: `http://localhost.:${ai.address().port}`, DAJ_ENGINES: "", DAJ_UPDATE: "" }, stdio: ["ignore", "pipe", "pipe"] });
  let said = "";
  for (const s of [child.stdout, child.stderr]) s.on("data", (d) => { said += d; });
  t.after(async () => { ai.closeAllConnections(); ai.close(); if (child.exitCode === null) { const gone = new Promise((r) => child.once("exit", r)); child.kill(); await gone; } });
  for (let i = 0; i < 100 && !/is open/.test(said); i++) { assert.equal(child.exitCode, null, said); await new Promise((r) => setTimeout(r, 100)); }
  const base = `http://127.0.0.1:${port}`;
  assert.equal((await send(base, "/api/organizer")).status, 401);
  assert.equal((await send(base, "/app.js")).status, 303);
  const cookie = cookieOf(await send(base, "/login", { form: { password: PASS, again: PASS } }));
  const get = async (p) => (await send(base, p, { cookie })).json();
  const { config } = await get("/api/organizer");
  assert.deepEqual([config.inbox, config.destination], [path.join(dir, "files", "New files"), path.join(dir, "files", "Classes")]);
  assert.deepEqual((await get("/api/status")).models, ["qwen3.5:4b"]);
  assert.match(await (await send(base, "/", { cookie })).text(), /id="today"/);
});

test("DAJ never opens to other devices without the door", async () => {
  await assert.rejects(require("../server").startServer({ host: "0.0.0.0", port: 0 }), /behind a password/);
});

test("the text for TrueNAS and Docker holds the real start file, small enough for TrueNAS", () => {
  const text = fs.readFileSync(path.join(ROOT, "server", "compose.yaml"), "utf8");
  const start = fs.readFileSync(path.join(ROOT, "server", "start.js"), "utf8").replace(/\r/g, "");
  assert.equal(text.slice(text.lastIndexOf("content: |\n") + 11).replace(/^ {6}/gm, "").replace(/\$\$/g, "$").trim(), start.trim());
  assert.ok(JSON.stringify(text).length < 60000);
  assert.doesNotMatch(text, /^\s*ports:|funnel/im);
  assert.doesNotMatch(text, /hostname: daj/); // the door would then call itself instead of DAJ
  assert.match(text.slice(0, text.indexOf("services:")), /daj > TZ/); // people have to see that the clock is theirs to set
});

test("the start file gets the newest DAJ, and never goes back to the preview", { skip: spawnSync("tar", ["--version"]).status !== 0 && "needs tar" }, async (t) => {
  const dir = temp(t).replaceAll("\\", "/"), app = `${dir}/app`, shelf = {}; // the shelf is what GitHub has. Git's own tar on Windows wants plain slashes
  const pack = (version, files) => {
    const from = `${dir}/pack-${version}`; fs.mkdirSync(from);
    for (const [name, text] of Object.entries({ "package.json": JSON.stringify({ version }), ...files })) fs.writeFileSync(path.join(from, name), text);
    const { stdout } = spawnSync("tar", ["-cz", "-C", from, "."], { maxBuffer: 1e8 });
    return { [`DAJ-${version}.tar.gz`]: stdout, "update.json": JSON.stringify({ version, linux: { name: `DAJ-${version}.tar.gz`, sha256: crypto.createHash("sha256").update(stdout).digest("hex") } }) };
  };
  const runs = (version) => ({ "homeserver.js": `exports.main = () => { console.log("runs ${version}"); process.exit(); };` });
  const github = http.createServer((req, res) => {
    const file = shelf[path.posix.dirname(req.url).slice(1)]?.[path.posix.basename(req.url)];
    res.statusCode = file ? 200 : 503; res.end(file);
  });
  await new Promise((r) => github.listen(0, "127.0.0.1", r));
  t.after(() => { github.closeAllConnections(); github.close(); });
  const start = fs.readFileSync(path.join(ROOT, "server", "start.js"), "utf8")
    .replace("https://github.com/danieltakesgoodcare-ops/daj/releases/", `http://127.0.0.1:${github.address().port}/`).replace('"/data/app"', JSON.stringify(app));
  fs.writeFileSync(path.join(dir, "start.js"), start);
  const boot = async () => {
    const child = spawn(process.execPath, [path.join(dir, "start.js")], { env: { ...process.env, ELECTRON_RUN_AS_NODE: "1" } });
    let said = ""; for (const s of [child.stdout, child.stderr]) s.on("data", (d) => { said += d; });
    await new Promise((r) => child.once("exit", r));
    return /runs (\S+)/.exec(said)?.[1] || said;
  };
  shelf["latest/download"] = pack("0.4.1", {}); // too old for a server
  shelf["download/home-server-preview"] = pack("0.4.9", runs("0.4.9"));
  assert.equal(await boot(), "0.4.9", "nothing here yet: the preview fills in");
  shelf["latest/download"] = pack("0.5.0", runs("0.5.0"));
  assert.equal(await boot(), "0.5.0");
  delete shelf["latest/download"]; // GitHub has a bad day
  assert.equal(await boot(), "0.5.0", "a bad day at GitHub doesn't bring the old preview back");
});

test("a share that doesn't allow permissions is no failed unpack, a full disk is", () => {
  const { onlyModes } = require("../homeserver");
  const share = "tar: ./opt/DAJ/LICENSE: Cannot change mode to rw-r--r--: Operation not permitted\ntar: Exiting with failure status due to previous errors\ndpkg-deb: error: tar subprocess returned error exit status 2\n";
  assert.equal(onlyModes(share), true);
  assert.equal(onlyModes("tar: ./opt/DAJ/daj: Cannot write: No space left on device\n" + share), false);
  assert.equal(onlyModes(""), false);
});
