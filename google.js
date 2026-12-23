// Google sign-in for DAJ: Google Drive (a copy of your class folders) and Google Calendar and Tasks (your due dates).
// You sign in on Google's own page in your normal browser. Google sends DAJ a key, which is saved locked to this
// computer's account (the same lock as online model keys). DAJ only asks for what each feature needs:
//   Drive: only files and folders DAJ itself made (drive.file). It can't see anything else in your Drive.
//   Calendar sync: only calendars DAJ made (calendar.app.created). Optional reading: primary calendar events
//     (calendar.events.readonly) and dated, open Google Tasks. DAJ never changes these personal items.
"use strict";
const http = require("http");
const crypto = require("crypto");
const fsp = require("fs/promises");
const { saveJson } = require("./save");

const AUTH = "https://accounts.google.com/o/oauth2/v2/auth";
const TOKEN = "https://oauth2.googleapis.com/token";
const REVOKE = "https://oauth2.googleapis.com/revoke";
const USER = "https://openidconnect.googleapis.com/v1/userinfo";
const SCOPES = {
  drive: ["https://www.googleapis.com/auth/drive.file"],
  calendar: ["https://www.googleapis.com/auth/calendar.app.created", "https://www.googleapis.com/auth/tasks"],
  calendarRead: ["https://www.googleapis.com/auth/calendar.events.readonly", "https://www.googleapis.com/auth/tasks"],
};
const fail = (message, status = 400) => Object.assign(new Error(message), { status });
const b64url = (buf) => buf.toString("base64").replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");

/**
 * client: { id, secret } of DAJ's Google app (a "desktop app" client, which Google treats as public).
 * lock: { lock(text), unlock(text) }. openBrowser(url) shows Google's page in the normal browser.
 */
