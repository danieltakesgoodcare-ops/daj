// Brings photos in from an iPhone over a USB cable, using Windows' own support for phones.
// The phone is only ever read. DAJ lists photos in the dates you pick, then copies the ones you approve.
"use strict";

const fs = require("fs");
const fsp = require("fs/promises");
const path = require("path");
const readline = require("readline");
const { spawn } = require("child_process");
const organizer = require("./organizer");

const FOLDER = "From iPhone";
const PHOTO_EXT = new Set([".heic", ".heif", ".jpg", ".jpeg", ".png"]);
const MAX_PHOTOS = 2000;
const IDLE_MS = 15 * 60 * 1000;
const fail = (message, status = 400) => Object.assign(new Error(message), { status });

// One helper process lists the photos and stays open to copy them, because Windows can't reliably find a phone's
// photo again from its path. It ends by itself when DAJ closes. No double quotes: this is passed as one argument.
const HELPER = `
$ErrorActionPreference = 'Stop'
[Console]::OutputEncoding = New-Object Text.UTF8Encoding $false
$shell = New-Object -ComObject Shell.Application
$exts = '.heic', '.heif', '.jpg', '.jpeg', '.png'
$script:items = New-Object Collections.ArrayList
$script:seen = 0
function Send-Line($o) { [Console]::Out.WriteLine((ConvertTo-Json $o -Compress)); [Console]::Out.Flush() }
function Get-PhotoName($i) {
  $n = [string]$i.ExtendedProperty('System.FileName')
  if (-not $n) { $n = [string]$i.Name }
  if ($exts -notcontains [IO.Path]::GetExtension($n).ToLower()) {
    $t = ([string]$i.ExtendedProperty('System.ItemType')).ToLower()
    if ($exts -contains $t) { $n = $n + $t }
  }
  $n
}
# An iPhone leaves the simple Size and ModifyDate fields empty, so read the detailed ones. Those times are in UTC.
function Get-PhotoTime($i) {
  $t = $i.ExtendedProperty('System.Photo.DateTaken')
  if (-not $t) { $t = @($i.ExtendedProperty('System.DateCreated'), $i.ExtendedProperty('System.DateModified')) | Where-Object { $_ } | Sort-Object | Select-Object -First 1 }
  if ($t) { [DateTime]::SpecifyKind([datetime]$t, 'Utc').ToLocalTime() }
}
function Get-PhotoSize($i) { $n = $i.ExtendedProperty('System.Size'); if ($n) { [long]$n } else { [long]0 } }
function Find-Photo($folder, $depth, $from, $to) {
  foreach ($i in $folder.Items()) {
    if ($i.IsFolder) {
      # Newer iPhones group photos by month, such as 202701__, so other months can be skipped.
      if ($i.Name -match '^(20[0-9][0-9])(0[1-9]|1[0-2])([^0-9]|$)') {
        $month = New-Object DateTime ([int]$matches[1]), ([int]$matches[2]), 1
        if ($month -gt $to.AddDays(1) -or $month.AddMonths(1) -lt $from.AddDays(-1)) { continue }
      }
      if ($depth -lt 5) { Find-Photo $i.GetFolder ($depth + 1) $from $to }
      continue
    }
    $script:seen++
    if ($script:seen % 50 -eq 0) { Send-Line @{ type = 'seen'; count = $script:seen } }
    $name = Get-PhotoName $i
    if ($exts -notcontains [IO.Path]::GetExtension($name).ToLower()) { continue }
    $when = Get-PhotoTime $i
    if (-not $when -or $when -lt $from -or $when -ge $to.AddDays(1)) { continue }
    $id = $script:items.Add($i)
    Send-Line @{ type = 'photo'; id = $id; name = $name; size = (Get-PhotoSize $i); taken = $when.ToString('yyyy-MM-ddTHH:mm:ss') }
  }
}
function Copy-Photo($id) {
  $dir = Join-Path $env:DAJ_PHONE_TEMP ([string]$id)
  [void][IO.Directory]::CreateDirectory($dir)
  $item = $script:items[$id]
  $size = Get-PhotoSize $item
  $shell.NameSpace([string]$dir).CopyHere($item, 1556) # no windows or questions
  $last = -1; $same = 0
  for ($n = 0; $n -lt 600; $n++) {
    Start-Sleep -Milliseconds 150
    $f = [IO.Directory]::GetFiles($dir) | Select-Object -First 1
    if (-not $f) { if ($n -gt 300) { break }; continue }
    $now = (New-Object IO.FileInfo $f).Length
    if ($now -gt 0 -and $now -eq $last) { $same++ } else { $same = 0 }
    $last = $now
    if ($now -gt 0 -and ($now -eq $size -or $same -ge 10)) {
      try { [IO.File]::Open($f, 'Open', 'Read', 'None').Close() } catch { continue } # still being written
      return [IO.Path]::GetFileName($f)
    }
  }
  throw 'timeout'
}
while ($null -ne ($line = [Console]::In.ReadLine())) {
  $c = $line.Split(' ')
  try {
    if ($c[0] -eq 'list') {
      $from = [datetime]::ParseExact($c[1], 'yyyy-MM-dd', $null)
      $to = [datetime]::ParseExact($c[2], 'yyyy-MM-dd', $null)
      if ($env:DAJ_PHONE_ROOT) { $phones = @($shell.NameSpace([string]$env:DAJ_PHONE_ROOT)) }
      else { $phones = @($shell.NameSpace(17).Items() | Where-Object { -not $_.IsFileSystem -and $_.Path -match 'vid_05ac' } | ForEach-Object { $_.GetFolder }) }
      foreach ($p in $phones) { Find-Photo $p 0 $from $to }
      Send-Line @{ type = 'done'; phones = $phones.Count; seen = $script:seen }
    } else {
      Send-Line @{ type = 'done'; file = [string](Copy-Photo ([int]$c[1])) }
    }
  } catch { Send-Line @{ type = 'error'; message = [string]$_.Exception.Message } }
}`;

