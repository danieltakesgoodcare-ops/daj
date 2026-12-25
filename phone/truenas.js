// Makes one text that puts the phone box on a home server with TrueNAS: the program itself, and a door (Tailscale) that only
// lets your own devices in. No port is opened at home, nothing is on the internet, and no key is in the text, only DAJ's fingerprint.
"use strict";

const fsp = require("fs/promises");
const path = require("path");

const FILES = ["box.js", "server.js", "public/index.html", "public/app.js", "public/outbox.js", "public/scan.js", "public/mic.js", "public/mic-worklet.js", "public/sha256.js", "public/style.css", "public/sw.js", "public/manifest.webmanifest", "public/icon.b64"];
// Serve, never Funnel: Funnel would be the internet.
const DOOR = { TCP: { 443: { HTTPS: true } }, Web: { "${TS_CERT_DOMAIN}:443": { Handlers: { "/": { Proxy: "http://box:8790" } } } } };
const inside = (text) => text.replace(/\r/g, "").replace(/\$/g, "$$$$").replace(/^(?=.)/gm, "      ").replace(/\n?$/, "\n"); // a compose file reads $ as a variable and $$ as a dollar sign

async function trueNasApp({ dajHash, name = "daj-phone" }) {
  const texts = await Promise.all(FILES.map((f) => fsp.readFile(path.join(__dirname, f), "utf8")));
  return `# DAJ on your phone, for TrueNAS: Apps, Discover Apps, the three dots, Install via YAML. Name it ${name}.
# box = keeps what your phone sends until DAJ has it. door = your own Tailscale. The door's log shows a link the first time: open it to let the door in.
# To change it later, use Edit, not Delete: what DAJ hasn't collected yet is inside.
services:
  box:
    image: node:22-alpine
    restart: unless-stopped
    command: ["sh", "-c", "(apk add --no-cache ffmpeg >/dev/null 2>&1 || echo 'No ffmpeg: Voice Memos recordings stay as they are.') & exec node /app/phone/server.js"]
    security_opt: ["no-new-privileges:true"]
    networks: [inside]
    volumes: ["files:/data"]
    environment: {BOX_DIR: /data, BOX_HOST: 0.0.0.0, BOX_PORT: "8790", BOX_DAJ_KEY_SHA256: "${dajHash}"}
    configs:
${FILES.map((f, i) => `      - {source: f${i}, target: /app/phone/${f}}`).join("\n")}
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
${inside(JSON.stringify(DOOR, null, 1))}${FILES.map((f, i) => `  f${i}: # ${f}
    content: |
${inside(texts[i])}`).join("")}`;
}

module.exports = { trueNasApp, FILES };