function createGoogle({ file, lock, client, openBrowser, fetch = globalThis.fetch, urls = {} }) {
  const at = { auth: urls.auth || AUTH, token: urls.token || TOKEN, revoke: urls.revoke || REVOKE, user: urls.user || USER,
    calendar: urls.calendar || "https://www.googleapis.com/calendar/v3", tasks: urls.tasks || "https://tasks.googleapis.com/tasks/v1" };
  let saved = null;
  let access = null; // { token, expires }
  let waiting = null; // a sign-in that's open in the browser

  const available = () => !!(client && client.id && lock);
  async function load() {
    if (!saved) saved = await fsp.readFile(file, "utf8").then(JSON.parse).catch(() => ({}));
    return saved;
  }
  async function store(next) {
    saved = next;
    await saveJson(file, next);
  }

  async function view() {
    const s = await load();
    return { available: available(), connected: !!s.refresh, email: s.email || "", drive: has(s, "drive"), calendar: has(s, "calendar"), calendarRead: has(s, "calendarRead"), waiting: !!waiting };
  }
  const has = (s, what) => !!s.refresh && SCOPES[what].every((x) => (s.scopes || []).includes(x));

  /** Open Google's sign-in in the browser and wait (up to 5 minutes). */
  async function connect(what) {
    if (!available()) throw fail("Google sign-in isn't set up in this copy of DAJ yet.");
    if (!SCOPES[what]) throw fail("Unknown Google feature.");
    if (waiting) throw fail("Google's sign-in page is already open in your browser. Finish there, or close it and try again in 5 minutes.");
    const s = await load();
    const scopes = [...new Set(["openid", "email", ...(s.scopes || []), ...SCOPES[what]])];
    const verifier = b64url(crypto.randomBytes(32));
    const state = b64url(crypto.randomBytes(16));
    waiting = new Promise((resolve, reject) => {
      const server = http.createServer((req, res) => {
        const u = new URL(req.url, "http://127.0.0.1");
        if (u.pathname !== "/") { res.writeHead(404); return res.end(); }
        const ok = u.searchParams.get("state") === state && u.searchParams.get("code");
        res.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
        res.end(`<!doctype html><meta charset=utf-8><title>DAJ</title><body style="font:18px system-ui;padding:40px;background:#16191c;color:#e7e9ec"><h2>${ok ? "DAJ is connected to Google." : "Google didn't connect DAJ."}</h2><p>You can close this tab and go back to DAJ.</p>`);
        finish(ok ? null : fail(u.searchParams.get("error") === "access_denied" ? "You chose not to give DAJ access." : "Google didn't finish connecting. Try again."), u.searchParams.get("code"));
      });
      const timer = setTimeout(() => finish(fail("Google's sign-in took more than 5 minutes. Try again.")), 5 * 60 * 1000);
      let done = false;
      const finish = (err, code) => {
        if (done) return;
        done = true;
        clearTimeout(timer);
        server.close();
        if (err) return reject(err);
        resolve({ code, redirect: `http://127.0.0.1:${server.address()?.port || port}` });
      };
      let port = 0;
      server.listen(0, "127.0.0.1", () => {
        port = server.address().port;
        const q = new URLSearchParams({ client_id: client.id, redirect_uri: `http://127.0.0.1:${port}`, response_type: "code", scope: scopes.join(" "), code_challenge: b64url(crypto.createHash("sha256").update(verifier).digest()), code_challenge_method: "S256", state, access_type: "offline", prompt: "consent", include_granted_scopes: "true", ...(s.email ? { login_hint: s.email } : {}) });
        Promise.resolve(openBrowser(`${at.auth}?${q}`)).catch((e) => finish(fail(`DAJ couldn't open your browser: ${e.message}`)));
      });
    });
    try {
      const { code, redirect } = await waiting;
      const r = await fetch(at.token, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ client_id: client.id, client_secret: client.secret || "", code, code_verifier: verifier, redirect_uri: redirect, grant_type: "authorization_code" }) });
      const t = await r.json().catch(() => ({}));
      if (!r.ok || !t.access_token) throw fail(`Google said no: ${t.error_description || t.error || r.status}`, 502);
      access = { token: t.access_token, expires: Date.now() + (t.expires_in || 3600) * 1000 - 60000 };
      const granted = String(t.scope || scopes.join(" ")).split(" ");
      if (!SCOPES[what].every((x) => granted.includes(x))) throw fail("Google didn't give DAJ everything it needs. Try again and tick every box on Google's page.");
      const me = await fetch(at.user, { headers: { Authorization: `Bearer ${t.access_token}` } }).then((x) => x.json()).catch(() => ({}));
      await store({ ...s, refresh: t.refresh_token ? lock.lock(t.refresh_token) : s.refresh, scopes: granted, email: me.email || s.email || "" });
      if (!saved.refresh) throw fail("Google didn't send DAJ a lasting key. Try again.");
      return view();
    } finally {
      waiting = null;
    }
  }

  async function token() {
    if (access && access.expires > Date.now()) return access.token;
    const s = await load();
    if (!s.refresh) throw fail("Connect Google first.");
    const r = await fetch(at.token, { method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body: new URLSearchParams({ client_id: client.id, client_secret: client.secret || "", refresh_token: lock.unlock(s.refresh), grant_type: "refresh_token" }) });
    const t = await r.json().catch(() => ({}));
    if (r.status === 400 && t.error === "invalid_grant") {
      await store({ ...s, refresh: "", scopes: [] });
      throw fail("Google signed DAJ out (the access was removed or ran out). Connect Google again.", 401);
    }
    if (!r.ok || !t.access_token) throw fail(`DAJ couldn't reach Google (${t.error || r.status}).`, 502);
    access = { token: t.access_token, expires: Date.now() + (t.expires_in || 3600) * 1000 - 60000 };
    return access.token;
  }

  /** Call a Google API. Returns the Response; throws with plain words when Google says no. */
  async function api(url, options = {}) {
    for (let attempt = 0; ; attempt++) {
      const r = await fetch(url, { ...options, headers: { ...(options.headers || {}), Authorization: `Bearer ${await token()}` } });
      if (r.status === 401 && attempt === 0) { access = null; continue; }
      if ((r.status === 429 || r.status >= 500) && attempt < 3) { await new Promise((ok) => setTimeout(ok, 1000 * 2 ** attempt)); continue; }
      return r;
    }
  }
  async function json(url, options = {}) {
    const r = await api(url, { ...options, headers: { "Content-Type": "application/json", ...(options.headers || {}) } });
    const body = await r.json().catch(() => ({}));
    if (!r.ok) throw Object.assign(fail(`Google said: ${body.error?.message || r.status}`, 502), { upstream: r.status });
    return body;
  }

  /** Read only the primary calendar and dated, open tasks for the next six weeks. */
  async function readCalendarAndTasks({ now = new Date() } = {}) {
    if (!has(await load(), "calendarRead")) throw fail("Connect Google Calendar and Tasks to show them in DAJ.");
    const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
    const end = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 42);
    const key = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    const dayMin = key(start), dayMax = key(end);
    const timeMin = start.toISOString();
    const timeMax = end.toISOString();
    const pages = async (url) => {
      const out = [];
      let pageToken = "";
      do {
        const u = new URL(url);
        if (pageToken) u.searchParams.set("pageToken", pageToken);
        const body = await json(u.href);
        out.push(...(body.items || []));
        pageToken = body.nextPageToken || "";
      } while (pageToken);
      return out;
    };
    const eventUrl = new URL(`${at.calendar}/calendars/primary/events`);
    eventUrl.search = new URLSearchParams({ singleEvents: "true", orderBy: "startTime", timeMin, timeMax, maxResults: "2500" }).toString();
    const events = await pages(eventUrl.href);
    const lists = await pages(`${at.tasks}/users/@me/lists?maxResults=100`);
    const tasks = [];
    for (const list of lists) {
      if (String(list.title || "").trim().toLowerCase() === "daj assignments") continue;
      const url = new URL(`${at.tasks}/lists/${encodeURIComponent(list.id)}/tasks`);
      url.search = new URLSearchParams({ maxResults: "100", showCompleted: "false", showDeleted: "false", showHidden: "false" }).toString();
      tasks.push(...(await pages(url.href)).filter((task) => task.status !== "completed" && task.due));
    }
    const day = (value) => value ? String(value).slice(0, 10) : "";
    const eventItems = events.filter((e) => e.status !== "cancelled" && (e.summary || (e.start && (e.start.date || e.start.dateTime))))
      .map((e) => {
        const start = e.start?.dateTime || e.start?.date;
        const finish = e.end?.dateTime || e.end?.date;
        const local = (v) => v && v.includes("T") ? (() => { const d = new Date(v); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}T${String(d.getHours()).padStart(2, "0")}:${String(d.getMinutes()).padStart(2, "0")}`; })() : v;
        const item = { title: String(e.summary || "Google Calendar event").slice(0, 160), date: local(start), source: "Google Calendar" };
        if (finish) item.end = local(finish);
        if (e.location) item.where = String(e.location).slice(0, 200);
        if (e.description) item.note = String(e.description).replace(/\s+/g, " ").slice(0, 300);
        if (e.htmlLink && /^https:\/\//i.test(e.htmlLink)) item.link = e.htmlLink.slice(0, 500);
        return item;
      }).filter((e) => e.date && day(e.date) >= dayMin && day(e.date) < dayMax);
    const taskItems = tasks.map((task) => ({ title: String(task.title || "Google Task").slice(0, 160), date: day(task.due), source: "Google Tasks" }))
      .filter((e) => e.date && e.date >= dayMin && e.date < dayMax);
    return [...eventItems, ...taskItems].slice(0, 1000);
  }

  async function disconnect() {
    const s = await load();
    if (s.refresh) await fetch(`${at.revoke}?token=${encodeURIComponent(lock.unlock(s.refresh))}`, { method: "POST" }).catch(() => {});
    access = null;
    await store({});
    return view();
  }

  return { view, connect, disconnect, api, json, readCalendarAndTasks, has: async (what) => has(await load(), what), available };
}

module.exports = { createGoogle, SCOPES };
