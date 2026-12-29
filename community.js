// The DAJ community on your side. Two switches, both off until you turn them on: send (your class files go into the content pack
// of their course) and get (the packs of your courses show up in DAJ). Chats are never sent. Turning send off, for one course or
// all, takes your files out of the community again. Files with a name in them, tests and answer keys never leave this computer.
// file: data/community.json. address: the community's server. list(code): your own files in a class, [{ full, path }].
// made(code): what you made in the Studio, [{ title, markdown }]. screen: from classlink.js. shared: from shared.js.
"use strict";
const crypto = require("crypto"), fsp = require("fs/promises"), path = require("path");
const { withoutNames } = require("./shared");
const TERMS = 1; // raise it when the terms change: DAJ then asks again before it sends anything
const NEVER = /^(?!.*(?:review|practi[cs]e|study|guide)).*(?:quiz|\bexams?\b|midterm|\btests?\b)|text ?book/i; // the same as in community/server.js
const sha = (b) => crypto.createHash("sha256").update(b).digest("hex");
const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const plain = (code) => /^\s*([a-z]{2,5})[\s_-]*(\d{2,4}[a-z]{0,2})\s*$/i.exec(String(code || ""))?.slice(1).join("-").toUpperCase() || "";

function createCommunity({ file, address, classes, list, made = async () => [], screen, shared, get = fetch }) {
  const read = () => fsp.readFile(file, "utf8").then(JSON.parse, (e) => { if (e.code === "ENOENT") return {}; throw e; });
  const write = (v) => fsp.writeFile(file, JSON.stringify(v, null, 2));
  const view = (s) => ({ on: !!address, send: !!s.send, receive: !!s.receive, all: s.all !== false, courses: s.courses || [], names: s.names || "", terms: TERMS, agreed: s.agreed === TERMS, last: s.last || null });
  async function call(s, method, p, body, raw) {
    const r = await get(address + p, { method, body, headers: s.code ? { Authorization: `Bearer ${s.code}` } : {}, signal: AbortSignal.timeout(120000), redirect: "error" }).catch(() => { throw fail("DAJ couldn't reach the community. Your files are safe; it tries again later.", 502); });
    if (!r.ok) throw fail((await r.json().catch(() => ({}))).error || `The community said no (${r.status}).`, r.status === 401 ? 502 : r.status);
    return raw ? Buffer.from(await r.arrayBuffer()) : r.json();
  }
  const packId = (course) => sha(`community|${course}`).slice(0, 12);
  const wanted = async (s) => (await classes()).filter((c) => plain(c.code) && (s.all !== false || (s.courses || []).includes(c.code)));

  async function set(b) {
    if (!address) throw fail("The DAJ community isn't open yet.");
    const s = await read(), next = { ...s };
    for (const k of ["send", "receive", "all"]) if (typeof b[k] === "boolean") next[k] = b[k];
    if (Array.isArray(b.courses)) next.courses = b.courses.map(String).slice(0, 60);
    if (typeof b.names === "string") next.names = b.names.slice(0, 600);
    if (b.agree === true) next.agreed = TERMS;
    if (next.send && next.agreed !== TERMS) throw fail("Read and accept the community's terms first.");
    if ((next.send || next.receive) && !next.code) next.code = (await call({}, "POST", "/join")).code;
    // Taking files out comes first. If that fails, the switch stays on, so nobody believes their files are gone when they aren't.
    if (s.send && s.code) {
      const now = next.send ? new Set((await wanted(next)).map((c) => plain(c.code))) : new Set();
      if (!now.size) await call(s, "DELETE", "/mine");
      else for (const c of new Set((await call(s, "GET", "/mine")).map((f) => f.course))) if (!now.has(c)) await call(s, "DELETE", `/mine?course=${encodeURIComponent(c)}`);
    }
    if (s.receive && !next.receive) for (const p of await shared.list()) if (p.community) await fsp.rm(path.join(shared.dir, p.id), { recursive: true, force: true });
    await write(next);
    return view(next);
  }

  async function send(s, report) {
    const there = await call(s, "GET", "/mine");
    for (const c of await wanted(s)) {
      const course = plain(c.code), files = (await list(c.code)).filter((f) => { const no = NEVER.test(f.path); if (no) report.left.push({ path: f.path, why: "it looks like a real quiz or exam, or a textbook" }); return !no; });
      const names = String(s.names || "").split(/[,;\n]/), { keep, left } = await screen({ files, names, hideNames: true });
      report.left.push(...left);
      for (const m of await made(c.code)) { const [title, text] = withoutNames([m.title, m.markdown], names); keep.push({ path: `${title.replace(/[\\/]+/g, " ")}.md`, bytes: Buffer.from(text), studio: true }); }
      const have = new Map(there.filter((f) => f.course === course).map((f) => [f.sha, f])), now = new Set();
      for (const f of keep) {
        const h = sha(f.bytes);
        now.add(h);
        if (have.has(h)) continue;
        try { await call(s, "POST", `/packs/${course}?name=${encodeURIComponent(path.basename(f.path))}&year=${c.year || ""}${f.studio ? "&studio=1" : ""}`, f.bytes); report.sent++; } catch (e) { if (e.status >= 500 || e.status === 429) throw e; report.left.push({ path: f.path, why: e.message }); }
      }
      for (const [h, f] of have) if (!now.has(h)) await call(s, "DELETE", `/files/${f.id}`); // changed or deleted here
    }
  }

  async function receive(s, report) {
    const mine = new Set(s.send ? (await call(s, "GET", "/mine")).map((f) => f.id) : []);
    for (const c of await classes()) {
      const course = plain(c.code);
      if (!course) continue;
      const pack = (await call(s, "GET", `/packs/${course}`)).files.filter((f) => !mine.has(f.id)), dir = path.join(shared.dir, packId(course));
      if (!pack.length) { await fsp.rm(dir, { recursive: true, force: true }); continue; }
      const names = new Set(), files = [], keep = new Set(["pack.json"]);
      await fsp.mkdir(path.join(dir, "files"), { recursive: true });
      for (const f of pack) {
        const ext = path.extname(f.name), base = path.basename(f.name, ext).replace(/[<>:"/\\|?*\u0000-\u001f]+/g, " ").trim() || "file";
        let n = `${base}${ext}`; for (let i = 2; names.has(n.toLowerCase()); i++) n = `${base} (${i})${ext}`;
        names.add(n.toLowerCase());
        const full = path.join(dir, "files", n);
        if (await fsp.stat(full).then((x) => x.size !== f.size, () => true)) { await fsp.writeFile(full, await call(s, "GET", `/files/${f.id}`, undefined, true)); report.got++; }
        files.push(`files/${n}`); keep.add(n);
      }
      for (const n of await fsp.readdir(path.join(dir, "files"))) if (!keep.has(n)) await fsp.rm(path.join(dir, "files", n), { force: true });
      await fsp.writeFile(path.join(dir, "pack.json"), JSON.stringify({ title: `${course} content pack`, from: "the DAJ community", course: { code: c.code, name: c.name || "" }, made: new Date().toLocaleDateString("en-CA"), code: c.code, files, viewOnly: true, community: true }, null, 2));
    }
  }

  let running = null;
  /** Send and get what the switches say. Runs once at a time. */
  function sync() {
    return (running ||= (async () => {
      const s = await read(), report = { sent: 0, got: 0, left: [] };
      if (!address || !(s.send || s.receive)) return report;
      if (s.send && s.agreed === TERMS) await send(s, report);
      if (s.receive) await receive(s, report);
      await write({ ...(await read()), last: { at: new Date().toISOString(), sent: report.sent, got: report.got, left: report.left.slice(0, 60) } });
      return report;
    })().finally(() => { running = null; }));
  }
  return { state: async () => view(await read()), set, sync };
}
module.exports = { createCommunity };
