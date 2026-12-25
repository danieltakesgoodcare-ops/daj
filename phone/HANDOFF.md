# DAJ phone add-on: handoff for the laptop session (Dec 24, 2026)

Built in the cloud by Claude Duet on a copy of DAJ `main` at **5bea719 (0.4.1)**, because branch `phone-app`
(cd1a94c) is only on the laptop. Everything is on one local branch, `phone-addon-cloud`, as one commit.
Nothing was pushed, installed, or signed in to anywhere.

## What's built

The plan's decision "one add-on in DAJ" (6:23 PM), all of it except the phone chat:

| Part | Files | What it does |
|---|---|---|
| The box | `phone/box.js`, `phone/server.js` | Node, no packages. Serves the phone page, takes uploads in pieces (resumable), checks size, type (by the file's first bytes) and SHA-256, keeps files until DAJ confirms, keeps confirmed files 30 more days, never deletes anything else. A phone recording that stops sending (locked iPhone) is saved by itself after 20 minutes, marked "stopped early". With ffmpeg on the server, Voice Memos .m4a files are also turned into 16 kHz WAV for DAJ. |
| Keys | in `box.js` | Two keys, made once in `BOX_DIR/keys.json`: the **phone key** can only upload and see its own uploads; the **DAJ key** can collect and confirm. Compared by hash, timing-safe. 30 wrong keys from one address = 10 minutes locked out. Requests that Tailscale marks as coming through Funnel are refused (`Tailscale-Funnel-Request` header; not checked against a real Funnel). |
| Phone page | `phone/public/` (`index.html`, `app.js`, `scan.js`, `mic.js`, `mic-worklet.js`, `sha256.js`, `style.css`, manifest, icon) | Class buttons (sent from DAJ, so they work with the laptop closed), **Scan** (camera, several pages, made into one PDF on the phone, label Notes/Homework/Handout/Slides/Lab), **Record** (microphone at 16 kHz, sent every 5 s, screen wake lock, catches up after a lost connection), **Send a file** (Voice Memos, PDF, photo). Files wait in the phone's IndexedDB until the box has them. Strict CSP, no outside scripts. Pairing link: `https://<box>/#key=<phone key>` (the key stays after `#`, out of logs). |
| DAJ pickup | `pickup.js`, `server.js` (routes `/api/phone*`, starts at launch), `public/phone.js`, `public/index.html` (Settings > "Phone: scan and record"), `lectures.js` (`start({ startedAt })`) | While DAJ is open: every minute, sends the class list to the box, asks for new files, files scans with `organizer.fileInto` (class, scan date), sends recordings through `lectures.js` (so whisper writes them down, dated when recorded), then confirms. Remembers what it filed **before** confirming, so a lost answer never files twice. Downloads are checked by SHA-256. No class on the phone = goes to the Organize inbox to sort. No WAV from the box = the .m4a is kept in the class's `Lectures/Audio`. |
| Server | `phone/truenas-app.yaml` | TrueNAS custom app (docker compose), `node:22-alpine`, code mounted read-only, ffmpeg added at start, port 8790, no secrets, placeholders `/mnt/POOL/...`. |
| Builds | `tools/build-*.{ps1,sh}` | Now copy `pickup.js` and `phone/` (DAJ would not start without `pickup.js`). |

## What's tested (Linux, Node 22.24, in the cloud)

- `test/phone-box.test.js` (11) and `test/pickup.test.js` (9): all pass. They cover keys, lockout, Funnel refusal, class list, pieces/resume/gaps/size/fingerprint, fake files, a full disk, page recordings to WAV, the 20-minute save, 30-day keeping, ffmpeg m4a to WAV, PDF validity (pdfinfo: 3 pages), sha256.js against Node, scan filed with the scan date, no double filing after a lost confirm, damaged download refused, recording to a DAJ lecture with the right class and date.
- Whole suite: 244 pass, 2 fail, 4 skipped. The same 2 fail on plain `main` here (Windows-only file-name test and the Google calendar 401 test), so not from this change.
- By hand: real `phone/server.js` + real `node server.js` (DAJ) on 127.0.0.1: connect, classes reach the phone side, a scan uploaded as the phone does it was filed to `Spring Semester - 2027/EEE-302/Notes/EEE-302-Notes-01-13.pdf` and confirmed.

## Not tested (needs the laptop, a phone, or the server)

1. **A real iPhone**: Safari camera capture, AudioWorklet at 16 kHz, wake lock, IndexedDB outbox, Add to Home Screen. No browser could run here.
2. **HTTPS**: the phone only allows the microphone on https. Scans and Voice Memos work on plain http. Pick one:
   - **Tailscale Serve** (tailnet only, not Funnel) in front of port 8790, giving `https://<server>.<tailnet>.ts.net`. Whether the TrueNAS Tailscale app can reach the box container's port needs checking there.
   - Or `tailscale cert <server>.<tailnet>.ts.net`, put the two files in the data folder as `tls/box.crt` and `tls/box.key`, uncomment `BOX_TLS_CERT` / `BOX_TLS_KEY` in the YAML (then change the health check to https or drop it).
3. Windows: run `npm test` there; DAJ's Settings > Phone panel has only been checked for syntax, not looked at.
4. The real whisper run on a phone recording (tests have no speech engine; the WAV is the same format DAJ records).

## Left to do (from the plan)

- The **chat on the phone page** when DAJ is on (not started: needs a safe way for the phone to reach DAJ, which only listens on 127.0.0.1).
- **Box inside DAJ** for students with only a laptop: `createBox({ dir, keys }).handle` is a plain request handler, so DAJ can start it on its own port; not wired, and it would need DAJ to listen beyond 127.0.0.1 for that port only.
- A QR code for the pairing link (now a copyable link in Settings > Phone).
- Version bump, `RELEASE_NOTES.md`, README section.
- Security review notes: DAJ's box key is kept in `data/phone.json` as plain text (DAJ's other keys use the Windows lock); the phone key is in the phone's localStorage; the box listens on all addresses of the server, so anyone on the home network who has a key can upload.

## How to apply

```
cd C:\Users\danie\Tools\daj-phone-app
git checkout phone-app
git am "<zip folder>\0001-phone-add-on.patch"
```
If `git am` conflicts with the helper's own `phone/` work, compare instead: the zip also has every file as-is under `files/`. The patch is against `main` 5bea719; `phone-app` (cd1a94c) may be older, so rebasing it on `main` first may make the patch go in cleanly. Then `npm test`.

## Putting the box on TrueNAS (with Daniel signed in, in his Chrome)

1. Make two folders on the pool, e.g. `apps/daj-box/code` and `apps/daj-box/data` (Datasets, or over the Z: share). Copy DAJ's `phone` folder into `code`, so the server has `code/phone/server.js`.
2. Apps > Discover Apps > the three-dot menu at the top right > **Install via YAML**. Name: `daj-box`. Paste `phone/truenas-app.yaml` with the two `/mnt/POOL/...` paths changed. Save.
3. When it runs: the app's Shell > `node /app/phone/server.js --keys` shows the phone key, the DAJ key and the pairing link.
4. In DAJ: Settings > Phone: the box address, the DAJ key, the phone key > Connect. Open the pairing link on the iPhone, then Share > Add to Home Screen.
5. Set up HTTPS (above) before Record will work.

Earlier notes call the server `truenas-scale` on the tailnet (Immich setup, Dec 13). The full address wasn't in any file here.
