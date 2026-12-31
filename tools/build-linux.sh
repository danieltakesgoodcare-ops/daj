#!/bin/sh
# Packs DAJ for 64-bit Linux on Intel or AMD (which includes most Chromebooks, in their Linux environment).
# It makes the DAJ folder, then from it an AppImage (one file that runs on most Linux computers) and a .deb
# (an installer for Debian, Ubuntu and Chromebooks). Your chats, settings and models are kept in ~/.config/DAJ.
# Usage: tools/build-linux.sh <Electron folder> <llama folder> <whisper folder> <voice folder> <appimagetool> <AppImage runtime> <output folder>
#   electron: electron-vNN-linux-x64.zip, unpacked
#   llama:    llama-bNNNN-bin-ubuntu-x64.tar.gz, unpacked (the folder with llama-server in it)
#   whisper:  a folder with whisper-cli (built from whisper.cpp) and the two speech files (see docs/guide.md)
#   voice:    sherpa-onnx linux-x64-shared and kokoro-multi-lang-v1_0, both unpacked
# Needs: patchelf and dpkg-deb. Run it on the oldest Linux DAJ should support (the release uses Debian 12,
# the same Linux a Chromebook gets), so the programs it builds work there too.
set -eu
ELECTRON=$1; LLAMA=$2; WHISPER=$3; VOICE=$4; APPIMAGETOOL=$5; RUNTIME=$6; OUT=$7
PROJECT=$(cd "$(dirname "$0")/.." && pwd)
VERSION=$(sed -n 's/.*"version": *"\([^"]*\)".*/\1/p' "$PROJECT/package.json" | head -1)
D="$OUT/DAJ"; RES="$D/resources"
rm -rf "$D"; mkdir -p "$OUT"
cp -a "$ELECTRON" "$D"
mv "$D/electron" "$D/daj"
rm -f "$RES/default_app.asar"

# DAJ itself
mkdir -p "$RES/app"
for item in main.js preload.js engine.js server.js organizer.js reader.js reader-worker.js photo.js lectures.js inbox.js search.js overlap.js papers.js searchable.js scancopy.js courses.js calendar.js halo.js voice.js speakable.js pronounce.json online.js catalog.js updater.js google.js gdrive.js calsync.js shared.js engineering.js multisim.js circuit.js logic.js simulate.js simulate-worker.js zip.js mplab.js makers.js studio.js explain.js scans.js pickup.js phone-answers.js phone spaced.js exams.js tutor.js today.js semester.js memory.js spaces.js classlink.js community.js save.js door.js homeserver.js google-client.json package.json icon.ico icon.png LICENSE README.md public vendor; do
  cp -R "$PROJECT/$item" "$RES/app/"
done

# AI engine: llama-server and the libraries it loads. libgomp comes along because not every Linux has it.
mkdir -p "$RES/ai"
for f in "$LLAMA"/llama-server "$LLAMA"/libllama.so* "$LLAMA"/libllama-common.so* "$LLAMA"/libllama-server-impl.so* "$LLAMA"/libmtmd.so* "$LLAMA"/libggml*.so*; do
  case "$f" in *libggml-rpc*) ;; *) cp -a "$f" "$RES/ai/" ;; esac
done
GOMP=$(ldconfig -p | sed -n 's/.*libgomp\.so\.1 (libc6,x86-64) => //p' | head -1)
[ -n "$GOMP" ] && cp -L "$GOMP" "$RES/ai/libgomp.so.1"
cp "$LLAMA/LICENSE" "$RES/ai/LICENSE-llama.cpp-upstream" 2>/dev/null || true
cp "$PROJECT/tools/LICENSE-llama.cpp.txt" "$RES/ai/"

# Speech engine
mkdir -p "$RES/speech"
cp "$WHISPER/whisper-cli" "$WHISPER/ggml-small.en-q5_1.bin" "$WHISPER/ggml-silero-v6.2.0.bin" "$RES/speech/"
cp "$PROJECT/tools/LICENSE-speech.txt" "$RES/speech/"

# Voice
TTS=$(find "$VOICE" -name sherpa-onnx-offline-tts -type f | head -1)
MODEL=$(dirname "$(find "$VOICE" -name voices.bin | head -1)")
[ -n "$TTS" ] && [ -d "$MODEL" ] || { echo "The voice engine or its model was not found in $VOICE." >&2; exit 1; }
mkdir -p "$RES/voice"
cp "$TTS" "$RES/voice/"
cp -a "$(dirname "$TTS")/../lib/"*.so* "$RES/voice/"
for f in model.onnx voices.bin tokens.txt lexicon-gb-en.txt; do cp "$MODEL/$f" "$RES/voice/"; done
cp "$MODEL/LICENSE" "$RES/voice/LICENSE-Apache-2.0.txt"; cp "$PROJECT/tools/LICENSE-voice.txt" "$RES/voice/"

