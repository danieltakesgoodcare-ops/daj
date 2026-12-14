#!/bin/sh
# Downloads DAJ's default AI model (Qwen3.5 4B, Apache 2.0, about 3.3 GB) for DAJ on Linux or a Chromebook.
# After installing the .deb, type daj-get-model in Terminal. With the AppImage, run it with get-model after its name.
# The files come from Ollama's public library. Each one is checked against a fixed fingerprint before it's used.
OUT="${XDG_CONFIG_HOME:-$HOME/.config}/DAJ/models/qwen3.5-4b"
FROM='https://registry.ollama.ai/v2/library/qwen3.5/blobs/sha256:'
mkdir -p "$OUT" || exit 1
get() { # name size hash
  file="$OUT/$1"
  if [ -f "$file" ] && [ "$(stat -c %s "$file")" = "$2" ]; then echo "$1 is already here."; return 0; fi
  [ -f "$file" ] && { echo "A different $1 is already in $OUT. Move it somewhere else, then try again."; return 1; }
  echo "Downloading $1. If it stops, run this again and it carries on."
  curl --fail --location --proto '=https' --proto-redir '=https' --retry 5 --continue-at - --output "$file.part" "$FROM$3" || { echo "The download stopped. Check your internet connection, then try again."; return 1; }
  echo "Checking the file..."
  if [ "$(sha256sum "$file.part" | cut -d' ' -f1)" != "$3" ]; then rm -f "$file.part"; echo "$1 didn't download correctly, so it was removed. Try again."; return 1; fi
  mv "$file.part" "$file"
}
get mmproj.gguf 675569120 e56a899b1540860385465756dd308c84417410b94dbc1c380adffd20a921ca60 &&
get qwen3.5-4b.gguf 2648593216 a9d0a3e1d8c91732a3812becd31f8d4a8ff57414903f226306069f0437e2ac50 &&
echo "The AI model is ready. Open DAJ. If DAJ was already open, quit it and open it again."
