#!/usr/bin/env node
// Start the DAJ phone box on its own, for example on a home server:  node phone/server.js
// Settings come from the environment:
//   BOX_DIR   where files and keys are kept (default: ./box-data)
//   BOX_PORT  port to listen on (default 8790)
//   BOX_HOST  address to listen on (default 0.0.0.0; use your Tailscale address to listen on Tailscale only)
//   BOX_TLS_CERT, BOX_TLS_KEY  files for HTTPS. A phone only lets a web page use the microphone over HTTPS,
//             so give it the certificate that `tailscale cert <name>.ts.net` makes. Scans work without it.
//   BOX_FFMPEG  path to ffmpeg, to turn Voice Memos files into WAV for DAJ (found on PATH by itself)
//   BOX_PHONE_KEY, BOX_DAJ_KEY  optional fixed keys. Otherwise they are made once and kept in BOX_DIR/keys.json.
// Show the pairing details again:  node phone/server.js --keys
"use strict";

const fs = require("fs");
const http = require("http");
const https = require("https");
const path = require("path");
const { createBox } = require("./box");

const dir = path.resolve(process.env.BOX_DIR || "box-data");
const port = Number(process.env.BOX_PORT || 8790);
const host = process.env.BOX_HOST || "0.0.0.0";
const stamp = () => new Date().toISOString().replace("T", " ").slice(0, 19);
const { spawnSync } = require("child_process");
const ffmpeg = process.env.BOX_FFMPEG || (spawnSync("ffmpeg", ["-version"], { stdio: "ignore" }).status === 0 ? "ffmpeg" : "");
const box = createBox({ dir, ffmpeg, keys: { phone: process.env.BOX_PHONE_KEY, daj: process.env.BOX_DAJ_KEY }, log: (m) => console.log(`${stamp()} ${m}`) });

if (process.argv.includes("--keys")) {
  console.log(`Phone key: ${box.keys.phone}\nDAJ key:   ${box.keys.daj}\nOn the phone, open  https://<this server>:${port}/#key=${box.keys.phone}`);
  process.exit(0);
}

const tls = process.env.BOX_TLS_CERT && process.env.BOX_TLS_KEY;
const server = tls
  ? https.createServer({ cert: fs.readFileSync(process.env.BOX_TLS_CERT), key: fs.readFileSync(process.env.BOX_TLS_KEY) }, box.handle)
  : http.createServer(box.handle);
server.requestTimeout = 10 * 60 * 1000;
server.listen(port, host, () => {
  console.log(`${stamp()} DAJ phone box listening on ${tls ? "https" : "http"}://${host}:${port}, files in ${dir}`);
  console.log(`${stamp()} ${ffmpeg ? "ffmpeg found: Voice Memos recordings are turned into WAV for DAJ." : "No ffmpeg: Voice Memos recordings reach DAJ as they are, without a transcript."}`);
  if (!tls) console.log(`${stamp()} No HTTPS: scans work, but phones only allow the microphone over HTTPS.`);
  console.log(`${stamp()} Pairing details: run  node phone/server.js --keys  (they are in ${path.join(dir, "keys.json")})`);
});
const sweep = () => box.sweep().then((r) => { if (r.removed || r.sealed) console.log(`${stamp()} swept: ${r.sealed} stopped recordings saved, ${r.removed} old filed copies removed`); }).catch(() => {});
setTimeout(sweep, 5000);
setInterval(sweep, 5 * 60 * 1000).unref();
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => server.close(() => process.exit(0)));