# The programs look for their libraries in their own folder.
chmod +x "$RES/ai/llama-server" "$RES/speech/whisper-cli" "$RES/voice/sherpa-onnx-offline-tts"
patchelf --set-rpath '$ORIGIN' "$RES/ai/llama-server" "$RES/voice/sherpa-onnx-offline-tts"
cp "$PROJECT/tools/get-model.sh" "$D/get-model.sh"; chmod +x "$D/get-model.sh"

DESKTOP='[Desktop Entry]
Type=Application
Name=DAJ
Comment=Your local-first study assistant
Exec=daj %U
Icon=daj
Terminal=false
Categories=Education;Office;
StartupWMClass=DAJ'

# The .deb: DAJ goes in /opt/DAJ. Chromium's sandbox helper has to belong to root with the setuid bit,
# which only an installer can do. Depends lists what Electron needs, so the installer adds anything missing.
P="$OUT/deb"; rm -rf "$P"; mkdir -p "$P/DEBIAN" "$P/opt" "$P/usr/bin" "$P/usr/share/applications" "$P/usr/share/icons/hicolor/256x256/apps"
cp -a "$D" "$P/opt/DAJ"
chmod 4755 "$P/opt/DAJ/chrome-sandbox"
ln -s /opt/DAJ/daj "$P/usr/bin/daj"
ln -s /opt/DAJ/get-model.sh "$P/usr/bin/daj-get-model"
printf '%s\n' "$DESKTOP" > "$P/usr/share/applications/daj.desktop"
cp "$PROJECT/icon.png" "$P/usr/share/icons/hicolor/256x256/apps/daj.png"
cat > "$P/DEBIAN/control" <<EOF
Package: daj
Version: $VERSION
Architecture: amd64
Maintainer: DAJ <https://github.com/danieltakesgoodcare-ops/daj>
Homepage: https://github.com/danieltakesgoodcare-ops/daj
Section: education
Priority: optional
Installed-Size: $(du -sk "$P" | cut -f1)
Depends: libgtk-3-0 | libgtk-3-0t64, libnss3, libxss1, libxtst6, libatspi2.0-0 | libatspi2.0-0t64, libgbm1, libasound2 | libasound2t64, libdrm2, libuuid1, libsecret-1-0, libssl3 | libssl3t64, xdg-utils, curl
Description: Local-first study assistant
 DAJ chats with AI models that run on this computer, records and transcribes
 lectures, and organizes your class files. Everything stays on this computer
 unless you turn on an online feature.
EOF
dpkg-deb --root-owner-group --build "$P" "$OUT/DAJ-$VERSION-linux.deb"

# The AppImage: one file you mark as a program and double-click.
A="$OUT/DAJ.AppDir"; rm -rf "$A"; cp -a "$D" "$A"
printf '%s\n' "$DESKTOP" > "$A/daj.desktop"
cp "$PROJECT/icon.png" "$A/daj.png"; cp "$PROJECT/icon.png" "$A/.DirIcon"
cat > "$A/AppRun" <<'EOF'
#!/bin/sh
HERE=$(dirname "$(readlink -f "$0")")
# "DAJ.AppImage get-model" downloads the AI model.
if [ "${1:-}" = get-model ]; then shift; exec sh "$HERE/get-model.sh" "$@"; fi
# An AppImage can't install Chromium's sandbox helper, so the sandbox uses the system's user namespaces.
# Where the system turns those off for apps (Ubuntu 24.04 and later do), DAJ runs without Chromium's sandbox;
# install the .deb instead to keep it.
if unshare -Ur true 2>/dev/null; then exec "$HERE/daj" "$@"; fi
exec "$HERE/daj" --no-sandbox "$@"
EOF
chmod +x "$A/AppRun"
ARCH=x86_64 "$APPIMAGETOOL" --appimage-extract-and-run --no-appstream --runtime-file "$RUNTIME" "$A" "$OUT/DAJ-$VERSION-linux.AppImage"
echo "DAJ is ready: $OUT/DAJ-$VERSION-linux.deb and $OUT/DAJ-$VERSION-linux.AppImage"
