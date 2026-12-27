#!/usr/bin/env node
// Start the DAJ phone box on its own, for example on a home server:  node phone/server.js
// Settings come from the environment:
//   BOX_DAJ_KEY_SHA256  the fingerprint of DAJ's key. DAJ makes the key and shows only this (Settings, then Phone), so no secret is on the server.
//   BOX_DIR   where files are kept (default: ./box-data)
//   BOX_PORT  port to listen on (default 8790)
//   BOX_HOST  address to listen on (default 127.0.0.1: only a door on the same machine, such as Tailscale Serve, reaches it)
// Phones need https, which Tailscale adds in front. ffmpeg, if it's there, turns Voice Memos recordings into the kind DAJ writes down.
"use strict";

const http = require("http");
const path = require("path");
const { createBox } = require("./box");

const dir = path.resolve(process.env.BOX_DIR || "box-data");
const port = Number(process.env.BOX_PORT || 8790);
const host = process.env.BOX_HOST || "127.0.0.1";
const log = (m) => console.log(`${new Date().toISOString().replace("T", " ").slice(0, 19)} ${m}`);
const box = createBox({ dir, dajHash: process.env.BOX_DAJ_KEY_SHA256, ffmpeg: "ffmpeg", log });

const server = http.createServer(box.handle);
server.requestTimeout = 10 * 60 * 1000;
server.listen(port, host, () => log(`The DAJ phone box listens on ${host}:${port} and keeps its files in ${dir}`));
const sweep = () => box.sweep().then((r) => { if (r.removed || r.sealed) log(`${r.sealed} stopped recordings saved, ${r.removed} old filed copies removed`); }).catch((e) => log(`sweep: ${e.message}`));
setTimeout(sweep, 5000);
setInterval(sweep, 5 * 60 * 1000).unref();
for (const sig of ["SIGINT", "SIGTERM"]) process.on(sig, () => server.close(() => process.exit(0)) && server.closeAllConnections());
