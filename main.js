// The DAJ desktop app: opens DAJ's local page in its own window and runs the built-in AI while it's open.
"use strict";
const { app, BrowserWindow, Menu, dialog, ipcMain, powerSaveBlocker, safeStorage, session, shell } = require("electron");
const fs = require("fs");
const path = require("path");

// On Linux the installed DAJ (AppImage or .deb) can't be changed, so updates to DAJ's own code are kept in its data
// folder and run from there when they're newer. See pickCode in updater.js. (return here ends this copy of main.js.)
const LINUX_CODE = process.platform === "linux" && app.isPackaged && !process.env.DAJ_HOME ? path.join(app.getPath("userData"), "app") : "";
if (LINUX_CODE && !global.dajLinuxCode) {
  global.dajLinuxCode = require("./updater").pickCode(__dirname, LINUX_CODE);
  if (global.dajLinuxCode !== __dirname) { require(path.join(global.dajLinuxCode, "main.js")); return; }
}

// On Windows everything DAJ saves stays in its own folder, so deleting that folder removes all of it.
const HOME = process.env.DAJ_HOME || (process.platform === "win32" && app.isPackaged ? path.dirname(process.execPath) : app.getPath("userData"));
const DATA = path.join(HOME, "data");
// DAJ's AI, speech and voice programs: inside the app on a Mac (DAJ.app/Contents/Resources) and on Linux (resources),
// beside DAJ.exe on Windows.
const ENGINES = !process.env.DAJ_HOME && process.platform !== "win32" && app.isPackaged ? process.resourcesPath : HOME;
fs.mkdirSync(DATA, { recursive: true });
app.setPath("userData", path.join(DATA, "window"));
app.setAppUserModelId("DAJ");
process.env.DAJ_DATA = DATA;

let win = null;
let engine = null;
let updater = null; // see updater.js
let origin = "";
let awake = null; // set while a lecture is recording, so the computer doesn't fall asleep
let stopHelpers = () => {}; // the speech engine and the iPhone reader

function setRecording(on) {
  if (on && awake === null) awake = powerSaveBlocker.start("prevent-app-suspension");
  if (!on && awake !== null) { powerSaveBlocker.stop(awake); awake = null; }
}

/** Turn a page DAJ made (makers.js) into a PDF, out of sight. Scripts are off and it can't reach the internet. */
async function printPdf(html) {
  const file = path.join(app.getPath("temp"), `daj-print-${Date.now()}-${Math.random().toString(36).slice(2)}.html`);
  const printed = session.fromPartition("daj-print");
  printed.webRequest.onBeforeRequest((d, done) => done({ cancel: !d.url.startsWith("file:") }));
  const w = new BrowserWindow({ show: false, webPreferences: { session: printed, javascript: false, sandbox: true, contextIsolation: true, nodeIntegration: false } });
  try {
    fs.writeFileSync(file, html, { flag: "wx" });
    await w.loadFile(file);
    return await w.webContents.printToPDF({ pageSize: "Letter", printBackground: true, margins: { top: 0.8, bottom: 0.8, left: 0.85, right: 0.85 }, displayHeaderFooter: true, headerTemplate: "<span></span>", footerTemplate: '<div style="width:100%;text-align:center;font-size:8px;color:#777"><span class="pageNumber"></span></div>' });
  } finally {
    w.destroy();
    fs.rmSync(file, { force: true });
  }
}

