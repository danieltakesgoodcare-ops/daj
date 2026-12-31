// The front door when DAJ runs on a home server: one password, chosen on the first visit, and a sign-in that lasts on each device.
// DAJ on your own computer never uses this. The password itself is never kept, only a scrypt fingerprint of it.
"use strict";
const crypto = require("crypto");
const fs = require("fs");
const { saveJson } = require("./save");

const DAYS = 90;
const COOKIE = "daj";
const MIN = 10; // letters in a password
const sha = (s) => crypto.createHash("sha256").update(s).digest("hex");
const scrypt = (password, salt) => new Promise((ok, no) => crypto.scrypt(password.normalize("NFKC"), salt, 64, (err, key) => (err ? no(err) : ok(key))));

/** Does DAJ's own page ask, or a program? Other websites in your browser don't get in. */
function sameSite({ headers: { origin, host } }) {
  try { return !origin || new URL(origin).host === host; } catch { return false; } // "null" or nonsense: not DAJ's own page
}

const page = (first, problem) => `<!doctype html><html lang="en"><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>DAJ</title>
<style>:root{color-scheme:light dark;--bg:#f7f6f3;--box:#fff;--ink:#1f2328;--soft:#646a73;--line:#dedad2;--key:#1f5f5b;--on:#fff}@media(prefers-color-scheme:dark){:root{--bg:#17191c;--box:#1f2226;--ink:#e7e9ec;--soft:#9aa1aa;--line:#30343a;--key:#5fb3aa;--on:#0d1514}}
body{margin:0;min-height:100vh;display:grid;place-items:center;background:var(--bg);color:var(--ink);font:16px/1.5 "Segoe UI",system-ui,sans-serif}form{width:min(360px,88vw);padding:28px;background:var(--box);border:1px solid var(--line);border-radius:16px}
h1{margin:0 0 6px;font-size:24px}p{margin:0 0 16px;color:var(--soft);font-size:14px}label{display:block;margin:0 0 12px;font-size:14px}input{box-sizing:border-box;width:100%;margin-top:4px;padding:11px;font:inherit;color:var(--ink);background:var(--bg);border:1px solid var(--line);border-radius:10px}button{width:100%;padding:12px;font:inherit;font-weight:600;color:var(--on);background:var(--key);border:0;border-radius:10px;cursor:pointer}.bad{color:#c2412d}</style>
<form method="post" action="/login"><h1>${first ? "Choose a password" : "DAJ"}</h1><p>${first ? `This is your own DAJ. Everyone who opens this page needs the password, so pick a new one with ${MIN} or more letters.` : "Type your DAJ password."}</p>${problem ? `<p class="bad" role="alert">${problem}</p>` : ""}
<label>Password<input name="password" type="password" autofocus required ${first ? `minlength="${MIN}" autocomplete="new-password"` : `autocomplete="current-password"`}></label>${first ? `<label>The same again<input name="again" type="password" required autocomplete="new-password"></label>` : ""}<button>${first ? "Start" : "Sign in"}</button></form></html>`;

/** @param {object} o file: where the fingerprint and the signed-in devices are kept (data/door.json) */
function createDoor({ file, now = Date.now }) {
  // A damaged file must never read as "no password yet", or the next visitor could choose one. So that stops DAJ instead.
  let kept = { devices: {} };
  try { kept = JSON.parse(fs.readFileSync(file, "utf8")); } catch (err) { if (err.code !== "ENOENT") throw new Error(`DAJ's sign-in file can't be read: ${file}. Fix it, or delete it to choose a new password.`); }
  let wrong = 0;
  let wait = 0; // nobody can try a password before this moment
  let turn = Promise.resolve(); // one try at a time, so the count holds
  const store = () => saveJson(file, () => kept);
  const cookieOf = (req) => (/(?:^|;\s*)daj=([0-9a-f]{64})(?:;|$)/.exec(req.headers.cookie || "") || [])[1];
  const known = (req) => { const t = cookieOf(req); return !!t && (kept.devices[sha(t)] || 0) > now(); };
  const answer = (res, status, body, headers = {}) => { res.writeHead(status, { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Frame-Options": "DENY", "Referrer-Policy": "same-origin", ...headers }); res.end(body); };
  const cookie = (req, value, seconds) => `${COOKIE}=${value}; Path=/; HttpOnly; SameSite=Strict; Max-Age=${seconds}${/^https/.test(req.headers["x-forwarded-proto"] || "") ? "; Secure" : ""}`;

  async function form(req) {
    let text = "";
    for await (const c of req) { text += c; if (text.length > 4096) throw Object.assign(new Error("Too long."), { status: 413 }); }
    return new URLSearchParams(text);
  }
  async function signIn(req, res, f) {
    const password = f.get("password") || "";
    const first = !kept.hash;
    const no = (why, status = 401) => answer(res, status, page(first, why));
    if (first) {
      if ([...password].length < MIN) return no(`Use ${MIN} or more letters.`, 400);
      if (password !== f.get("again")) return no("The two passwords aren't the same.", 400);
      kept.salt = crypto.randomBytes(16).toString("hex");
      kept.hash = (await scrypt(password, kept.salt)).toString("hex");
    } else {
      if (now() < wait) return no(`Too many wrong tries. Wait ${Math.ceil((wait - now()) / 1000)} seconds.`, 429);
      if (!crypto.timingSafeEqual(await scrypt(password, kept.salt), Buffer.from(kept.hash, "hex"))) {
        if (++wrong >= 5) wait = now() + Math.min(3600, 15 * 2 ** (wrong - 5)) * 1000;
        return no("That isn't the password.");
      }
      wrong = 0;
    }
    const token = crypto.randomBytes(32).toString("hex");
    for (const [k, until] of Object.entries(kept.devices)) if (until <= now()) delete kept.devices[k];
    kept.devices[sha(token)] = now() + DAYS * 86400000;
    await store();
    answer(res, 303, "", { Location: "/", "Set-Cookie": cookie(req, token, DAYS * 86400) });
  }

  /** True when the visitor may go on to DAJ. Otherwise the door has answered already. */
  return async function door(req, res, url) {
    if (!sameSite(req)) { answer(res, 403, "Cross-site requests are not allowed."); return false; }
    if (url.pathname === "/login" && req.method === "POST") {
      const f = await form(req); // read before the line starts, so one slow visitor can't hold up everybody
      const mine = turn.then(() => signIn(req, res, f));
      turn = mine.catch(() => {});
      await mine;
      return false;
    }
    if (url.pathname === "/logout") {
      const t = cookieOf(req);
      if (t && kept.devices[sha(t)]) { delete kept.devices[sha(t)]; await store(); }
      answer(res, 303, "", { Location: "/login", "Set-Cookie": cookie(req, "", 0) });
      return false;
    }
    if (known(req)) return true;
    if (url.pathname.startsWith("/api/")) { res.writeHead(401, { "Content-Type": "application/json", "Cache-Control": "no-store" }); res.end('{"error":"Sign in to DAJ again.","signIn":true}'); } else if (url.pathname === "/login") answer(res, 200, page(!kept.hash, ""));
    else answer(res, 303, "", { Location: "/login" });
    return false;
  };
}

module.exports = { createDoor, sameSite };
