#!/bin/sh
# Packs DAJ for a Mac with Apple silicon: its window engine (Electron), AI engine (llama.cpp), speech engine (whisper.cpp)
# and voice (Kokoro) all go inside one DAJ.app. Your chats, settings and models are kept in ~/Library/Application Support/DAJ.
# Usage: tools/build-mac.sh <Electron.app folder> <llama folder> <whisper folder> <voice folder> <output folder>
#   llama:   llama-bNNNN-bin-macos-arm64.tar.gz, unpacked
#   whisper: a folder with whisper-cli (built from whisper.cpp) and the two speech files (see docs/guide.md)
#   voice:   sherpa-onnx osx-arm64-shared and kokoro-multi-lang-v1_0, both unpacked
set -eu
ELECTRON=$1; LLAMA=$2; WHISPER=$3; VOICE=$4; OUT=$5
PROJECT=$(cd "$(dirname "$0")/.." && pwd)
APP="$OUT/DAJ.app"; RES="$APP/Contents/Resources"
rm -rf "$APP"; mkdir -p "$OUT"
ditto "$ELECTRON/Electron.app" "$APP"
plist() { /usr/libexec/PlistBuddy -c "$1" "$APP/Contents/Info.plist"; }
plist "Set :CFBundleName DAJ"; plist "Set :CFBundleDisplayName DAJ" 2>/dev/null || plist "Add :CFBundleDisplayName string DAJ"
plist "Set :CFBundleIdentifier io.github.danieltakesgoodcare-ops.daj"
VERSION=$(sed -n 's/.*"version": *"\([^"]*\)".*/\1/p' "$PROJECT/package.json" | head -1)
plist "Set :CFBundleShortVersionString $VERSION"; plist "Set :CFBundleVersion $VERSION"
plist "Set :NSMicrophoneUsageDescription 'DAJ records lectures and listens when you talk to it. Recordings stay on this Mac.'" 2>/dev/null || plist "Add :NSMicrophoneUsageDescription string 'DAJ records lectures and listens when you talk to it. Recordings stay on this Mac.'"

# DAJ itself
rm -f "$RES/default_app.asar"; mkdir -p "$RES/app"
for item in main.js preload.js engine.js server.js organizer.js reader.js reader-worker.js photo.js lectures.js inbox.js search.js overlap.js papers.js searchable.js scancopy.js courses.js calendar.js halo.js voice.js speakable.js pronounce.json online.js catalog.js updater.js google.js gdrive.js calsync.js shared.js engineering.js multisim.js circuit.js logic.js simulate.js simulate-worker.js zip.js mplab.js makers.js studio.js explain.js scans.js pickup.js phone-answers.js phone spaced.js exams.js tutor.js today.js semester.js memory.js spaces.js classlink.js community.js save.js door.js homeserver.js google-client.json package.json icon.ico LICENSE README.md public vendor; do
  cp -R "$PROJECT/$item" "$RES/app/"
done
# The app's icon, made from DAJ's Windows icon
if sips -s format png "$PROJECT/icon.ico" --out "$OUT/icon.png" >/dev/null 2>&1; then
  ICONSET="$OUT/DAJ.iconset"; mkdir -p "$ICONSET"
  for s in 16 32 128 256 512; do sips -z $s $s "$OUT/icon.png" --out "$ICONSET/icon_${s}x${s}.png" >/dev/null; sips -z $((s*2)) $((s*2)) "$OUT/icon.png" --out "$ICONSET/icon_${s}x${s}@2x.png" >/dev/null; done
  iconutil -c icns "$ICONSET" -o "$RES/electron.icns" && rm -rf "$ICONSET" "$OUT/icon.png"
fi

# AI engine: llama-server and its libraries
mkdir -p "$RES/ai"
cp -a "$LLAMA"/llama-server "$LLAMA"/*.dylib "$RES/ai/"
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
cp -a "$(dirname "$TTS")/../lib/"*.dylib "$RES/voice/"
for f in model.onnx voices.bin tokens.txt lexicon-gb-en.txt; do cp "$MODEL/$f" "$RES/voice/"; done
cp "$MODEL/LICENSE" "$RES/voice/LICENSE-Apache-2.0.txt"; cp "$PROJECT/tools/LICENSE-voice.txt" "$RES/voice/"

# The programs must run, and the changed app needs a fresh (free, local) signature, or macOS says it's damaged.
chmod +x "$RES/ai/llama-server" "$RES/speech/whisper-cli" "$RES/voice/sherpa-onnx-offline-tts"
xattr -cr "$APP"
for f in "$RES"/ai/* "$RES"/speech/whisper-cli "$RES"/voice/sherpa-onnx-offline-tts "$RES"/voice/*.dylib; do
  [ -f "$f" ] && [ ! -L "$f" ] && case "$f" in *.txt|*upstream) ;; *) codesign --force --sign - "$f" ;; esac
done
codesign --force --deep --sign - "$APP"
cp "$PROJECT/tools/Get the AI model.command" "$OUT/"; chmod +x "$OUT/Get the AI model.command"
cp "$PROJECT/tools/Mac - read me first.txt" "$OUT/"
echo "DAJ is ready: $APP"