function openWindow() {
  win = new BrowserWindow({
    width: 1320, height: 860, minWidth: 480, minHeight: 500, title: "DAJ", icon: path.join(__dirname, process.platform === "linux" ? "icon.png" : "icon.ico"),
    backgroundColor: "#17191c",
    webPreferences: { preload: path.join(__dirname, "preload.js"), sandbox: true, contextIsolation: true, nodeIntegration: false, spellcheck: false, backgroundThrottling: false },
  });
  // The window only ever shows DAJ. Web links open in the normal browser.
  // Links open in the browser. The one window DAJ opens itself is Examples, a page of DAJ's own.
  const windows = ({ url }) => {
    if (url.startsWith("https://")) shell.openExternal(url);
    const u = new URL(url);
    if (u.origin === origin && u.pathname === "/" && u.searchParams.has("examples")) return { action: "allow", overrideBrowserWindowOptions: { width: 900, height: 900, minWidth: 420, minHeight: 400, title: "DAJ examples", backgroundColor: "#17191c", autoHideMenuBar: true } };
    return { action: "deny" };
  };
  win.webContents.setWindowOpenHandler(windows);
  win.webContents.on("did-create-window", (child) => {
    child.webContents.setWindowOpenHandler(({ url }) => { if (url.startsWith("https://")) shell.openExternal(url); return { action: "deny" }; });
    child.webContents.on("will-navigate", (e, url) => { if (new URL(url).origin !== origin) e.preventDefault(); });
  });
  win.webContents.on("will-navigate", (e, url) => { if (new URL(url).origin !== origin) e.preventDefault(); });
  win.on("close", (e) => {
    if (awake === null) return;
    const choice = dialog.showMessageBoxSync(win, {
      type: "warning", title: "DAJ", message: "DAJ is still recording.", buttons: ["Keep recording", "Close anyway"], defaultId: 0, cancelId: 0, noLink: true,
      detail: "If you close it, the recording stops. What you have so far is kept, and you can save it under Lectures next time.",
    });
    if (choice === 0) e.preventDefault();
  });
  win.on("focus", () => win.flashFrame(false));
  win.on("closed", () => { win = null; setRecording(false); });
  win.loadURL(origin);
  win.webContents.once("did-finish-load", () => handLink());
}

