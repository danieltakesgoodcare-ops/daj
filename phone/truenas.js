// Makes one text that puts the phone box on a home server with TrueNAS or Docker Compose: the program itself, and a door (Tailscale) that only
// lets your own devices in. No port is opened at home, nothing is on the internet, and no key is in the text, only DAJ's fingerprint.
"use strict";

const fsp = require("fs/promises");
const path = require("path");
const zlib = require("zlib");

const FILES = ["box.js", "server.js", "public/index.html", "public/app.js", "public/outbox.js", "public/scan.js", "public/mic.js", "public/mic-worklet.js", "public/sha256.js", "public/style.css", "public/sw.js", "public/manifest.webmanifest", "public/icon.b64"];
// TrueNAS hangs up on a message over 64 KB, so the files go in packed. This lays them out when the box starts.
/** Lines that are only a comment stay out: they are in the files on GitHub. */
const short = (name, text) => (name.endsWith(".js") ? text.replace(/^[ \t]*(?:\/\/.*|\/\*\*.*\*\/)[ \t]*\n/gm, "") : text);
const START = `const fs = require("fs"), path = require("path"), zlib = require("zlib");
const files = JSON.parse(zlib.brotliDecompressSync(Buffer.from(fs.readFileSync("/app.b64", "utf8"), "base64")));
for (const [name, text] of Object.entries(files)) {
  const file = path.join("/app/phone", name);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text);
}
`;
// Serve, never Funnel: Funnel would be the internet.
const DOOR = { TCP: { 443: { HTTPS: true } }, Web: { "${TS_CERT_DOMAIN}:443": { Handlers: { "/": { Proxy: "http://box:8790" } } } } };
const inside = (text) => text.replace(/\r/g, "").replace(/\$/g, "$$$$").replace(/^(?=.)/gm, "      ").replace(/\n?$/, "\n"); // a compose file reads $ as a variable and $$ as a dollar sign

async function trueNasApp({ dajHash, name = "daj-phone" }) {
  const files = {};
  for (const f of FILES) files[f] = short(f, (await fsp.readFile(path.join(__dirname, f), "utf8")).replace(/\r/g, ""));
  const packed = zlib.brotliCompressSync(JSON.stringify(files)).toString("base64").replace(/.{150}/g, "$&\n");
  return `# DAJ on your phone, for TrueNAS: Apps, Discover Apps, the three dots, Install via YAML. Name it ${name}.
# On another server (Docker Compose 2.23.1 or newer): save this as compose.yaml, run docker compose up -d, then docker compose logs door.
# box = keeps what your phone sends until DAJ has it. door = your own Tailscale. The door's log shows a link the first time: open it to let the door in.
# app = the files of the folder phone/ from github.com/danieltakesgoodcare-ops/daj, packed and without comments, because TrueNAS takes at most 64 KB. start = unpacks them.
# To change it later, use Edit, not Delete: what DAJ hasn't collected yet is inside.
services:
  box:
    image: node:22-alpine
    restart: unless-stopped
    command: ["sh", "-c", "(apk add --no-cache ffmpeg >/dev/null 2>&1 || echo 'No ffmpeg: Voice Memos recordings stay as they are.') & node /start.js && exec node /app/phone/server.js"]
    security_opt: ["no-new-privileges:true"]
    networks: [inside]
    volumes: ["files:/data"]
    environment: {BOX_DIR: /data, BOX_HOST: 0.0.0.0, BOX_PORT: "8790", BOX_DAJ_KEY_SHA256: "${dajHash}"}
    configs: [{source: start, target: /start.js}, {source: app, target: /app.b64}]
  door:
    image: tailscale/tailscale:v1.106.6
    hostname: ${name}
    restart: unless-stopped
    networks: [inside]
    volumes: ["door:/var/lib/tailscale"]
    configs: [{source: door, target: /etc/serve.json}]
    environment: {TS_HOSTNAME: ${name}, TS_STATE_DIR: /var/lib/tailscale, TS_SERVE_CONFIG: /etc/serve.json, TS_USERSPACE: "true", TS_AUTH_ONCE: "true", TS_BOOT_TIMEOUT: "1h"}
networks: {inside: {}}
volumes: {files: {}, door: {}}
configs:
  door:
    content: |
${inside(JSON.stringify(DOOR, null, 1))}  start:
    content: |
${inside(START)}  app:
    content: |
${inside(packed)}`;
}

module.exports = { trueNasApp, FILES };
