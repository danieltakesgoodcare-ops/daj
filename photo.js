// Opens a photo or scanned PDF for DAJ's own page, which shrinks it before a local model looks at it.
// Browsers can't open iPhone HEIC or TIFF photos, so the operating system makes a temporary JPEG of those.
"use strict";
const fsp = require("fs/promises");
const os = require("os");
const path = require("path");
const { execFile } = require("child_process");
const { promisify } = require("util");
const { solidworksPicture } = require("./engineering");

const run = promisify(execFile);
const BROWSER_TYPES = { ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".png": "image/png", ".webp": "image/webp", ".gif": "image/gif", ".bmp": "image/bmp", ".pdf": "application/pdf" };
const CONVERT_EXT = new Set([".heic", ".heif", ".tif", ".tiff"]);
const MAX_BYTES = 50 * 1024 * 1024;
const bad = (message) => Object.assign(new Error(message), { status: 415 });

// Paths arrive as environment variables, so a strange filename can never become part of the command.
const WINDOWS_SCRIPT = `
$ErrorActionPreference = 'Stop'
Add-Type -AssemblyName PresentationCore, WindowsBase
$in = [IO.File]::OpenRead($env:DAJ_IN)
$frame = [Windows.Media.Imaging.BitmapDecoder]::Create($in, 'PreservePixelFormat', 'OnLoad').Frames[0]
$scale = [Math]::Min(1, 1600 / [Math]::Max($frame.PixelWidth, $frame.PixelHeight))
$small = New-Object Windows.Media.Imaging.TransformedBitmap $frame, (New-Object Windows.Media.ScaleTransform $scale, $scale)
$jpeg = New-Object Windows.Media.Imaging.JpegBitmapEncoder
$jpeg.QualityLevel = 88
$jpeg.Frames.Add([Windows.Media.Imaging.BitmapFrame]::Create($small))
$out = [IO.File]::Create($env:DAJ_OUT)
$jpeg.Save($out)
$out.Close(); $in.Close()`;

async function convertToJpeg(file) {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), "daj-photo-"));
  const out = path.join(dir, "photo.jpg");
  const options = { timeout: 30000, windowsHide: true };
  try {
    if (process.platform === "win32") {
      const shell = path.join(process.env.SystemRoot || "C:\\Windows", "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
      await run(shell, ["-NoProfile", "-NonInteractive", "-Command", WINDOWS_SCRIPT], { ...options, env: { ...process.env, DAJ_IN: file, DAJ_OUT: out } });
    } else if (process.platform === "darwin") {
      await run("/usr/bin/sips", ["-s", "format", "jpeg", "-Z", "1600", file, "--out", out], options);
    } else {
      throw new Error("no converter");
    }
    return await fsp.readFile(out);
  } catch {
    throw bad(process.platform === "win32"
      ? "Windows couldn't open this photo. For iPhone photos, install HEIF Image Extensions and HEVC Video Extensions from the Microsoft Store."
      : "This computer couldn't open this photo.");
  } finally {
    await fsp.rm(dir, { recursive: true, force: true });
  }
}

const SOLIDWORKS = new Set([".sldprt", ".sldasm", ".slddrw"]);
/** Files DAJ can show as a picture. SolidWorks saves a small one inside each part, assembly and drawing. */
const hasPicture = (file) => { const ext = path.extname(file).toLowerCase(); return !!BROWSER_TYPES[ext] || CONVERT_EXT.has(ext) || SOLIDWORKS.has(ext); };

/** Returns { bytes, type } in a format the browser can draw. */
async function openPicture(file) {
  const ext = path.extname(file).toLowerCase();
  if (SOLIDWORKS.has(ext)) {
    if ((await fsp.stat(file)).size > MAX_BYTES) throw bad("This file is over the 50 MB reading limit.");
    const bytes = solidworksPicture(await fsp.readFile(file));
    if (!bytes) throw bad("This SolidWorks file was saved without a picture of itself.");
    return { bytes, type: "image/png" };
  }
  if (!BROWSER_TYPES[ext] && !CONVERT_EXT.has(ext)) throw bad("DAJ can't look at this type of file.");
  if ((await fsp.stat(file)).size > MAX_BYTES) throw bad("This file is over the 50 MB reading limit.");
  if (CONVERT_EXT.has(ext)) return { bytes: await convertToJpeg(file), type: "image/jpeg" };
  return { bytes: await fsp.readFile(file), type: BROWSER_TYPES[ext] };
}

module.exports = { openPicture, hasPicture, PICTURE_EXT: new Set([...Object.keys(BROWSER_TYPES), ...CONVERT_EXT]) };