/** daj://class/... from the web page of a class link. DAJ's page asks before it adds anything. */
let classLink = "";
const linkIn = (args) => args.find((a) => /^daj:\/\/class\/?#?[\w-]{40,2000}\/?$/i.test(a)) || "";
function handLink() {
  if (!classLink || !win) return;
  const link = classLink;
  classLink = "";
  win.webContents.executeJavaScript(`window.dajClassLink?.(${JSON.stringify(link)})`).catch(() => {});
}

async function start() {
  if (process.platform !== "darwin") Menu.setApplicationMenu(null);
  // The only web permissions DAJ's page gets are the microphone (lectures and spoken questions), copying text, and full screen. Never the camera.
  const isDaj = (url) => { try { return !!origin && new URL(url).origin === origin; } catch { return false; } };
  session.defaultSession.setPermissionRequestHandler((_, permission, done, details) =>
    done((/^(clipboard-sanitized-write|fullscreen)$/.test(permission) && isDaj(details.requestingUrl)) || permission === "media" && isDaj(details.requestingUrl) && details.mediaTypes?.length === 1 && details.mediaTypes[0] === "audio"));
  session.defaultSession.setPermissionCheckHandler((_, permission, from, details) => (permission === "clipboard-sanitized-write" && isDaj(from)) || permission === "media" && isDaj(from) && details.mediaType === "audio");
  const { createEngine } = require("./engine");
  const daj = require("./server");
  stopHelpers = daj.stopHelpers;
  const speech = (name) => path.join(ENGINES, "speech", name);
  engine = createEngine({
    exe: path.join(ENGINES, "ai", process.platform === "win32" ? "llama-server.exe" : "llama-server"),
    modelsDir: path.join(HOME, "models"),
    logFile: path.join(DATA, "ai-log.txt"),
  });
  engine.ensure().catch(() => {}); // any problem is shown on DAJ's page
  // Updates: only for the installed app, where DAJ's code is in its own folder that can be swapped.
  const pkg = require("./package.json");
  const platform = { win32: "windows", darwin: "mac", linux: "linux" }[process.platform];
  updater = app.isPackaged && platform && !process.env.DAJ_HOME ? require("./updater").createUpdater({
    current: pkg.version, engines: pkg.dajEngines || "", appDir: LINUX_CODE || app.getAppPath(), dataDir: DATA, platform,
    // An AppImage restarts from the AppImage file itself, which Linux names in APPIMAGE.
    exe: process.platform === "darwin" ? path.resolve(process.execPath, "..", "..", "..") : process.platform === "linux" && process.env.APPIMAGE || process.execPath,
    log: (line) => fs.appendFile(path.join(DATA, "ai-log.txt"), `${new Date().toISOString()} ${line}\n`, () => {}),
  }) : null;
  const port = await daj.startServer({
    updater, restartNow: () => { if (updater?.install({ restart: true })) app.quit(); },
    port: 0, engine, reveal: (file) => shell.showItemInFolder(file),
    printPdf,
    openFile: async (file) => { const problem = await shell.openPath(file); if (problem) throw new Error(problem); },
    onNewFiles: () => { if (win && !win.isFocused()) win.flashFrame(true); }, // the taskbar button lights up
    speech: { exe: speech(process.platform === "win32" ? "whisper-cli.exe" : "whisper-cli"), model: speech("ggml-small.en-q5_1.bin"), vad: speech("ggml-silero-v6.2.0.bin") },
    voice: path.join(ENGINES, "voice"),
    // Halo due dates: you sign in yourself in a Halo window, and DAJ reads the calendar out of sight. See halo.js.
    halo: require("./halo").createHalo({ electron: require("electron"), parent: () => win }),
    // Keys for online models are saved only in a form this Windows account can open.
    // Google sign-in opens Google's own page in the normal browser (google.js). DAJ's Google app ID is in google-client.json.
    googleClient: (() => { try { return require("./google-client.json"); } catch { return null; } })(),
    openBrowser: (url) => shell.openExternal(url),
    // On Linux without a keyring (common on Chromebooks), Electron's "basic_text" store isn't real protection, so keys stay off.
    lock: safeStorage.isEncryptionAvailable() && !(process.platform === "linux" && safeStorage.getSelectedStorageBackend?.() === "basic_text") ? { lock: (text) => safeStorage.encryptString(text).toString("base64"), unlock: (text) => safeStorage.decryptString(Buffer.from(text, "base64")) } : null,
  });
  origin = `http://127.0.0.1:${port}`;
  ipcMain.handle("pick-folder", async (event, current) => {
    if (!win || event.sender !== win.webContents) return "";
    const r = await dialog.showOpenDialog(win, {
      properties: ["openDirectory", "createDirectory"],
      defaultPath: typeof current === "string" && current && fs.existsSync(current) ? current : app.getPath("downloads"),
    });
    return r.canceled ? "" : r.filePaths[0];
  });
  // While a file from a class link is on the screen, Windows shows DAJ's window as black in screenshots and recordings.
  // Older Macs do too, newer ones may not, and Linux has no such switch. It stops a quick screenshot, not a photo of the screen.
  ipcMain.on("protect", (event, on) => { if (win && event.sender === win.webContents) win.setContentProtection(on === true); });
  ipcMain.on("recording", (event, on) => { if (win && event.sender === win.webContents) setRecording(on === true); });
  openWindow();
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  classLink = linkIn(process.argv);
  if (app.isPackaged) app.setAsDefaultProtocolClient("daj");
  app.on("open-url", (e, url) => { e.preventDefault(); classLink = linkIn([url]); handLink(); });
  app.on("second-instance", (_, args) => { classLink = linkIn(args) || classLink; if (win) handLink(); if (win) { if (win.isMinimized()) win.restore(); win.focus(); } else if (origin) openWindow(); }); // only the Examples window was left open
  app.on("activate", () => { if (!win && origin) openWindow(); });
  app.on("window-all-closed", () => app.quit());
  app.on("will-quit", () => { stopHelpers(); if (engine) engine.stop(); updater?.install(); }); // a downloaded update goes in once DAJ has closed
  app.whenReady().then(start).catch((err) => {
    dialog.showErrorBox("DAJ couldn't open", err.message);
    app.quit();
  });
}
