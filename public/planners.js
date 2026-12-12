// Due dates to your planners (Google Calendar, Google Tasks, iCloud Calendar), and the Google Drive copy in Organize files.
// The work is done by google.js, gdrive.js and calsync.js on this computer.
(() => {
  const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);
  const post = (route, body = {}) => api(route, { method: "POST", body: JSON.stringify(body) });
  const when = (iso) => (iso ? new Date(iso).toLocaleString([], { month: "short", day: "numeric", hour: "numeric", minute: "2-digit" }) : "");
  let note = "";
  let busy = "";
  let icloudCalendars = null;
  let icloudCalendarError = "";

  async function drawPlanners() {
    const box = document.getElementById("planners");
    if (!box) return;
    const v = await api("/api/planners").catch(() => null);
    if (!v?.icloud) { box.innerHTML = ""; return; }
    const g = v.google, i = v.icloud;
    if (i.connected && icloudCalendars === null && !icloudCalendarError) {
      try { icloudCalendars = await api("/api/planners/icloud/calendars"); }
      catch (err) { icloudCalendarError = err.message || "Couldn't load iCloud calendars."; }
    }
    if (!i.connected) { icloudCalendars = null; icloudCalendarError = ""; }
    box.innerHTML = `<h3>Also put them in your planners</h3>
      <p class="hint">By default, assignments go in a <b>DAJ due dates</b> calendar, with an alert 1 week before and 1 day before. You can choose another iCloud calendar below. DAJ updates or removes only its own events.</p>
      ${g.available ? `<div class="planner-row"><b>Google Calendar and Google Tasks</b>
        ${g.connected && g.on ? `<span class="hint">On${g.email ? `, as ${esc(g.email)}` : ""}${g.last ? ` · last sent ${esc(when(g.last))}` : ""}. Tasks go in a <b>DAJ assignments</b> list.</span><button type="button" class="btn btn-ghost sm" data-plan-off="google">Turn off</button>`
        : `<span class="hint">Sign in with Google once, on Google's own page in your browser. Google is still reviewing DAJ, so its page may say it hasn't verified the app yet. That page lists what DAJ asks for. If you're happy with it, choose <b>Go to DAJ</b> (it may be under <b>Advanced</b>).</span><button type="button" class="btn btn-outline sm" data-google="calendar" ${busy ? "disabled" : ""}>${busy === "calendar" ? "Finish in your browser…" : "Connect Google"}</button>`}
        ${g.problem ? `<p class="hint warn">${esc(g.problem)}</p>` : ""}</div>
        <div class="planner-row"><b>Show my Google Calendar and Tasks in DAJ</b>
          ${g.read?.enabled ? `<span class="hint">On${g.email ? `, as ${esc(g.email)}` : ""}. DAJ reads the next six weeks of your primary calendar and open tasks with due dates. It does not change them.${g.read.last ? ` · last read ${esc(when(g.read.last))}` : ""}</span><button type="button" class="btn btn-ghost sm" data-google-read-off>Turn off</button>`
            : `<span class="hint">Off by default. When turned on, DAJ reads your primary Google Calendar and open dated tasks for the next six weeks. It never changes them. Google will ask for read-only Calendar access and access to your Tasks.</span><button type="button" class="btn btn-outline sm" data-google-read-on ${busy ? "disabled" : ""}>${busy === "calendarRead" ? "Finish in your browser…" : g.read?.granted ? "Show my Google Calendar and Tasks" : "Connect Google Calendar and Tasks"}</button>`}
          ${g.read?.error ? `<p class="hint warn">${esc(g.read.error)}</p>` : ""}</div>` : ""}
      <div class="planner-row"><b>iCloud Calendar</b> <span class="hint">(iPhone, iPad and Mac)</span>
        ${i.connected ? `<span class="hint">On, as ${esc(i.appleId)}${i.last ? ` · last sent ${esc(when(i.last))}` : ""}. Apple Calendar events and any reminders Apple exposes are also shown in DAJ${i.read?.last ? ` · last read ${esc(when(i.read.last))}` : ""}.</span><button type="button" class="btn btn-ghost sm" data-plan-off="icloud">Turn off</button>
          ${icloudCalendars === null ? `<span class="hint">Currently sending to <b>${esc(i.targetCalendarName || "DAJ due dates")}</b>. Calendar choices couldn't be loaded: ${esc(icloudCalendarError || "try again shortly.")}</span><button type="button" class="btn btn-ghost sm" data-icloud-calendar-retry>Retry calendar list</button>` : `<label class="hint">Send DAJ due dates to <select id="icloudTargetCalendar" ${busy === "icloud-calendar" ? "disabled" : ""}><option value="" ${!i.targetCalendar ? "selected" : ""}>DAJ due dates (separate calendar)</option>${i.targetCalendar && !icloudCalendars.some((c) => c.url === i.targetCalendar) ? `<option value="${esc(i.targetCalendar)}" selected>${esc(i.targetCalendarName || "Selected iCloud calendar")} (unavailable)</option>` : ""}${icloudCalendars.map((c) => `<option value="${esc(c.url)}" ${c.url === i.targetCalendar ? "selected" : ""}>${esc(c.name)}</option>`).join("")}</select></label>`}<span class="hint">Picking a calendar moves DAJ's due dates there. DAJ only updates or removes events that carry its own ID; your other events stay untouched.</span>`
        : `<p class="hint">Apple doesn't have a sign-in button for apps. Instead: open <a href="https://account.apple.com/account/manage" target="_blank" rel="noopener">your Apple Account</a>, choose <b>Sign-In and Security</b>, then <b>App-Specific Passwords</b>, make one called DAJ, and paste it here. DAJ keeps it locked on this computer, and you can delete it at Apple any time.</p>
          <div class="planner-icloud"><input id="icloudId" type="email" placeholder="Apple ID email" aria-label="Apple ID email" autocomplete="off" /><input id="icloudPass" type="password" placeholder="abcd-efgh-ijkl-mnop" aria-label="App-specific password" autocomplete="off" /><button type="button" class="btn btn-outline sm" data-icloud ${busy ? "disabled" : ""}>${busy === "icloud" ? "Checking…" : "Connect iCloud"}</button></div>`}
        ${i.problem ? `<p class="hint warn">${esc(i.problem)}</p>` : ""}${i.read?.error ? `<p class="hint warn">Apple Calendar: ${esc(i.read.error)}</p>` : ""}</div>
      <div class="planner-row"><b>Apple Reminders</b> <span class="hint">(iPhone)</span>
        <span class="hint">Apple Calendar events show in DAJ. Apple may not expose upgraded Reminders over CalDAV; any VTODO reminders it does expose are read too. Other Reminders can come in through an iPhone Shortcut that copies them into an iCloud calendar DAJ reads. The guide also explains how to send DAJ due dates to Reminders: <a href="https://danieltakesgoodcare-ops.github.io/daj/reminders.html" target="_blank" rel="noopener">how to add it (5 minutes)</a>.</span></div>
      ${(g.connected && g.on) || i.connected ? `<button type="button" class="btn btn-ghost sm" data-plan-run ${v.running ? "disabled" : ""}>${v.running ? "Sending…" : "Send now"}</button>` : ""}
      <p class="hint" role="status">${esc(note)}</p>`;
  }

  async function drawGdrive(box) {
    if (!box) return;
    const g = await api("/api/google").catch(() => null);
    if (!g?.available) { box.innerHTML = ""; return; }
    const m = await api("/api/organizer/mirror").catch(() => ({}));
    box.innerHTML = `<div class="planner-row"><b>Google Drive</b>
      ${g.drive ? `<span class="hint">On${g.email ? `, as ${esc(g.email)}` : ""}. DAJ uploads every organized file to <b>DAJ School Folders</b> in your Drive, with the same folders, after each sort and every 30 minutes. It can only see the files it put there.${m.drive ? ` ${m.drive.total} files are there.` : ""}</span><button type="button" class="btn btn-ghost sm" data-google-off>Turn off</button>`
      : `<span class="hint">No Google Drive app on this computer? Sign in with Google once, and DAJ uploads your class folders to Drive by itself. Google is still reviewing DAJ, so its page may say it hasn't verified the app yet. That page lists what DAJ asks for. If you're happy with it, choose <b>Go to DAJ</b> (it may be under <b>Advanced</b>).</span><button type="button" class="btn btn-outline sm" data-google="drive" ${busy ? "disabled" : ""}>${busy === "drive" ? "Finish in your browser…" : "Connect Google Drive"}</button>`}</div>`;
  }
  window.drawGdrive = drawGdrive;

  async function connectGoogle(what) {
    busy = what;
    note = "Google's sign-in page opened in your browser. Pick your account and allow DAJ, then come back here. Google is still reviewing DAJ, so if its page says it hasn't verified the app, check what DAJ asks for there, and if you're happy with it, choose Go to DAJ (it may be under Advanced).";
    redraw();
    try {
      await post("/api/google/connect", { what });
      note = what === "drive" ? "Google Drive is connected. Your class folders start uploading in a moment." : what === "calendarRead" ? "Google Calendar and Tasks are connected. DAJ is reading your events and dated tasks." : "Google is connected. Your due dates are on their way to Google Calendar and Tasks.";
    } catch (e) { note = e.message; }
    busy = "";
    redraw();
  }
  const redraw = () => { drawPlanners(); drawGdrive(document.getElementById("orgGdrive")); };

  document.addEventListener("click", async (e) => {
    const g = e.target.closest("[data-google]");
    if (g) return connectGoogle(g.dataset.google);
    if (e.target.closest("[data-icloud-calendar-retry]")) { icloudCalendarError = ""; return drawPlanners(); }
    if (e.target.closest("[data-google-read-on]")) {
      const state = await api("/api/planners").catch(() => null);
      if (!state?.google?.read?.granted) return connectGoogle("calendarRead");
      try { await post("/api/calendar/google", { enabled: true }); note = "Google Calendar and dated tasks are showing in DAJ."; } catch (err) { note = err.message; }
      return drawPlanners();
    }
    if (e.target.closest("[data-google-read-off]")) {
      try { await post("/api/calendar/google", { enabled: false }); note = "Google Calendar and Tasks are hidden in DAJ."; } catch (err) { note = err.message; }
      return drawPlanners();
    }
    if (e.target.closest("[data-google-off]")) {
      if (!confirm("Turn off Google for DAJ? DAJ stops copying to Google Drive and sending due dates to Google Calendar and Tasks. Everything already there stays there.")) return;
      await post("/api/google/disconnect").catch((err) => { note = err.message; });
      return redraw();
    }
    const off = e.target.closest("[data-plan-off]");
    if (off) { await post("/api/planners/disconnect", { which: off.dataset.planOff }).catch((err) => { note = err.message; }); if (off.dataset.planOff === "icloud") { icloudCalendars = null; icloudCalendarError = ""; } note = "Turned off. Events already sent stay in that calendar."; return drawPlanners(); }
    if (e.target.closest("[data-icloud]")) {
      busy = "icloud";
      const id = document.getElementById("icloudId").value, pass = document.getElementById("icloudPass").value;
      drawPlanners();
      try { await post("/api/planners/icloud", { appleId: id, password: pass }); icloudCalendars = null; icloudCalendarError = ""; note = "iCloud is connected. A DAJ due dates calendar will show on your iPhone shortly."; } catch (err) { note = err.message; }
      busy = "";
      return drawPlanners();
    }
    if (e.target.closest("[data-plan-run]")) {
      note = "Sending…";
      drawPlanners();
      try { await post("/api/planners/run"); note = "Sent. New and changed due dates are in your planners."; } catch (err) { note = err.message; }
      return drawPlanners();
    }
  });
  document.addEventListener("change", async (e) => {
    if (!e.target.matches("#icloudTargetCalendar")) return;
    const calendar = e.target.value;
    busy = "icloud-calendar";
    note = "Moving DAJ's due dates to the selected calendar…";
    drawPlanners();
    try { await post("/api/planners/icloud-calendar", { calendar }); note = "DAJ's due dates are now in the selected calendar."; }
    catch (err) { note = err.message; }
    busy = "";
    await drawPlanners();
  });
  // Show the current state whenever the due dates window opens.
  new MutationObserver(() => { if (document.getElementById("dueDialog")?.open) drawPlanners(); }).observe(document.getElementById("dueDialog"), { attributes: true, attributeFilter: ["open"] });
})();