function createPhone({ dir, getConfig, root = "" }) {
  const temp = path.join(dir, "phone-temp");
  const historyFile = path.join(dir, "phone.json");
  let session = null; // { proc, photos, handler, idle }
  let busy = false;

  function close() {
    if (!session) return;
    const { proc, idle } = session;
    session = null;
    clearTimeout(idle);
    proc.kill();
  }
  function rest() {
    if (!session) return;
    clearTimeout(session.idle);
    session.idle = setTimeout(close, IDLE_MS);
    session.idle.unref();
  }

  function open() {
    close();
    const exe = path.join(process.env.SystemRoot || "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
    const proc = spawn(exe, ["-NoProfile", "-NonInteractive", "-Sta", "-Command", HELPER], {
      windowsHide: true, stdio: ["pipe", "pipe", "ignore"], env: { ...process.env, DAJ_PHONE_TEMP: temp, DAJ_PHONE_ROOT: root },
    });
    const s = { proc, photos: new Map(), handler: null, idle: null };
    const ended = () => { if (session === s) session = null; s.handler?.({ type: "gone" }); };
    proc.once("error", ended).once("exit", ended);
    proc.stdin.on("error", () => {});
    readline.createInterface({ input: proc.stdout }).on("line", (line) => {
      let message;
      try { message = JSON.parse(line); } catch { return; }
      s.handler?.(message);
    });
    session = s;
    return s;
  }

  /** Send one command and wait for its answer. */
  const ask = (s, command, onMessage = () => {}) => new Promise((resolve, reject) => {
    s.handler = (m) => {
      if (m.type === "done") { s.handler = null; resolve(m); }
      else if (m.type === "gone") { s.handler = null; reject(fail("The connection to the iPhone stopped. Look for photos again.", 502)); }
      else if (m.type === "error") { s.handler = null; reject(fail(m.message, 502)); }
      else onMessage(m);
    };
    s.proc.stdin.write(`${command}\n`);
  });

  async function only(action) {
    if (busy) throw fail("DAJ is already working with the iPhone.", 409);
    busy = true;
    try { return await action(); } finally { busy = false; rest(); }
  }

  const readHistory = async () => {
    try { return new Set(JSON.parse(await fsp.readFile(historyFile, "utf8"))); } catch { return new Set(); }
  };
  const keyOf = (p) => `${p.name}|${p.size}|${p.taken}`;

  /** Check the setup before touching the phone. Returns the folder photos go in. */
  async function target(config) {
    if (!config.inbox || !config.classes.length) throw fail("Fill in steps 1 and 2 first, so DAJ knows your folders and class times.");
    const roots = await organizer.resolveRoots(config);
    const folder = path.join(roots.inbox, FOLDER);
    if (organizer.within(folder, roots.destination) || (roots.reference && organizer.within(folder, roots.reference))) throw fail(`DAJ needs its own "${FOLDER}" folder, but you've chosen that folder for something else.`);
    return { inbox: roots.inbox, folder };
  }

  /** List photos from these dates and say which were taken during class. Nothing is copied. */
  const look = ({ from, to }, onProgress = () => {}) => only(async () => {
    if (process.platform !== "win32") throw fail("DAJ can only read an iPhone on Windows for now.");
    if (![from, to].every(organizer.validDate)) throw fail("Choose both dates.");
    if (to < from) throw fail("The first date is after the last date.");
    const config = await getConfig();
    const { folder } = await target(config);
    const had = await readHistory();
    const s = open();
    const done = await ask(s, `list ${from} ${to}`, (m) => {
      if (m.type === "seen") onProgress(m.count);
      if (m.type === "photo") s.photos.set(m.id, { name: m.name, size: m.size, taken: m.taken });
    });
    if (!done.phones) throw fail("DAJ can't see an iPhone. Plug it in with a cable that carries data, unlock it, and tap Trust if it asks. Then try again.", 404);
    if (!done.seen) throw fail("DAJ sees the iPhone but not its photos. Unlock it, tap Allow or Trust, wait a few seconds, then try again.", 404);
    const photos = [...s.photos].map(([id, p]) => {
      const [date, time] = p.taken.split("T");
      const when = { date, minutes: Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5)) };
      const { course, reason } = organizer.matchCourse(config, "photo.jpg", "", when, true);
      return { id, ...p, course, reason: course ? reason : "", had: had.has(keyOf(p)) };
    }).sort((a, b) => b.taken.localeCompare(a.taken) || a.name.localeCompare(b.name));
    return { folder, photos: photos.slice(0, MAX_PHOTOS), total: photos.length };
  });

  /** Move one finished copy out of the temporary folder without overwriting anything. */
  async function keep(source, folder, photo) {
    const { name: stem, ext } = path.parse(source);
    if (!PHOTO_EXT.has(ext.toLowerCase())) throw new Error("It isn't a photo");
    const hash = await organizer.hashFile(source);
    for (let n = 1; n < 1000; n++) {
      const file = path.join(folder, `${stem}${n > 1 ? `-${n}` : ""}${ext}`);
      try {
        await fsp.copyFile(source, file, fs.constants.COPYFILE_EXCL);
      } catch (err) {
        if (err.code !== "EEXIST") throw err;
        const st = await fsp.lstat(file);
        if (st.isFile() && st.size === (await fsp.stat(source)).size && (await organizer.hashFile(file)) === hash) return { file, already: true };
        continue; // a different photo with the same name
      }
      if ((await organizer.hashFile(file)) !== hash) {
        await fsp.unlink(file); // the file made just above
        throw new Error("The copy didn't match, so it was removed");
      }
      const taken = new Date(photo.taken);
      await fsp.utimes(file, taken, taken).catch(() => {});
      return { file, already: false };
    }
    throw new Error("Too many photos have this name");
  }

  /** Copy approved photos, one at a time, into "From iPhone" inside the folder to organize. */
  const copy = (ids, onResult = () => {}, shouldStop = () => false) => only(async () => {
    if (!Array.isArray(ids) || !ids.length) throw fail("Tick at least one photo.");
    const s = session;
    if (!s) throw fail("The connection to the iPhone timed out. Look for photos again.", 409);
    const chosen = [...new Set(ids)].map((id) => ({ id, photo: s.photos.get(id) }));
    if (chosen.some((c) => !c.photo)) throw fail("That list is out of date. Look for photos again.", 409);
    const { inbox, folder } = await target(await getConfig());
    await organizer.safeMkdir(inbox, folder);
    const history = await readHistory();
    const summary = { copied: 0, already: 0, failed: 0, notStarted: 0 };
    for (const { id, photo } of chosen) {
      if (shouldStop() || session !== s) { summary.notStarted++; continue; }
      const result = { name: photo.name, ok: true };
      const work = path.join(temp, String(id));
      try {
        await clear(work);
        const { file } = await ask(s, `copy ${id}`).catch((err) => {
          throw err.message === "timeout" || session === s ? new Error("The iPhone didn't send it. Keep it unlocked. If this keeps happening, set Transfer to Mac or PC to Keep Originals in the iPhone's Photos settings") : err;
        });
        const kept = await keep(path.join(work, path.basename(file)), folder, photo);
        summary[kept.already ? "already" : "copied"]++;
        history.add(keyOf(photo));
      } catch (err) {
        summary.failed++;
        Object.assign(result, { ok: false, error: err.message });
      }
      await clear(work).catch(() => {});
      onResult(result);
    }
    await fsp.rmdir(temp).catch(() => {});
    await fsp.writeFile(historyFile, JSON.stringify([...history]), "utf8");
    return { ...summary, folder };
  });

  /** Empty one numbered temporary folder: only plain files directly inside it, then the folder itself. */
  async function clear(work) {
    const st = await fsp.lstat(work).catch(() => null);
    if (!st) return;
    if (!st.isDirectory() || st.isSymbolicLink()) throw new Error("DAJ's temporary folder isn't a normal folder");
    for (const e of await fsp.readdir(work, { withFileTypes: true })) if (e.isFile()) await fsp.unlink(path.join(work, e.name));
    await fsp.rmdir(work);
  }

  return { look, copy, close };
}

module.exports = { createPhone, FOLDER };
